import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { Item } from '@/types/item';
import { diasAteValidade } from '@/utils/validade';

/**
 * Recurso nativo: notificações locais (expo-notifications). Os lembretes são
 * agendados no próprio aparelho, a partir dos itens ativos e da antecedência
 * escolhida em Ajustes; não dependem de internet nem de servidor de push.
 */

export type EstadoPermissao = 'concedida' | 'negada' | 'nao-perguntada' | 'indisponivel';

export interface LembretePlanejado {
  /** Identificador estável: `<id do item>:<tipo>`; facilita depurar e testar. */
  id: string;
  itemId: string;
  titulo: string;
  corpo: string;
  quando: Date;
}

/** Hora do dia em que os lembretes disparam (9h, horário local). */
export const HORA_DO_LEMBRETE = 9;
/** O iOS guarda no máximo 64 notificações agendadas por app; ficamos abaixo disso. */
export const MAX_LEMBRETES = 60;
export const CANAL_ANDROID = 'lembretes-validade';

function noDiaAsNove(dataValidadeISO: string, diasAntes: number): Date {
  const data = new Date(dataValidadeISO);
  data.setDate(data.getDate() - diasAntes);
  data.setHours(HORA_DO_LEMBRETE, 0, 0, 0);
  return data;
}

function textoDias(dias: number) {
  return dias === 1 ? 'amanhã' : `em ${dias} dias`;
}

/**
 * Função pura que decide quais lembretes existir: para cada item ativo, um
 * aviso antecipado (N dias antes, às 9h) e um no dia do vencimento (às 9h).
 * Só entram datas futuras; os mais próximos têm prioridade quando passam do
 * limite do sistema.
 */
export function planejarLembretes(
  itens: Item[],
  diasAntecedencia: number,
  agora: Date = new Date(),
): LembretePlanejado[] {
  const lembretes: LembretePlanejado[] = [];

  for (const item of itens) {
    if (item.status !== 'ativo') continue;
    if (diasAteValidade(item.dataValidade, agora) < 0) continue; // já venceu

    if (diasAntecedencia > 0) {
      lembretes.push({
        id: `${item.id}:antecipado`,
        itemId: item.id,
        titulo: `${item.nome} vence ${textoDias(diasAntecedencia)}`,
        corpo: 'Planeje usar este item antes que ele estrague.',
        quando: noDiaAsNove(item.dataValidade, diasAntecedencia),
      });
    }
    lembretes.push({
      id: `${item.id}:no-dia`,
      itemId: item.id,
      titulo: `${item.nome} vence hoje`,
      corpo: 'Último dia para consumir. Abra o ValidaJá e marque como consumido.',
      quando: noDiaAsNove(item.dataValidade, 0),
    });
  }

  return lembretes
    .filter((lembrete) => lembrete.quando.getTime() > agora.getTime())
    .sort((a, b) => a.quando.getTime() - b.quando.getTime())
    .slice(0, MAX_LEMBRETES);
}

export function notificacoesSuportadas(): boolean {
  return Platform.OS === 'android' || Platform.OS === 'ios';
}

let configurado = false;

/** Configuração única: exibe a notificação com o app aberto e cria o canal do Android. */
export async function configurarNotificacoes(): Promise<void> {
  if (configurado || !notificacoesSuportadas()) return;
  configurado = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CANAL_ANDROID, {
      name: 'Lembretes de validade',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
}

/**
 * Consulta (e, se `pedir` for true, solicita) a permissão do sistema.
 * Qualquer falha do módulo nativo é tratada como "indisponível".
 */
export async function obterPermissao(pedir: boolean): Promise<EstadoPermissao> {
  if (!notificacoesSuportadas()) return 'indisponivel';
  try {
    let atual = await Notifications.getPermissionsAsync();
    if (!atual.granted && pedir && atual.canAskAgain) {
      atual = await Notifications.requestPermissionsAsync();
    }
    if (atual.granted) return 'concedida';
    return atual.status === 'undetermined' ? 'nao-perguntada' : 'negada';
  } catch {
    return 'indisponivel';
  }
}

/** Cancela os lembretes anteriores e agenda os novos. Devolve quantos foram agendados. */
export async function reagendarLembretes(lembretes: LembretePlanejado[]): Promise<number> {
  if (!notificacoesSuportadas()) return 0;
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const lembrete of lembretes) {
    await Notifications.scheduleNotificationAsync({
      identifier: lembrete.id,
      content: { title: lembrete.titulo, body: lembrete.corpo, data: { itemId: lembrete.itemId } },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: lembrete.quando,
        channelId: CANAL_ANDROID,
      },
    });
  }
  return lembretes.length;
}

export async function cancelarLembretes(): Promise<void> {
  if (!notificacoesSuportadas()) return;
  await Notifications.cancelAllScheduledNotificationsAsync();
}
