import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { ContaCard } from '@/components/conta-card';
import { useConta } from '@/context/conta-context';
import { confirmar } from '@/utils/confirmar';

const mockFeedback = jest.fn();
jest.mock('@/context/feedback-context', () => ({ useFeedback: () => ({ mostrarFeedback: mockFeedback }) }));
jest.mock('@/context/conta-context', () => ({ useConta: jest.fn() }));
jest.mock('@/utils/confirmar', () => ({ confirmar: jest.fn() }));
jest.mock('@/services/api', () => ({ URL_API: 'http://192.168.0.10:3333/api' }));

type ValorConta = ReturnType<typeof useConta>;
function contaCom(parcial: Partial<ValorConta>): ValorConta {
  return {
    conta: null,
    status: 'desconectado',
    ultimaSincronizacao: null,
    posicao: null,
    mensagemErro: null,
    criarConta: jest.fn().mockResolvedValue(undefined),
    sincronizar: jest.fn().mockResolvedValue(undefined),
    restaurarBackup: jest.fn().mockResolvedValue(3),
    desconectar: jest.fn().mockResolvedValue(undefined),
    buscarRanking: jest.fn(),
    ...parcial,
  };
}

const tocar = async (nome: string | RegExp) => {
  await act(async () => {
    await fireEvent.press(screen.getByRole('button', { name: nome }));
  });
};

describe('ContaCard sem conta', () => {
  test('valida o apelido e cria a conta', async () => {
    const valor = contaCom({});
    jest.mocked(useConta).mockReturnValue(valor);
    await render(<ContaCard />);

    await tocar('Criar conta');
    expect(screen.getByText('Use de 2 a 30 caracteres.')).toBeTruthy();
    expect(valor.criarConta).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Apelido'), 'Ana');
    await tocar('Criar conta');
    expect(valor.criarConta).toHaveBeenCalledWith('Ana');
    expect(mockFeedback).toHaveBeenCalledWith(expect.stringMatching(/Conta criada/));
  });

  test('erro ao criar mostra a mensagem', async () => {
    jest.mocked(useConta).mockReturnValue(contaCom({ criarConta: jest.fn().mockRejectedValue(new Error('Servidor fora')) }));
    await render(<ContaCard />);
    await fireEvent.changeText(screen.getByLabelText('Apelido'), 'Bia');
    await tocar('Criar conta');
    expect(mockFeedback).toHaveBeenCalledWith('Servidor fora', { tipo: 'erro' });
  });
});

describe('ContaCard com conta', () => {
  const conectada = (parcial: Partial<ValorConta> = {}) =>
    contaCom({
      conta: { id: 'id-1', apelido: 'Ana' },
      status: 'sincronizado',
      ultimaSincronizacao: '2026-11-20T10:00:00.000Z',
      posicao: 2,
      ...parcial,
    });

  test('não mostra o id da conta; sincroniza, restaura e desconecta com confirmação', async () => {
    const valor = conectada();
    jest.mocked(useConta).mockReturnValue(valor);
    jest.mocked(confirmar).mockResolvedValue(true);
    await render(<ContaCard />);

    expect(screen.getByText('Conta: Ana')).toBeTruthy();
    expect(screen.queryByText(/id-1/)).toBeNull();
    expect(screen.getByText(/2º lugar no ranking/)).toBeTruthy();

    await tocar('Sincronizar agora');
    expect(mockFeedback).toHaveBeenCalledWith('Backup enviado ao servidor');
    await tocar('Restaurar backup do servidor');
    expect(mockFeedback).toHaveBeenCalledWith('3 itens restaurados do servidor');
    await tocar('Desconectar conta');
    expect(valor.desconectar).toHaveBeenCalled();
  });

  test('cancelar a confirmação não faz nada; falhas viram aviso de erro', async () => {
    const valor = conectada({
      sincronizar: jest.fn().mockRejectedValue(new Error('x')),
      restaurarBackup: jest.fn().mockRejectedValue(new Error('x')),
    });
    jest.mocked(useConta).mockReturnValue(valor);
    jest.mocked(confirmar).mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValue(true);
    await render(<ContaCard />);

    await tocar('Restaurar backup do servidor');
    await tocar('Desconectar conta');
    expect(valor.restaurarBackup).not.toHaveBeenCalled();
    expect(valor.desconectar).not.toHaveBeenCalled();

    await tocar('Sincronizar agora');
    expect(mockFeedback).toHaveBeenCalledWith('Não foi possível falar com o servidor.', { tipo: 'erro' });
    await tocar('Restaurar backup do servidor');
    expect(mockFeedback).toHaveBeenCalledWith('Não foi possível baixar o backup.', { tipo: 'erro' });
  });

  test('servidor fora do ar e conta sem credencial mostram o motivo', async () => {
    jest.mocked(useConta).mockReturnValue(conectada({ status: 'erro', mensagemErro: 'Sem conexão.' }));
    await render(<ContaCard />);
    expect(screen.getByText(/Sem conexão\. Confira se o servidor está ligado/)).toBeTruthy();

    jest.mocked(useConta).mockReturnValue(
      conectada({ status: 'sem-credencial', mensagemErro: 'Desconecte e crie uma nova.', ultimaSincronizacao: null }),
    );
    await render(<ContaCard />);
    expect(screen.getByText('Desconecte e crie uma nova.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sincronizar agora' })).toBeDisabled();
  });
});
