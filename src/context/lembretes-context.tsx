import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Linking } from 'react-native';

import { useItems } from '@/context/items-context';
import { CONFIGURACOES_PADRAO, lerConfiguracoes, salvarConfiguracao } from '@/database/configuracoes-repository';
import {
  cancelarLembretes,
  configurarNotificacoes,
  notificacoesSuportadas,
  obterPermissao,
  planejarLembretes,
  reagendarLembretes,
  type EstadoPermissao,
} from '@/services/notificacoes';

export const MIN_DIAS_ANTECEDENCIA = 1;
export const MAX_DIAS_ANTECEDENCIA = 14;
/** Espera as alterações em sequência (ex.: vários toques no "+") antes de reagendar. */
const ATRASO_REAGENDAMENTO_MS = 600;

/** Resultado de ligar os lembretes, para a tela dar o feedback certo. */
export type ResultadoAtivacao = 'ativado' | 'desativado' | 'permissao-negada' | 'indisponivel';

interface LembretesContextValue {
  /** Preferência do usuário (salva no banco). */
  ativos: boolean;
  diasAntecedencia: number;
  /** Permissão do sistema operacional para exibir notificações. */
  permissao: EstadoPermissao;
  /** Quantos lembretes estão agendados no aparelho agora. */
  agendados: number;
  /** Mensagem da última falha ao agendar (null quando está tudo certo). */
  erro: string | null;
  alternarAtivos: () => Promise<ResultadoAtivacao>;
  alterarDias: (delta: number) => void;
  /** Pede a permissão de novo (quando ainda é possível perguntar). */
  pedirPermissao: () => Promise<EstadoPermissao>;
  /** Abre a tela do sistema com as permissões do app. */
  abrirAjustesDoSistema: () => void;
}

const LembretesContext = createContext<LembretesContextValue | null>(null);

/**
 * Estado global dos lembretes de validade. É usado pela aba Ajustes (liga/
 * desliga, antecedência, permissão), pelo agendador abaixo (que reage a toda
 * mudança nos itens, vinda de qualquer tela) e pelo toque na notificação, que
 * abre o item. Por isso não pode viver dentro de uma tela só.
 */
export function LembretesProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { itens } = useItems();
  const [carregado, setCarregado] = useState(false);
  const [ativos, setAtivos] = useState(CONFIGURACOES_PADRAO.notificacoesAtivas);
  const [diasAntecedencia, setDiasAntecedencia] = useState(CONFIGURACOES_PADRAO.diasAntecedencia);
  const [permissao, setPermissao] = useState<EstadoPermissao>(
    notificacoesSuportadas() ? 'nao-perguntada' : 'indisponivel',
  );
  const [agendados, setAgendados] = useState(0);
  const [erro, setErro] = useState<string | null>(null);

  // Preferências salvas + permissão atual (sem perguntar nada ao abrir o app).
  useEffect(() => {
    let ativo = true;
    (async () => {
      const [config, estado] = await Promise.all([lerConfiguracoes(db), obterPermissao(false)]);
      await configurarNotificacoes().catch(() => undefined);
      if (!ativo) return;
      setAtivos(config.notificacoesAtivas);
      setDiasAntecedencia(config.diasAntecedencia);
      setPermissao(estado);
      setCarregado(true);
    })();
    return () => {
      ativo = false;
    };
  }, [db]);

  // O usuário pode mudar a permissão nos ajustes do sistema: relê ao voltar ao app.
  useEffect(() => {
    const assinatura = AppState.addEventListener('change', (estadoApp) => {
      if (estadoApp === 'active') obterPermissao(false).then(setPermissao);
    });
    return () => assinatura.remove();
  }, []);

  // Tocar na notificação abre os detalhes do item.
  useEffect(() => {
    if (!notificacoesSuportadas()) return;
    const assinatura = Notifications.addNotificationResponseReceivedListener((resposta) => {
      const itemId = resposta.notification.request.content.data?.itemId;
      if (typeof itemId === 'string') router.push({ pathname: '/item/[id]', params: { id: itemId } });
    });
    return () => assinatura.remove();
  }, []);

  // Agendador: refaz os lembretes sempre que itens, preferências ou permissão mudam.
  useEffect(() => {
    if (!carregado) return;
    const temporizador = setTimeout(async () => {
      try {
        if (ativos && permissao === 'concedida') {
          setAgendados(await reagendarLembretes(planejarLembretes(itens, diasAntecedencia)));
        } else {
          await cancelarLembretes();
          setAgendados(0);
        }
        setErro(null);
      } catch {
        setAgendados(0);
        setErro('Não foi possível agendar os lembretes neste aparelho.');
      }
    }, ATRASO_REAGENDAMENTO_MS);
    return () => clearTimeout(temporizador);
  }, [carregado, ativos, permissao, itens, diasAntecedencia]);

  const pedirPermissao = useCallback(async () => {
    const estado = await obterPermissao(true);
    setPermissao(estado);
    return estado;
  }, []);

  const alternarAtivos = useCallback(async (): Promise<ResultadoAtivacao> => {
    if (ativos) {
      setAtivos(false);
      await salvarConfiguracao(db, 'notificacoesAtivas', false);
      return 'desativado';
    }
    const estado = await pedirPermissao();
    if (estado === 'indisponivel') return 'indisponivel';
    if (estado !== 'concedida') return 'permissao-negada';
    setAtivos(true);
    await salvarConfiguracao(db, 'notificacoesAtivas', true);
    return 'ativado';
  }, [ativos, db, pedirPermissao]);

  const alterarDias = useCallback(
    (delta: number) => {
      setDiasAntecedencia((atual) => {
        const valor = Math.min(MAX_DIAS_ANTECEDENCIA, Math.max(MIN_DIAS_ANTECEDENCIA, atual + delta));
        salvarConfiguracao(db, 'diasAntecedencia', valor).catch(() => undefined);
        return valor;
      });
    },
    [db],
  );

  const abrirAjustesDoSistema = useCallback(() => {
    Linking.openSettings().catch(() => undefined);
  }, []);

  const value = useMemo(
    () => ({
      ativos,
      diasAntecedencia,
      permissao,
      agendados,
      erro,
      alternarAtivos,
      alterarDias,
      pedirPermissao,
      abrirAjustesDoSistema,
    }),
    [ativos, diasAntecedencia, permissao, agendados, erro, alternarAtivos, alterarDias, pedirPermissao, abrirAjustesDoSistema],
  );

  return <LembretesContext.Provider value={value}>{children}</LembretesContext.Provider>;
}

export function useLembretes() {
  const context = useContext(LembretesContext);
  if (!context) {
    throw new Error('useLembretes deve ser usado dentro de um LembretesProvider');
  }
  return context;
}
