import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Text } from 'react-native';

import { FeedbackProvider, useFeedback } from '@/context/feedback-context';
import { GamificacaoProvider, useGamificacao } from '@/context/gamificacao-context';
import { ItemsProvider, useItems } from '@/context/items-context';
import * as configuracoes from '@/database/configuracoes-repository';
import * as repositorio from '@/database/itens-repository';
import { criarItem, dia } from '@/test-utils/fabricas';

const mockDb = {};
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('@/database/itens-repository');
jest.mock('@/database/configuracoes-repository', () => ({
  lerConfiguracoes: jest.fn(),
  salvarConfiguracao: jest.fn().mockResolvedValue(undefined),
}));

describe('ItemsProvider', () => {
  const acoes: { valor?: ReturnType<typeof useItems> } = {};
  function Lista() {
    acoes.valor = useItems();
    return <Text>{`itens:${acoes.valor.itens.map((i) => i.nome).join(',')}`}</Text>;
  }

  test('carrega do banco e relê depois de cada alteração', async () => {
    const leite = criarItem({ id: '1', nome: 'Leite' });
    jest.mocked(repositorio.listarItens).mockResolvedValueOnce([leite]).mockResolvedValue([leite, criarItem({ nome: 'Pão' })]);
    await render(
      <ItemsProvider>
        <Lista />
      </ItemsProvider>,
    );
    expect(await screen.findByText('itens:Leite')).toBeTruthy();
    expect(acoes.valor!.buscarPorId('1')).toBe(leite);
    expect(acoes.valor!.buscarPorId('x')).toBeUndefined();

    const dados = { nome: 'Pão', categoria: 'mercearia' as const, quantidade: 1, dataValidade: dia(2), local: 'despensa' as const };
    await act(async () => {
      await acoes.valor!.adicionarItem(dados);
      await acoes.valor!.atualizarItem('1', dados);
      await acoes.valor!.definirStatus('1', 'consumido');
      await acoes.valor!.restaurarEstado(leite);
      await acoes.valor!.restaurarDadosExemplo();
      await acoes.valor!.substituirItens([leite]);
    });
    expect(repositorio.inserirItem).toHaveBeenCalledWith(mockDb, dados);
    expect(repositorio.atualizarItem).toHaveBeenCalledWith(mockDb, '1', dados);
    expect(repositorio.definirStatus).toHaveBeenCalledWith(mockDb, '1', 'consumido');
    expect(repositorio.restaurarItem).toHaveBeenCalledWith(mockDb, leite);
    expect(repositorio.restaurarDadosExemplo).toHaveBeenCalled();
    expect(repositorio.substituirItens).toHaveBeenCalledWith(mockDb, [leite]);
    expect(repositorio.listarItens).toHaveBeenCalledTimes(7);
    expect(screen.getByText('itens:Leite,Pão')).toBeTruthy();
  });

  test('hook fora do provider lança erro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(render(<Lista />)).rejects.toThrow('useItems deve ser usado dentro de um ItemsProvider');
  });
});

describe('GamificacaoProvider', () => {
  function Perfil() {
    const { perfil, novasConquistas, marcarConquistasVistas } = useGamificacao();
    return (
      <Text onPress={marcarConquistasVistas}>{`xp:${perfil.xp} novas:${novasConquistas}`}</Text>
    );
  }

  test('deriva o perfil dos itens e marca conquistas novas como vistas', async () => {
    jest.mocked(repositorio.listarItens).mockResolvedValue([
      criarItem({ status: 'consumido', dataValidade: dia(3, new Date()), finalizadoEm: new Date().toISOString() }),
    ]);
    jest.mocked(configuracoes.lerConfiguracoes).mockResolvedValue({
      notificacoesAtivas: true,
      diasAntecedencia: 3,
      conquistasVistas: ['primeiro-item'],
      conta: null,
      restauracaoPendente: null,
    });
    await render(
      <ItemsProvider>
        <GamificacaoProvider>
          <Perfil />
        </GamificacaoProvider>
      </ItemsProvider>,
    );
    const texto = await screen.findByText(/^xp:17 novas:[1-9]/);
    await fireEvent.press(texto);
    expect(await screen.findByText('xp:17 novas:0')).toBeTruthy();
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith(
      mockDb,
      'conquistasVistas',
      expect.arrayContaining(['primeiro-item', 'primeiro-consumo']),
    );
    // Sem novidades, marcar de novo não grava nada.
    await fireEvent.press(screen.getByText('xp:17 novas:0'));
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledTimes(1);
  });

  test('hook fora do provider lança erro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(render(<Perfil />)).rejects.toThrow('useGamificacao deve ser usado dentro de um GamificacaoProvider');
  });
});

describe('FeedbackProvider', () => {
  const ref: { mostrar?: ReturnType<typeof useFeedback>['mostrarFeedback'] } = {};
  function Gatilho() {
    ref.mostrar = useFeedback().mostrarFeedback;
    return null;
  }

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('mostra o aviso, anuncia ao leitor de tela e some sozinho', async () => {
    const anunciar = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await render(
      <FeedbackProvider>
        <Gatilho />
      </FeedbackProvider>,
    );
    await act(async () => ref.mostrar!('Item salvo'));
    expect(screen.getByText('Item salvo')).toBeTruthy();
    expect(anunciar).toHaveBeenCalledWith('Item salvo');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4100);
    });
    expect(screen.queryByText('Item salvo')).toBeNull();
  });

  test('ação (Desfazer) é executada e fecha o aviso; fechar manualmente também', async () => {
    const desfazer = jest.fn();
    await render(
      <FeedbackProvider>
        <Gatilho />
      </FeedbackProvider>,
    );
    await act(async () => ref.mostrar!('Consumido', { tipo: 'info', acao: { rotulo: 'Desfazer', aoPressionar: desfazer } }));
    await fireEvent.press(screen.getByRole('button', { name: 'Desfazer' }));
    expect(desfazer).toHaveBeenCalled();
    expect(screen.queryByText('Consumido')).toBeNull();

    await act(async () => ref.mostrar!('Erro ao salvar', { tipo: 'erro' }));
    await fireEvent.press(screen.getByRole('button', { name: /Fechar/ }));
    expect(screen.queryByText('Erro ao salvar')).toBeNull();
  });

  test('hook fora do provider lança erro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(render(<Gatilho />)).rejects.toThrow('useFeedback deve ser usado dentro de um FeedbackProvider');
  });
});
