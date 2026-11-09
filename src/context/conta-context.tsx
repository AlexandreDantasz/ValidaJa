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
import { api } from '@/services/api';

type StatusSincronizacao = 'desconectado' | 'sincronizando' | 'sincronizado' | 'erro';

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
}

/** Espera um pouco depois da última alteração antes de enviar, para juntar várias mudanças num envio só. */
const ATRASO_SINCRONIZACAO_MS = 1500;

const ContaContext = createContext<ContaContextValue | null>(null);

/**
 * Conta no back-end: backup dos itens e ranking. O app continua funcionando
 * offline com o banco local; quando há conta, cada alteração nos itens é
 * enviada ao servidor em segundo plano. Se o servidor estiver fora do ar, o
 * status vira "erro" e o próximo envio tenta de novo.
 */
export function ContaProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { itens, substituirItens } = useItems();
  const [conta, setConta] = useState<Conta | null>(null);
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
    lerConfiguracoes(db).then((config) => {
      setConta(config.conta);
      if (config.conta) setStatus('sincronizando');
    });
  }, [db]);

  const sincronizar = useCallback(async () => {
    if (!conta) return;
    setStatus('sincronizando');
    try {
      const resposta = await api.enviarBackup(conta.id, itensRef.current);
      setUltimaSincronizacao(resposta.usuario.sincronizadoEm);
      setPosicao(resposta.posicao);
      setMensagemErro(null);
      setStatus('sincronizado');
    } catch (erro) {
      setMensagemErro(erro instanceof Error ? erro.message : 'Erro desconhecido.');
      setStatus('erro');
      throw erro;
    }
  }, [conta]);

  // Sincronização automática: ao abrir o app (com conta) e após cada alteração nos itens.
  useEffect(() => {
    if (!conta) return;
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
  }, [conta, itens, sincronizar]);

  const criarConta = useCallback(
    async (apelido: string) => {
      const nova = await api.criarConta(apelido.trim());
      const dados = { id: nova.id, apelido: nova.apelido };
      await salvarConfiguracao(db, 'conta', dados);
      setConta(dados); // dispara o primeiro envio pelo efeito acima
    },
    [db],
  );

  const restaurarBackup = useCallback(async () => {
    if (!conta) return 0;
    const { itens: doServidor } = await api.baixarBackup(conta.id);
    ignorarProximaMudanca.current = true;
    await substituirItens(doServidor);
    setStatus('sincronizado');
    return doServidor.length;
  }, [conta, substituirItens]);

  const desconectar = useCallback(async () => {
    await salvarConfiguracao(db, 'conta', null);
    setConta(null);
    setStatus('desconectado');
    setUltimaSincronizacao(null);
    setPosicao(null);
    setMensagemErro(null);
  }, [db]);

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
    }),
    [conta, status, ultimaSincronizacao, posicao, mensagemErro, criarConta, sincronizar, restaurarBackup, desconectar],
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
