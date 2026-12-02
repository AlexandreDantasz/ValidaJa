import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { criarItem, dia } from '@/test-utils/fabricas';

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn().mockResolvedValue(null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  cancelAllScheduledNotificationsAsync: jest.fn().mockResolvedValue(undefined),
  scheduleNotificationAsync: jest.fn().mockResolvedValue('id'),
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
}));

function carregar() {
  let modulo!: typeof import('@/services/notificacoes');
  jest.isolateModules(() => {
    modulo = require('@/services/notificacoes');
  });
  return modulo;
}

const agora = new Date(2026, 10, 20, 12); // 20/11, meio-dia
const plataformaOriginal = Platform.OS;
beforeEach(() => {
  Platform.OS = 'android';
});
afterEach(() => {
  Platform.OS = plataformaOriginal;
});

describe('planejarLembretes', () => {
  const { planejarLembretes, MAX_LEMBRETES, HORA_DO_LEMBRETE } = carregar();

  test('agenda aviso antecipado e no dia, às 9h, para itens ativos', () => {
    const item = criarItem({ nome: 'Leite', dataValidade: dia(5) });
    const lembretes = planejarLembretes([item], 3, agora);

    expect(lembretes.map((l) => l.id)).toEqual([`${item.id}:antecipado`, `${item.id}:no-dia`]);
    expect(lembretes[0].titulo).toBe('Leite vence em 3 dias');
    expect(lembretes[0].quando).toEqual(new Date(2026, 10, 22, HORA_DO_LEMBRETE));
    expect(lembretes[1].titulo).toBe('Leite vence hoje');
    expect(lembretes[1].quando).toEqual(new Date(2026, 10, 25, HORA_DO_LEMBRETE));
    expect(lembretes[0].itemId).toBe(item.id);
  });

  test('"amanhã" quando a antecedência é 1 dia', () => {
    const [antecipado] = planejarLembretes([criarItem({ nome: 'Pão', dataValidade: dia(4) })], 1, agora);
    expect(antecipado.titulo).toBe('Pão vence amanhã');
  });

  test('ignora finalizados, vencidos e datas que já passaram', () => {
    const lembretes = planejarLembretes(
      [
        criarItem({ status: 'consumido', finalizadoEm: dia(0) }),
        criarItem({ dataValidade: dia(-1) }),
        criarItem({ dataValidade: dia(0) }), // vence hoje: 9h de hoje já passou
        criarItem({ dataValidade: dia(2) }), // antecipado de 3 dias seria ontem
      ],
      3,
      agora,
    );
    expect(lembretes).toHaveLength(1);
    expect(lembretes[0].id).toMatch(/:no-dia$/);
  });

  test('ordena pelo mais próximo e respeita o limite do sistema', () => {
    const itens = Array.from({ length: 40 }, (_, i) => criarItem({ dataValidade: dia(40 - i) }));
    const lembretes = planejarLembretes(itens, 1, agora);
    expect(lembretes).toHaveLength(MAX_LEMBRETES);
    const tempos = lembretes.map((l) => l.quando.getTime());
    expect(tempos).toEqual([...tempos].sort((a, b) => a - b));
  });

  test('antecedência 0 agenda só o aviso do dia', () => {
    expect(planejarLembretes([criarItem({ dataValidade: dia(3) })], 0, agora)).toHaveLength(1);
  });
});

describe('recurso nativo', () => {
  test('configura handler e canal do Android uma única vez', async () => {
    const { configurarNotificacoes, CANAL_ANDROID } = carregar();
    await configurarNotificacoes();
    await configurarNotificacoes();
    expect(Notifications.setNotificationHandler).toHaveBeenCalledTimes(1);
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(CANAL_ANDROID, expect.any(Object));
    const handler = jest.mocked(Notifications.setNotificationHandler).mock.calls[0][0]!;
    await expect(handler.handleNotification({} as never)).resolves.toMatchObject({ shouldShowBanner: true });
  });

  test('no iOS não cria canal; na web não faz nada', async () => {
    Platform.OS = 'ios';
    await carregar().configurarNotificacoes();
    expect(Notifications.setNotificationChannelAsync).not.toHaveBeenCalled();
    Platform.OS = 'web';
    const web = carregar();
    await web.configurarNotificacoes();
    expect(Notifications.setNotificationHandler).toHaveBeenCalledTimes(1);
    expect(await web.obterPermissao(true)).toBe('indisponivel');
    expect(await web.reagendarLembretes([])).toBe(0);
    await web.cancelarLembretes();
    expect(Notifications.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
  });

  test('permissão: concedida, pedida, negada, não perguntada e erro', async () => {
    const { obterPermissao } = carregar();
    const get = jest.mocked(Notifications.getPermissionsAsync);
    const request = jest.mocked(Notifications.requestPermissionsAsync);

    get.mockResolvedValueOnce({ granted: true, status: 'granted', canAskAgain: true } as never);
    expect(await obterPermissao(false)).toBe('concedida');

    get.mockResolvedValueOnce({ granted: false, status: 'undetermined', canAskAgain: true } as never);
    expect(await obterPermissao(false)).toBe('nao-perguntada');
    expect(request).not.toHaveBeenCalled();

    get.mockResolvedValueOnce({ granted: false, status: 'undetermined', canAskAgain: true } as never);
    request.mockResolvedValueOnce({ granted: true, status: 'granted', canAskAgain: true } as never);
    expect(await obterPermissao(true)).toBe('concedida');

    get.mockResolvedValueOnce({ granted: false, status: 'denied', canAskAgain: false } as never);
    expect(await obterPermissao(true)).toBe('negada');
    expect(request).toHaveBeenCalledTimes(1);

    get.mockRejectedValueOnce(new Error('módulo nativo ausente'));
    expect(await obterPermissao(false)).toBe('indisponivel');
  });

  test('reagenda cancelando os anteriores e agendando cada lembrete por data', async () => {
    const { reagendarLembretes, planejarLembretes, cancelarLembretes } = carregar();
    const lembretes = planejarLembretes([criarItem({ dataValidade: dia(10) })], 3, agora);
    expect(await reagendarLembretes(lembretes)).toBe(2);
    expect(Notifications.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: lembretes[0].id,
        content: expect.objectContaining({ data: { itemId: lembretes[0].itemId } }),
        trigger: expect.objectContaining({ type: 'date', date: lembretes[0].quando }),
      }),
    );
    await cancelarLembretes();
    expect(Notifications.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(2);
  });
});
