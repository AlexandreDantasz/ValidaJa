import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { useItems } from '@/context/items-context';
import { lerConfiguracoes, salvarConfiguracao } from '@/database/configuracoes-repository';
import { api, ErroApi, type ContaApi, type ContaComToken, type DadosNovaSenha, type JogadorRanking } from '@/services/api';
import { apagarToken, lerToken, salvarToken } from '@/services/credenciais';

/** `sem-credencial`: há conta salva, mas não há token válido (conta criada antes da etapa 8, ou acesso revogado). */
type StatusSincronizacao = 'desconectado' | 'sincronizando' | 'sincronizado' | 'erro' | 'sem-credencial';

interface Conta {
  id: string;
  apelido: string;
}

/**
 * Depois de entrar numa conta, o backup do servidor e os itens do aparelho
 * podem ser diferentes. Enquanto o usuário não escolhe qual manter, nada é
 * enviado (senão os itens do aparelho apagariam o backup da conta).
 */
export interface RestauracaoPendente {
  /** -1 quando não foi possível consultar o backup logo após entrar. */
  itensNoServidor: number;
  itensNoAparelho: number;
}

interface ContaContextValue {
  conta: Conta | null;
  status: StatusSincronizacao;
  ultimaSincronizacao: string | null;
  /** Posição no ranking após a última sincronização. */
  posicao: number | null;
  mensagemErro: string | null;
  /**
   * Se a conta tem senha. `null` enquanto o servidor ainda não respondeu (ou
   * sem conta): nesse caso o app não afirma nada, para não mostrar um aviso falso.
   */
  temSenha: boolean | null;
  restauracaoPendente: RestauracaoPendente | null;
  criarConta: (apelido: string, senha: string) => Promise<void>;
  /** Entra numa conta existente. Se houver backup no servidor, a sincronização fica em espera até o usuário escolher. */
  entrar: (apelido: string, senha: string) => Promise<RestauracaoPendente>;
  sincronizar: () => Promise<void>;
  /** Substitui os itens do aparelho pelo backup salvo no servidor. */
  restaurarBackup: () => Promise<number>;
  /** Mantém os itens do aparelho; o próximo envio substitui o backup da conta. */
  manterItensDoAparelho: () => void;
  /** Encerra a sessão no servidor (se possível) e apaga o token deste aparelho. */
  sair: () => Promise<void>;
  definirSenha: (dados: DadosNovaSenha) => Promise<void>;
  trocarApelido: (apelido: string) => Promise<void>;
  /** Ranking público; a linha da própria conta vem marcada (o token não sai deste contexto). */
  buscarRanking: (limite: number) => Promise<JogadorRanking[]>;
}

const MENSAGEM_SEM_CREDENCIAL =
  'Esta conta não tem chave de acesso neste aparelho (foi criada antes da proteção por senha). Saia e entre de novo com apelido e senha, ou crie uma conta nova.';

/** Espera um pouco depois da última alteração antes de enviar, para juntar várias mudanças num envio só. */
const ATRASO_SINCRONIZACAO_MS = 1500;

/** Servidores antigos não mandam `temSenha`: fica desconhecido em vez de supor. */
const lerTemSenha = (conta: Partial<ContaApi> | undefined) =>
  typeof conta?.temSenha === 'boolean' ? conta.temSenha : null;

const ContaContext = createContext<ContaContextValue | null>(null);

/**
 * Conta no back-end: backup dos itens e ranking. O id e o apelido ficam na
 * tabela `configuracoes`; o token de acesso fica só no armazenamento seguro
 * (services/credenciais) e é enviado no cabeçalho Authorization. A senha
 * NUNCA é guardada no aparelho: ela só passa por aqui a caminho do servidor
 * (criar conta, entrar, trocar senha) e não entra em estado, banco nem log.
 *
 * O app continua funcionando offline com o banco local; quando há conta,
 * cada alteração nos itens é enviada ao servidor em segundo plano. Se o
 * servidor estiver fora do ar, o status vira "erro" e o próximo envio tenta de novo.
 */
export function ContaProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { itens, substituirItens } = useItems();
  const [conta, setConta] = useState<Conta | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusSincronizacao>('desconectado');
  const [ultimaSincronizacao, setUltimaSincronizacao] = useState<string | null>(null);
  const [posicao, setPosicao] = useState<number | null>(null);
  const [mensagemErro, setMensagemErro] = useState<string | null>(null);
  const [temSenha, setTemSenha] = useState<boolean | null>(null);
  const [restauracaoPendente, setRestauracaoPendente] = useState<RestauracaoPendente | null>(null);

  // Ref com os itens atuais, para o envio sempre mandar a versão mais recente.
  const itensRef = useRef(itens);
  useEffect(() => {
    itensRef.current = itens;
  }, [itens]);
  // Depois de restaurar um backup, a lista muda, mas não há o que reenviar.
  const ignorarProximaMudanca = useRef(false);

  useEffect(() => {
    let ativo = true;
    Promise.all([lerConfiguracoes(db), lerToken()]).then(([config, tokenSalvo]) => {
      if (!ativo) return;
      setConta(config.conta);
      setToken(tokenSalvo);
      // No mesmo render que a conta: a sincronização nunca liga antes de saber da pendência.
      setRestauracaoPendente(config.conta ? config.restauracaoPendente : null);
      if (config.conta && !tokenSalvo) {
        setStatus('sem-credencial');
        setMensagemErro(MENSAGEM_SEM_CREDENCIAL);
      } else if (config.conta) {
        setStatus('sincronizando');
      }
    });
    return () => {
      ativo = false;
    };
  }, [db]);

  // Depende só do id (não do apelido): trocar o apelido não dispara um novo envio.
  const contaId = conta?.id ?? null;
  // Ref: o apelido muda sem precisar recriar `sincronizar` (o que dispararia outro envio).
  const apelidoRef = useRef(conta?.apelido ?? null);
  useEffect(() => {
    apelidoRef.current = conta?.apelido ?? null;
  }, [conta?.apelido]);
  const credencial = useMemo(() => (contaId && token ? { id: contaId, token } : null), [contaId, token]);
  // Credencial mais recente, para funções chamadas logo depois de entrar (antes do novo render).
  const credencialRef = useRef(credencial);
  useEffect(() => {
    credencialRef.current = credencial;
  }, [credencial]);

  /** Guarda a pendência no estado e no banco (sobrevive a fechar o app). */
  const definirPendencia = useCallback(
    async (pendencia: RestauracaoPendente | null) => {
      await salvarConfiguracao(db, 'restauracaoPendente', pendencia);
      setRestauracaoPendente(pendencia);
    },
    [db],
  );

  const sincronizar = useCallback(async () => {
    if (!credencial || restauracaoPendente) return;
    setStatus('sincronizando');
    try {
      const resposta = await api.enviarBackup(credencial, itensRef.current);
      // O servidor pode ter mudado o apelido (ex.: apelidos repetidos viraram "Ana-2" na migração).
      const apelidoServidor = resposta.usuario.apelido;
      if (apelidoServidor && apelidoServidor !== apelidoRef.current) {
        const dados = { id: credencial.id, apelido: apelidoServidor };
        await salvarConfiguracao(db, 'conta', dados);
        setConta(dados);
      }
      setUltimaSincronizacao(resposta.usuario.sincronizadoEm);
      setTemSenha(lerTemSenha(resposta.usuario));
      setPosicao(resposta.posicao);
      setMensagemErro(null);
      setStatus('sincronizado');
    } catch (erro) {
      setMensagemErro(erro instanceof Error ? erro.message : 'Erro desconhecido.');
      setStatus(erro instanceof ErroApi && erro.status === 401 ? 'sem-credencial' : 'erro');
      throw erro;
    }
  }, [credencial, restauracaoPendente, db]);

  // Sincronização automática: ao abrir o app (com conta) e após cada alteração nos itens.
  useEffect(() => {
    if (!credencial || restauracaoPendente) return;
    if (ignorarProximaMudanca.current) {
      ignorarProximaMudanca.current = false;
      return;
    }
    const temporizador = setTimeout(() => {
      sincronizar().catch(() => {
        // O erro já fica visível em Ajustes (status "erro"); não interrompe o uso do app.
      });
    }, ATRASO_SINCRONIZACAO_MS);
    return () => clearTimeout(temporizador);
  }, [credencial, restauracaoPendente, itens, sincronizar]);

  /** Guarda a sessão recebida do servidor: primeiro o token (armazenamento seguro), depois a conta. */
  const guardarSessao = useCallback(
    async (recebida: ContaComToken) => {
      const dados = { id: recebida.id, apelido: recebida.apelido };
      // Nunca fica conta sem token por falha no meio do caminho.
      await salvarToken(recebida.token);
      await salvarConfiguracao(db, 'conta', dados);
      credencialRef.current = { id: recebida.id, token: recebida.token };
      setToken(recebida.token);
      setTemSenha(lerTemSenha(recebida));
      setMensagemErro(null);
      return dados;
    },
    [db],
  );

  const criarConta = useCallback(
    async (apelido: string, senha: string) => {
      const nova = await api.criarConta(apelido.trim(), senha);
      const dados = await guardarSessao(nova);
      setConta(dados); // dispara o primeiro envio pelo efeito acima
    },
    [guardarSessao],
  );

  const entrar = useCallback(
    async (apelido: string, senha: string) => {
      const sessao = await api.entrar(apelido.trim(), senha);
      const credencialNova = { id: sessao.id, token: sessao.token };
      // Antes de ligar a sincronização, descobre se há backup para não sobrescrevê-lo.
      let itensNoServidor = 0;
      try {
        itensNoServidor = (await api.baixarBackup(credencialNova)).itens.length;
      } catch {
        // Sem conseguir consultar o backup, trata como se existisse: o usuário decide depois.
        itensNoServidor = -1;
      }
      const pendencia = { itensNoServidor, itensNoAparelho: itensRef.current.length };
      // Salva a pendência ANTES da sessão: se o app fechar no meio, ao reabrir nada é enviado.
      await definirPendencia(itensNoServidor !== 0 ? pendencia : null);
      const dados = await guardarSessao(sessao);
      setStatus('sincronizando');
      setConta(dados);
      return pendencia;
    },
    [guardarSessao, definirPendencia],
  );

  // Usa a credencial da ref: chamada logo após `entrar`, a closure ainda seria a de antes do login.
  const restaurarBackup = useCallback(async () => {
    const atual = credencialRef.current;
    if (!atual) return 0;
    const { itens: doServidor } = await api.baixarBackup(atual);
    ignorarProximaMudanca.current = true;
    await substituirItens(doServidor);
    await definirPendencia(null);
    setStatus('sincronizado');
    return doServidor.length;
  }, [substituirItens, definirPendencia]);

  const manterItensDoAparelho = useCallback(() => {
    // Liga de novo a sincronização: o efeito envia os itens do aparelho.
    // Se falhar ao gravar, a pendência continua salva (lado seguro: nada é apagado).
    definirPendencia(null).catch(() => setRestauracaoPendente(null));
  }, [definirPendencia]);

  const sair = useCallback(async () => {
    if (credencial) {
      // Sem rede, sai do mesmo jeito: o token some deste aparelho de qualquer forma.
      await api.sair(credencial).catch(() => undefined);
    }
    await salvarConfiguracao(db, 'conta', null);
    await salvarConfiguracao(db, 'restauracaoPendente', null);
    await apagarToken().catch(() => undefined);
    credencialRef.current = null;
    setConta(null);
    setToken(null);
    setStatus('desconectado');
    setUltimaSincronizacao(null);
    setPosicao(null);
    setMensagemErro(null);
    setTemSenha(null);
    setRestauracaoPendente(null);
  }, [credencial, db]);

  const definirSenha = useCallback(
    async (dados: DadosNovaSenha) => {
      if (!credencial) throw new ErroApi(MENSAGEM_SEM_CREDENCIAL, 401);
      const atualizada = await api.definirSenha(credencial, dados);
      setTemSenha(lerTemSenha(atualizada) ?? true);
    },
    [credencial],
  );

  const trocarApelido = useCallback(
    async (apelido: string) => {
      if (!credencial) throw new ErroApi(MENSAGEM_SEM_CREDENCIAL, 401);
      const atualizada = await api.trocarApelido(credencial, apelido.trim());
      const dados = { id: credencial.id, apelido: atualizada.apelido };
      await salvarConfiguracao(db, 'conta', dados);
      setConta(dados);
    },
    [credencial, db],
  );

  const buscarRanking = useCallback(
    async (limite: number) => (await api.ranking(limite, token)).jogadores,
    [token],
  );

  const value = useMemo(
    () => ({
      conta,
      status,
      ultimaSincronizacao,
      posicao,
      mensagemErro,
      temSenha,
      restauracaoPendente,
      criarConta,
      entrar,
      sincronizar,
      restaurarBackup,
      manterItensDoAparelho,
      sair,
      definirSenha,
      trocarApelido,
      buscarRanking,
    }),
    [
      conta,
      status,
      ultimaSincronizacao,
      posicao,
      mensagemErro,
      temSenha,
      restauracaoPendente,
      criarConta,
      entrar,
      sincronizar,
      restaurarBackup,
      manterItensDoAparelho,
      sair,
      definirSenha,
      trocarApelido,
      buscarRanking,
    ],
  );

  return <ContaContext.Provider value={value}>{children}</ContaContext.Provider>;
}

export function useConta() {
  const context = useContext(ContaContext);
  if (!context) {
    throw new Error('useConta deve ser usado dentro de um ContaProvider');
  }
  return context;
}
