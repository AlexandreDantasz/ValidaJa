import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { Aviso } from '@/components/aviso';
import { CampoSenha } from '@/components/campo-senha';
import {
  FormularioApelido,
  FormularioCriarConta,
  FormularioEntrar,
  FormularioSenha,
} from '@/components/conta-formularios';
import { LembreteSenha, MENSAGEM_LEMBRETE_SENHA } from '@/components/lembrete-senha';
import { useConta } from '@/context/conta-context';
import { ErroApi } from '@/services/api';
import { contaCom } from '@/test-utils/conta';
import { confirmar } from '@/utils/confirmar';

const mockFeedback = jest.fn();
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/context/feedback-context', () => ({ useFeedback: () => ({ mostrarFeedback: mockFeedback }) }));
jest.mock('@/context/conta-context', () => ({ useConta: jest.fn() }));
jest.mock('@/utils/confirmar', () => ({ confirmar: jest.fn() }));

const SENHA = 'despensa-cheia';

const digitar = (rotulo: string, texto: string) => fireEvent.changeText(screen.getByLabelText(rotulo), texto);
const tocar = async (nome: string | RegExp) => {
  await act(async () => {
    await fireEvent.press(screen.getByRole('button', { name: nome }));
  });
};

describe('CampoSenha', () => {
  test('oculta o texto, alterna mostrar/ocultar e usa as dicas de preenchimento certas', async () => {
    await render(<CampoSenha label="Senha" tipo="nova" value="" onChangeText={jest.fn()} ajuda="Mínimo de 8" />);
    const campo = screen.getByLabelText('Senha');
    expect(campo.props.secureTextEntry).toBe(true);
    expect(campo.props.autoComplete).toBe('new-password');
    expect(campo.props.textContentType).toBe('newPassword');
    expect(campo.props.autoCapitalize).toBe('none');
    expect(campo.props.autoCorrect).toBe(false);
    expect(campo.props.accessibilityHint).toBe('Mínimo de 8');
    expect(screen.getByText('Mínimo de 8')).toBeTruthy();

    await tocar('Mostrar senha');
    expect(screen.getByLabelText('Senha').props.secureTextEntry).toBe(false);
    await tocar('Ocultar senha');
    expect(screen.getByLabelText('Senha').props.secureTextEntry).toBe(true);
  });

  test('senha atual usa a dica de senha existente', async () => {
    await render(<CampoSenha label="Senha atual" tipo="atual" value="" onChangeText={jest.fn()} />);
    const campo = screen.getByLabelText('Senha atual');
    expect(campo.props.autoComplete).toBe('current-password');
    expect(campo.props.textContentType).toBe('password');
  });
});

describe('Aviso', () => {
  test('urgente é anunciado como alerta; com título, o leitor lê título e mensagem juntos', async () => {
    await render(<Aviso tom="perigo" mensagem="Falhou" urgente />);
    expect(screen.getByRole('alert')).toBeTruthy();
    await render(<Aviso tom="info" titulo="Título" mensagem="Texto" />);
    expect(screen.getByLabelText('Título. Texto')).toBeTruthy();
  });
});

describe('FormularioCriarConta', () => {
  test('mostra o mínimo de 8 caracteres antes de qualquer erro e quanto falta enquanto digita', async () => {
    jest.mocked(useConta).mockReturnValue(contaCom());
    await render(<FormularioCriarConta aoConcluir={jest.fn()} />);
    expect(screen.getByText(/Mínimo de 8 caracteres/)).toBeTruthy();
    expect(screen.getByText(/sem ela não é possível recuperar a conta em outro aparelho/)).toBeTruthy();
    await digitar('Senha', 'abc');
    expect(screen.getByText(/Faltam 5 caracteres para o mínimo de 8/)).toBeTruthy();
    await digitar('Senha', 'abcdefg');
    expect(screen.getByText(/Faltam 1 caractere|Falta/)).toBeTruthy();
  });

  test('valida cada campo antes de enviar e não chama o servidor', async () => {
    const valor = contaCom();
    jest.mocked(useConta).mockReturnValue(valor);
    await render(<FormularioCriarConta aoConcluir={jest.fn()} />);

    await tocar('Criar conta');
    expect(screen.getByText('Digite um apelido.')).toBeTruthy();
    expect(screen.getByText('Crie uma senha.')).toBeTruthy();
    expect(screen.getByText('Repita a senha para confirmar.')).toBeTruthy();

    await digitar('Apelido', 'Ana Maria');
    await digitar('Senha', ' ANA MARIA ');
    await digitar('Confirmar senha', 'outra');
    await tocar('Criar conta');
    expect(screen.queryByText('Digite um apelido.')).toBeNull();
    expect(screen.getByText('A senha não pode ser igual ao apelido.')).toBeTruthy();
    expect(screen.getByText('As senhas não são iguais. Digite de novo.')).toBeTruthy();
    expect(valor.criarConta).not.toHaveBeenCalled();
  });

  test('cria a conta, avisa e fecha', async () => {
    const valor = contaCom();
    jest.mocked(useConta).mockReturnValue(valor);
    const aoConcluir = jest.fn();
    await render(<FormularioCriarConta aoConcluir={aoConcluir} />);

    await digitar('Apelido', 'Ana');
    await digitar('Senha', SENHA);
    await digitar('Confirmar senha', SENHA);
    await tocar('Criar conta');
    expect(valor.criarConta).toHaveBeenCalledTimes(1);
    expect(valor.criarConta).toHaveBeenCalledWith('Ana', SENHA);
    expect(mockFeedback).toHaveBeenCalledWith(expect.stringMatching(/^Conta criada/));
    expect(aoConcluir).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockFeedback.mock.calls)).not.toContain(SENHA);
  });

  test('apelido em uso (409) aparece no campo apelido; outros erros num aviso geral', async () => {
    const criarConta = jest
      .fn()
      .mockRejectedValueOnce(new ErroApi('Este apelido já está em uso. Escolha outro.', 409))
      .mockRejectedValueOnce(new ErroApi('Sem conexão com o servidor do ValidaJá.', 0));
    jest.mocked(useConta).mockReturnValue(contaCom({ criarConta }));
    const aoConcluir = jest.fn();
    await render(<FormularioCriarConta aoConcluir={aoConcluir} />);
    await digitar('Apelido', 'Ana');
    await digitar('Senha', SENHA);
    await digitar('Confirmar senha', SENHA);

    await tocar('Criar conta');
    expect(screen.getByLabelText('Apelido').props.accessibilityHint).toBe('Este apelido já está em uso. Escolha outro.');
    await digitar('Apelido', 'Ana 2');
    expect(screen.queryByText(/já está em uso/)).toBeNull();

    await tocar('Criar conta');
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Sem conexão com o servidor do ValidaJá.')).toBeTruthy();
    expect(aoConcluir).not.toHaveBeenCalled();
  });
});

describe('FormularioEntrar', () => {
  async function preencherEEntrar() {
    await digitar('Apelido', 'Ana');
    await digitar('Senha', SENHA);
    await tocar('Entrar');
  }

  test('campos vazios pedem preenchimento; credenciais erradas aparecem num aviso geral', async () => {
    const entrar = jest.fn().mockRejectedValue(new ErroApi('Apelido ou senha incorretos. Confira e tente de novo.', 401));
    jest.mocked(useConta).mockReturnValue(contaCom({ entrar }));
    await render(<FormularioEntrar aoConcluir={jest.fn()} />);

    expect(screen.getByLabelText('Apelido').props.autoComplete).toBe('username');
    expect(screen.getByLabelText('Apelido').props.autoCapitalize).toBe('none');
    expect(screen.getByText(/Não há recuperação por e-mail/)).toBeTruthy();

    await tocar('Entrar');
    expect(screen.getByText('Digite seu apelido.')).toBeTruthy();
    expect(screen.getByText('Digite sua senha.')).toBeTruthy();
    expect(entrar).not.toHaveBeenCalled();

    await preencherEEntrar();
    expect(entrar).toHaveBeenCalledWith('Ana', SENHA);
    expect(screen.getByText('Apelido ou senha incorretos. Confira e tente de novo.')).toBeTruthy();
    await digitar('Senha', 'x');
    expect(screen.queryByText(/incorretos/)).toBeNull();
  });

  test('conta sem backup: entra e avisa que os itens do aparelho vão para a conta', async () => {
    const valor = contaCom({ entrar: jest.fn().mockResolvedValue({ itensNoServidor: 0, itensNoAparelho: 4 }) });
    jest.mocked(useConta).mockReturnValue(valor);
    const aoConcluir = jest.fn();
    await render(<FormularioEntrar aoConcluir={aoConcluir} />);
    await preencherEEntrar();
    expect(mockFeedback).toHaveBeenCalledWith('Você entrou como Ana. Os itens deste aparelho serão salvos na sua conta.');
    expect(valor.restaurarBackup).not.toHaveBeenCalled();
    expect(confirmar).not.toHaveBeenCalled();
    expect(aoConcluir).toHaveBeenCalled();
  });

  test('aparelho vazio: restaura o backup sem perguntar', async () => {
    const valor = contaCom({ entrar: jest.fn().mockResolvedValue({ itensNoServidor: 3, itensNoAparelho: 0 }) });
    jest.mocked(useConta).mockReturnValue(valor);
    await render(<FormularioEntrar aoConcluir={jest.fn()} />);
    await preencherEEntrar();
    expect(confirmar).not.toHaveBeenCalled();
    expect(valor.restaurarBackup).toHaveBeenCalled();
    expect(mockFeedback).toHaveBeenCalledWith('Você entrou como Ana. 3 itens restaurados da sua conta.');
  });

  test('aparelho com itens: confirma antes de substituir; cancelar deixa a escolha para Ajustes', async () => {
    const valor = contaCom({ entrar: jest.fn().mockResolvedValue({ itensNoServidor: 12, itensNoAparelho: 15 }) });
    jest.mocked(useConta).mockReturnValue(valor);
    jest.mocked(confirmar).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await render(<FormularioEntrar aoConcluir={jest.fn()} />);

    await preencherEEntrar();
    expect(confirmar).toHaveBeenCalledWith(
      expect.objectContaining({
        titulo: 'Trazer os itens da sua conta?',
        mensagem: 'Sua conta tem 12 itens salvos. Eles vão substituir os 15 itens que estão neste aparelho.',
        destrutivo: true,
      }),
    );
    expect(valor.restaurarBackup).not.toHaveBeenCalled();
    expect(mockFeedback).toHaveBeenLastCalledWith(expect.stringMatching(/Nada foi alterado/), { tipo: 'info' });

    await preencherEEntrar();
    expect(valor.restaurarBackup).toHaveBeenCalled();
  });

  test('falha ao consultar ou baixar o backup não impede de entrar', async () => {
    const entrar = jest
      .fn()
      .mockResolvedValueOnce({ itensNoServidor: -1, itensNoAparelho: 2 })
      .mockResolvedValueOnce({ itensNoServidor: 1, itensNoAparelho: 0 });
    const valor = contaCom({ entrar, restaurarBackup: jest.fn().mockRejectedValue(new Error('x')) });
    jest.mocked(useConta).mockReturnValue(valor);
    const aoConcluir = jest.fn();
    await render(<FormularioEntrar aoConcluir={aoConcluir} />);

    await preencherEEntrar();
    expect(mockFeedback).toHaveBeenLastCalledWith(expect.stringMatching(/Não deu para consultar o backup/), {
      tipo: 'info',
    });
    await preencherEEntrar();
    expect(mockFeedback).toHaveBeenLastCalledWith(expect.stringMatching(/Não deu para baixar o backup/), { tipo: 'erro' });
    expect(aoConcluir).toHaveBeenCalledTimes(2);
  });
});

describe('FormularioSenha', () => {
  test('conta sem senha: define sem pedir a atual', async () => {
    const valor = contaCom({ conta: { id: 'id-1', apelido: 'Ana' }, temSenha: false });
    jest.mocked(useConta).mockReturnValue(valor);
    const aoConcluir = jest.fn();
    await render(<FormularioSenha aoConcluir={aoConcluir} />);

    expect(screen.queryByLabelText('Senha atual')).toBeNull();
    expect(screen.getByText(/entra na conta "Ana" em outro aparelho/)).toBeTruthy();
    await digitar('Nova senha', 'ana');
    await digitar('Confirmar nova senha', 'ana');
    await tocar('Definir senha');
    expect(screen.getByText(/pelo menos 8 caracteres \(faltam 5\)/)).toBeTruthy();

    await digitar('Nova senha', SENHA);
    await digitar('Confirmar nova senha', SENHA);
    await tocar('Definir senha');
    expect(valor.definirSenha).toHaveBeenCalledWith({ novaSenha: SENHA });
    expect(mockFeedback).toHaveBeenCalledWith(expect.stringMatching(/^Senha definida/));
    expect(aoConcluir).toHaveBeenCalled();
  });

  test('trocar senha pede a atual; 401 aparece no campo da senha atual', async () => {
    const definirSenha = jest
      .fn()
      .mockRejectedValueOnce(new ErroApi('A senha atual está incorreta.', 401))
      .mockRejectedValueOnce(new ErroApi('Sem conexão.', 0))
      .mockResolvedValueOnce(undefined);
    jest.mocked(useConta).mockReturnValue(contaCom({ conta: { id: 'id-1', apelido: 'Ana' }, temSenha: true, definirSenha }));
    await render(<FormularioSenha aoConcluir={jest.fn()} />);

    await tocar('Trocar senha');
    expect(screen.getByText('Digite a senha atual.')).toBeTruthy();

    await digitar('Senha atual', 'antiga-senha');
    await digitar('Nova senha', SENHA);
    await digitar('Confirmar nova senha', SENHA);
    await tocar('Trocar senha');
    expect(definirSenha).toHaveBeenCalledWith({ senhaAtual: 'antiga-senha', novaSenha: SENHA });
    expect(screen.getByLabelText('Senha atual').props.accessibilityHint).toBe('A senha atual está incorreta.');

    await tocar('Trocar senha');
    expect(screen.getByText('Sem conexão.')).toBeTruthy();
    await tocar('Trocar senha');
    expect(mockFeedback).toHaveBeenCalledWith('Senha alterada');
  });
});

describe('FormularioApelido', () => {
  test('vem preenchido; recusa o mesmo apelido; 409 no campo; sucesso fecha', async () => {
    const trocarApelido = jest
      .fn()
      .mockRejectedValueOnce(new ErroApi('Este apelido já está em uso. Escolha outro.', 409))
      .mockRejectedValueOnce(new ErroApi('Sem conexão.', 0))
      .mockResolvedValueOnce(undefined);
    jest.mocked(useConta).mockReturnValue(contaCom({ conta: { id: 'id-1', apelido: 'Ana' }, trocarApelido }));
    const aoConcluir = jest.fn();
    await render(<FormularioApelido aoConcluir={aoConcluir} />);

    expect(screen.getByLabelText('Novo apelido').props.value).toBe('Ana');
    await tocar('Salvar apelido');
    expect(screen.getByText('Esse já é o seu apelido.')).toBeTruthy();
    await digitar('Novo apelido', 'B');
    await tocar('Salvar apelido');
    expect(screen.getByText('Use de 2 a 30 caracteres.')).toBeTruthy();

    await digitar('Novo apelido', 'Bia');
    await tocar('Salvar apelido');
    expect(screen.getByText('Este apelido já está em uso. Escolha outro.')).toBeTruthy();
    await tocar('Salvar apelido');
    expect(screen.getByRole('alert')).toBeTruthy();
    await tocar('Salvar apelido');
    expect(trocarApelido).toHaveBeenLastCalledWith('Bia');
    expect(mockFeedback).toHaveBeenCalledWith('Apelido alterado para Bia');
    expect(aoConcluir).toHaveBeenCalled();
  });
});

describe('LembreteSenha', () => {
  test('avisa uma única vez por sessão, só quando o servidor confirmou que não há senha', async () => {
    jest.mocked(useConta).mockReturnValue(contaCom({ temSenha: null }));
    const { rerender } = await render(<LembreteSenha />);
    expect(mockFeedback).not.toHaveBeenCalled();

    jest.mocked(useConta).mockReturnValue(contaCom({ temSenha: false }));
    await rerender(<LembreteSenha />);
    expect(mockFeedback).toHaveBeenCalledTimes(1);
    const [mensagem, opcoes] = mockFeedback.mock.calls[0];
    expect(mensagem).toBe(MENSAGEM_LEMBRETE_SENHA);
    opcoes.acao.aoPressionar();
    expect(router.push).toHaveBeenCalledWith('/conta/senha');

    jest.mocked(useConta).mockReturnValue(contaCom({ temSenha: true }));
    await rerender(<LembreteSenha />);
    jest.mocked(useConta).mockReturnValue(contaCom({ temSenha: false }));
    await rerender(<LembreteSenha />);
    expect(mockFeedback).toHaveBeenCalledTimes(1);
  });
});
