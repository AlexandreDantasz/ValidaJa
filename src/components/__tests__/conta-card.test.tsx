import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { ContaCard } from '@/components/conta-card';
import { useConta } from '@/context/conta-context';
import { contaCom, type ValorConta } from '@/test-utils/conta';
import { confirmar } from '@/utils/confirmar';

const mockFeedback = jest.fn();
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/context/feedback-context', () => ({ useFeedback: () => ({ mostrarFeedback: mockFeedback }) }));
jest.mock('@/context/conta-context', () => ({ useConta: jest.fn() }));
jest.mock('@/utils/confirmar', () => ({ confirmar: jest.fn() }));
jest.mock('@/services/api', () => ({ URL_API: 'http://192.168.0.10:3333/api' }));

const tocar = async (nome: string | RegExp) => {
  await act(async () => {
    await fireEvent.press(screen.getByRole('button', { name: nome }));
  });
};

describe('ContaCard sem conta', () => {
  test('criar conta é a ação principal; entrar fica logo abaixo; nenhum formulário de senha aqui', async () => {
    jest.mocked(useConta).mockReturnValue(contaCom({}));
    await render(<ContaCard />);

    expect(screen.getByText(/Só pedimos um apelido e uma senha, sem e-mail/)).toBeTruthy();
    expect(screen.queryByLabelText('Senha')).toBeNull();
    await tocar('Criar conta');
    expect(router.push).toHaveBeenCalledWith('/conta/criar');
    await tocar('Já tenho conta: entrar');
    expect(router.push).toHaveBeenCalledWith('/conta/entrar');
  });
});

describe('ContaCard com conta', () => {
  const conectada = (parcial: Partial<ValorConta> = {}) =>
    contaCom({
      conta: { id: 'id-1', apelido: 'Ana' },
      status: 'sincronizado',
      ultimaSincronizacao: '2026-11-20T10:00:00.000Z',
      posicao: 2,
      temSenha: true,
      ...parcial,
    });

  test('não mostra o id da conta; sincroniza, restaura e sai com confirmação', async () => {
    const valor = conectada();
    jest.mocked(useConta).mockReturnValue(valor);
    jest.mocked(confirmar).mockResolvedValue(true);
    await render(<ContaCard />);

    expect(screen.getByText('Conta: Ana')).toBeTruthy();
    expect(screen.queryByText(/id-1/)).toBeNull();
    expect(screen.getByText(/2º lugar no ranking/)).toBeTruthy();
    // Horário no fuso do Brasil (10:00 UTC = 07:00 em Brasília).
    expect(screen.getByText(/Último envio: 20\/11.*07:00/)).toBeTruthy();
    expect(screen.queryByText(/Defina uma senha/)).toBeNull();

    await tocar('Sincronizar agora');
    expect(mockFeedback).toHaveBeenCalledWith('Backup enviado ao servidor');
    await tocar('Restaurar backup do servidor');
    expect(mockFeedback).toHaveBeenCalledWith('3 itens restaurados do servidor');
    await tocar('Sair da conta');
    expect(jest.mocked(confirmar).mock.calls.at(-1)?.[0]).toMatchObject({
      titulo: 'Sair da conta?',
      mensagem: expect.stringMatching(/entre com seu apelido e senha\.$/),
    });
    expect(valor.sair).toHaveBeenCalled();
    expect(mockFeedback).toHaveBeenCalledWith('Você saiu da conta', { tipo: 'info' });
  });

  test('trocar apelido e trocar senha abrem as telas próprias', async () => {
    jest.mocked(useConta).mockReturnValue(conectada());
    await render(<ContaCard />);
    await tocar('Trocar apelido');
    expect(router.push).toHaveBeenCalledWith('/conta/apelido');
    await tocar('Trocar senha');
    expect(router.push).toHaveBeenCalledWith('/conta/senha');
  });

  test('conta sem senha: aviso fixo com "Definir senha" e saída que avisa da perda da conta', async () => {
    const valor = conectada({ temSenha: false });
    jest.mocked(useConta).mockReturnValue(valor);
    jest.mocked(confirmar).mockResolvedValueOnce(false);
    await render(<ContaCard />);

    expect(screen.getByText('Defina uma senha para não perder sua conta')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Trocar senha' })).toBeNull();
    await tocar('Definir senha');
    expect(router.push).toHaveBeenCalledWith('/conta/senha');

    await tocar('Sair da conta');
    expect(confirmar).toHaveBeenCalledWith(
      expect.objectContaining({
        titulo: 'Sair sem definir uma senha?',
        mensagem: expect.stringMatching(/inacessível para sempre.*defina uma senha antes de sair/),
        rotuloConfirmar: 'Sair e perder a conta',
        destrutivo: true,
      }),
    );
    expect(valor.sair).not.toHaveBeenCalled();
  });

  test('sem saber se há senha (servidor fora), a saída avisa do risco', async () => {
    jest.mocked(useConta).mockReturnValue(conectada({ temSenha: null, status: 'erro', mensagemErro: 'Sem conexão.' }));
    jest.mocked(confirmar).mockResolvedValue(false);
    await render(<ContaCard />);
    expect(screen.queryByText(/Defina uma senha/)).toBeNull();
    await tocar('Sair da conta');
    expect(jest.mocked(confirmar).mock.calls[0][0].mensagem).toMatch(/Se você nunca definiu uma senha/);
  });

  test('escolha pendente após entrar: trazer da conta ou manter os do aparelho, sem sincronizar antes', async () => {
    const valor = conectada({ restauracaoPendente: { itensNoServidor: 12, itensNoAparelho: 15 } });
    jest.mocked(useConta).mockReturnValue(valor);
    jest.mocked(confirmar).mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await render(<ContaCard />);

    expect(screen.getByText(/Backup em espera/)).toBeTruthy();
    expect(screen.getByText(/Sua conta tem 12 itens salvos e este aparelho tem 15 itens/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sincronizar agora' })).toBeNull();

    await tocar('Trazer os itens da conta');
    expect(valor.restaurarBackup).toHaveBeenCalled();

    await tocar('Manter os deste aparelho');
    expect(valor.manterItensDoAparelho).not.toHaveBeenCalled();
    await tocar('Manter os deste aparelho');
    expect(jest.mocked(confirmar).mock.calls[2][0].mensagem).toMatch(/Os 12 itens salvos na sua conta serão apagados/);
    expect(valor.manterItensDoAparelho).toHaveBeenCalled();
  });

  test('pendência sem conseguir consultar o backup explica e confirma de forma genérica', async () => {
    const valor = conectada({ restauracaoPendente: { itensNoServidor: -1, itensNoAparelho: 2 } });
    jest.mocked(useConta).mockReturnValue(valor);
    jest.mocked(confirmar).mockResolvedValue(true);
    await render(<ContaCard />);
    expect(screen.getByText(/Não deu para consultar o backup/)).toBeTruthy();
    await tocar('Manter os deste aparelho');
    expect(jest.mocked(confirmar).mock.calls[0][0].mensagem).toMatch(/O backup salvo na sua conta/);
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
    await tocar('Sair da conta');
    expect(valor.restaurarBackup).not.toHaveBeenCalled();
    expect(valor.sair).not.toHaveBeenCalled();

    await tocar('Sincronizar agora');
    expect(mockFeedback).toHaveBeenCalledWith('Não foi possível falar com o servidor.', { tipo: 'erro' });
    await tocar('Restaurar backup do servidor');
    expect(mockFeedback).toHaveBeenCalledWith('Não foi possível baixar o backup. Tente de novo.', { tipo: 'erro' });
  });

  test('servidor fora do ar e conta sem credencial mostram o motivo', async () => {
    jest.mocked(useConta).mockReturnValue(conectada({ status: 'erro', mensagemErro: 'Sem conexão.' }));
    await render(<ContaCard />);
    expect(screen.getByText(/Sem conexão\. Confira se o servidor está ligado/)).toBeTruthy();

    jest.mocked(useConta).mockReturnValue(
      conectada({ status: 'sem-credencial', mensagemErro: 'Saia e entre de novo.', ultimaSincronizacao: null }),
    );
    jest.mocked(confirmar).mockResolvedValue(false);
    await render(<ContaCard />);
    expect(screen.getByText('Saia e entre de novo.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sincronizar agora' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Trocar apelido' })).toBeNull();
    await tocar('Sair da conta');
    expect(jest.mocked(confirmar).mock.calls.at(-1)?.[0].mensagem).toMatch(/não tem mais acesso/);
  });
});
