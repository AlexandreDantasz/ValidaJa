import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { AppState, Linking, Pressable, Text } from 'react-native';

import { LembretesProvider, useLembretes } from '@/context/lembretes-context';
import * as configuracoes from '@/database/configuracoes-repository';
import * as servico from '@/services/notificacoes';
import { criarItem, dia } from '@/test-utils/fabricas';

const mockItens = { atual: [] as ReturnType<typeof criarItem>[] };

const mockDb = {};
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/context/items-context', () => ({ useItems: () => ({ itens: mockItens.atual }) }));
jest.mock('@/database/configuracoes-repository', () => ({
  CONFIGURACOES_PADRAO: { notificacoesAtivas: true, diasAntecedencia: 3, conquistasVistas: [], conta: null, restauracaoPendente: null },
  lerConfiguracoes: jest.fn(),
  salvarConfiguracao: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
}));
jest.mock('@/services/notificacoes', () => {
  const real = jest.requireActual('@/services/notificacoes');
  return {
    ...real,
    notificacoesSuportadas: jest.fn(() => true),
    configurarNotificacoes: jest.fn().mockResolvedValue(undefined),
    obterPermissao: jest.fn(),
    reagendarLembretes: jest.fn(async (lista: unknown[]) => lista.length),
    cancelarLembretes: jest.fn().mockResolvedValue(undefined),
  };
});


let resultado: string | undefined;

function Painel() {
  const l = useLembretes();
  return (
    <>
      <Text>{`ativos:${l.ativos} dias:${l.diasAntecedencia} permissao:${l.permissao} agendados:${l.agendados} erro:${l.erro}`}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="alternar" onPress={async () => (resultado = await l.alternarAtivos())} />
      <Pressable accessibilityRole="button" accessibilityLabel="mais" onPress={() => l.alterarDias(1)} />
      <Pressable accessibilityRole="button" accessibilityLabel="menos" onPress={() => l.alterarDias(-20)} />
      <Pressable accessibilityRole="button" accessibilityLabel="pedir" onPress={() => l.pedirPermissao()} />
      <Pressable accessibilityRole="button" accessibilityLabel="ajustes" onPress={() => l.abrirAjustesDoSistema()} />
    </>
  );
}

async function montar() {
  await render(
    <LembretesProvider>
      <Painel />
    </LembretesProvider>,
  );
  // Deixa o carregamento inicial e o agendador (0,6 s) rodarem.
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
}

async function pressionar(rotulo: string) {
  await fireEvent.press(screen.getByLabelText(rotulo));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(10);
  });
}

const estado = () => screen.getByText(/^ativos:/).props.children as string;

beforeEach(() => {
  jest.useFakeTimers();
  resultado = undefined;
  mockItens.atual = [criarItem({ dataValidade: dia(30, new Date()) })];
  jest.mocked(configuracoes.lerConfiguracoes).mockResolvedValue({
    notificacoesAtivas: true,
    diasAntecedencia: 3,
    conquistasVistas: [],
    conta: null,
    restauracaoPendente: null,
  });
});
afterEach(() => jest.useRealTimers());

describe('LembretesProvider (estado global + recurso nativo)', () => {
  test('com permissão concedida, agenda os lembretes dos itens', async () => {
    jest.mocked(servico.obterPermissao).mockResolvedValue('concedida');
    await montar();
    expect(estado()).toBe('ativos:true dias:3 permissao:concedida agendados:2 erro:null');
    expect(servico.obterPermissao).toHaveBeenCalledWith(false); // não pergunta ao abrir o app
    expect(servico.reagendarLembretes).toHaveBeenCalledTimes(1);
  });

  test('sem permissão, cancela e não agenda nada', async () => {
    jest.mocked(servico.obterPermissao).mockResolvedValue('nao-perguntada');
    await montar();
    expect(estado()).toContain('permissao:nao-perguntada agendados:0');
    expect(servico.cancelarLembretes).toHaveBeenCalled();
    expect(servico.reagendarLembretes).not.toHaveBeenCalled();
  });

  test('ligar pede permissão: negada mantém desligado; concedida liga e salva', async () => {
    jest.mocked(configuracoes.lerConfiguracoes).mockResolvedValue({
      notificacoesAtivas: false,
      diasAntecedencia: 3,
      conquistasVistas: [],
      conta: null,
      restauracaoPendente: null,
    });
    jest.mocked(servico.obterPermissao).mockResolvedValue('negada');
    await montar();

    await pressionar('alternar');
    expect(resultado).toBe('permissao-negada');
    expect(estado()).toContain('ativos:false');
    expect(servico.obterPermissao).toHaveBeenLastCalledWith(true);

    jest.mocked(servico.obterPermissao).mockResolvedValue('concedida');
    await pressionar('alternar');
    expect(resultado).toBe('ativado');
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith({}, 'notificacoesAtivas', true);

    await pressionar('alternar');
    expect(resultado).toBe('desativado');
    expect(estado()).toContain('ativos:false');
  });

  test('plataforma sem suporte informa indisponível', async () => {
    jest.mocked(configuracoes.lerConfiguracoes).mockResolvedValue({
      notificacoesAtivas: false,
      diasAntecedencia: 3,
      conquistasVistas: [],
      conta: null,
      restauracaoPendente: null,
    });
    jest.mocked(servico.obterPermissao).mockResolvedValue('indisponivel');
    await montar();
    await pressionar('alternar');
    expect(resultado).toBe('indisponivel');
  });

  test('antecedência fica entre 1 e 14 e reagenda', async () => {
    jest.mocked(servico.obterPermissao).mockResolvedValue('concedida');
    await montar();
    await pressionar('mais');
    expect(estado()).toContain('dias:4');
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith({}, 'diasAntecedencia', 4);
    await pressionar('menos');
    expect(estado()).toContain('dias:1');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(servico.reagendarLembretes).toHaveBeenCalledTimes(2); // as duas mudanças foram agrupadas
  });

  test('falha ao agendar vira mensagem de erro, sem quebrar', async () => {
    jest.mocked(servico.obterPermissao).mockResolvedValue('concedida');
    jest.mocked(servico.reagendarLembretes).mockRejectedValueOnce(new Error('nativo'));
    await montar();
    expect(estado()).toContain('agendados:0 erro:Não foi possível agendar');
  });

  test('relê a permissão ao voltar ao app, abre ajustes e navega pela notificação', async () => {
    const ouvintes: ((estado: string) => void)[] = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_tipo, fn) => {
      ouvintes.push(fn as (estado: string) => void);
      return { remove: jest.fn() } as never;
    });
    const abrir = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    jest.mocked(servico.obterPermissao).mockResolvedValue('concedida');
    await montar();

    jest.mocked(servico.obterPermissao).mockResolvedValue('negada');
    await act(async () => {
      ouvintes.forEach((fn) => fn('active'));
    });
    expect(estado()).toContain('permissao:negada');

    await pressionar('pedir');
    await pressionar('ajustes');
    expect(abrir).toHaveBeenCalled();

    const aoResponder = jest.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls[0][0];
    aoResponder({ notification: { request: { content: { data: { itemId: '42' } } } } } as never);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/item/[id]', params: { id: '42' } });
    aoResponder({ notification: { request: { content: { data: {} } } } } as never);
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  test('hook fora do provider lança erro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(render(<Painel />)).rejects.toThrow('useLembretes deve ser usado dentro de um LembretesProvider');
  });
});
