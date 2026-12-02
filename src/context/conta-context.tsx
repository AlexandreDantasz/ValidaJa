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
import { api, ErroApi, type JogadorRanking } from '@/services/api';
import { apagarToken, lerToken, salvarToken } from '@/services/credenciais';

/** `sem-credencial`: há conta salva, mas não há token (conta criada antes da etapa 8, ou token perdido). */
type StatusSincronizacao = 'desconectado' | 'sincronizando' | 'sincronizado' | 'erro' | 'sem-credencial';

interface Conta {
  id: string;
  apelido: string;
}

interface ContaContextValue {
  conta: Conta | null;
  status: StatusSincronizacao;
  ultimaSincronizacao: string | null;
  /** Posição no ranking após a última sincronização. */
  posicao: number | null;
  mensagemErro: string | null;
  criarConta: (apelido: string) => Promise<void>;
  sincronizar: () => Promise<void>;
  /** Substitui os itens do aparelho pelo backup salvo no servidor. */
  restaurarBackup: () => Promise<number>;
  desconectar: () => Promise<void>;
  /** Ranking público; a linha da própria conta vem marcada (o token não sai deste contexto). */
  buscarRanking: (limite: number) => Promise<JogadorRanking[]>;
}

const MENSAGEM_SEM_CREDENCIAL =
  'Esta conta não tem token de acesso neste aparelho (foi criada antes da proteção por token). Desconecte e crie uma nova.';

/** Espera um pouco depois da última alteração antes de enviar, para juntar várias mudanças num envio só. */
const ATRASO_SINCRONIZACAO_MS = 1500;

const ContaContext = createContext<ContaContextValue | null>(null);

/**
 * Conta no back-end: backup dos itens e ranking. O id e o apelido ficam na
 * tabela `configuracoes`; o token de acesso fica só no armazenamento seguro
 * (services/credenciais) e é enviado no cabeçalho Authorization. O app continua funcionando
 * offline com o banco local; quando há conta, cada alteração nos itens é
 * enviada ao servidor em segundo plano. Se o servidor estiver fora do ar, o
 * status vira "erro" e o próximo envio tenta de novo.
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

  const credencial = useMemo(() => (conta && token ? { id: conta.id, token } : null), [conta, token]);

  const sincronizar = useCallback(async () => {
    if (!credencial) return;
    setStatus('sincronizando');
    try {
      const resposta = await api.enviarBackup(credencial, itensRef.current);
      setUltimaSincronizacao(resposta.usuario.sincronizadoEm);
      setPosicao(resposta.posicao);
      setMensagemErro(null);
      setStatus('sincronizado');
    } catch (erro) {
      setMensagemErro(erro instanceof Error ? erro.message : 'Erro desconhecido.');
      setStatus(erro instanceof ErroApi && erro.status === 401 ? 'sem-credencial' : 'erro');
      throw erro;
    }
  }, [credencial]);

  // Sincronização automática: ao abrir o app (com conta) e após cada alteração nos itens.
  useEffect(() => {
    if (!credencial) return;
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
  }, [credencial, itens, sincronizar]);

  const criarConta = useCallback(
    async (apelido: string) => {
      const nova = await api.criarConta(apelido.trim());
      const dados = { id: nova.id, apelido: nova.apelido };
      // Primeiro o token (armazenamento seguro), depois a conta: nunca fica conta sem token por falha no meio.
      await salvarToken(nova.token);
      await salvarConfiguracao(db, 'conta', dados);
      setToken(nova.token);
      setMensagemErro(null);
      setConta(dados); // dispara o primeiro envio pelo efeito acima
    },
    [db],
  );

  const restaurarBackup = useCallback(async () => {
    if (!credencial) return 0;
    const { itens: doServidor } = await api.baixarBackup(credencial);
    ignorarProximaMudanca.current = true;
    await substituirItens(doServidor);
    setStatus('sincronizado');
    return doServidor.length;
  }, [credencial, substituirItens]);

  const desconectar = useCallback(async () => {
    await salvarConfiguracao(db, 'conta', null);
    await apagarToken().catch(() => undefined);
    setConta(null);
    setToken(null);
    setStatus('desconectado');
    setUltimaSincronizacao(null);
    setPosicao(null);
    setMensagemErro(null);
  }, [db]);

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
      criarConta,
      sincronizar,
      restaurarBackup,
      desconectar,
      buscarRanking,
    }),
    [
      conta,
      status,
      ultimaSincronizacao,
      posicao,
      mensagemErro,
      criarConta,
      sincronizar,
      restaurarBackup,
      desconectar,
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
