import { act, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { ContaProvider, useConta } from '@/context/conta-context';
import * as configuracoes from '@/database/configuracoes-repository';
import { api, ErroApi } from '@/services/api';
import * as credenciais from '@/services/credenciais';
import { criarItem } from '@/test-utils/fabricas';

const mockDb = {};
const mockItens = { lista: [criarItem()], substituirItens: jest.fn().mockResolvedValue(undefined) };

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('@/context/items-context', () => ({
  useItems: () => ({ itens: mockItens.lista, substituirItens: mockItens.substituirItens }),
}));
jest.mock('@/database/configuracoes-repository', () => ({
  lerConfiguracoes: jest.fn(),
  salvarConfiguracao: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/services/credenciais', () => ({
  lerToken: jest.fn(),
  salvarToken: jest.fn().mockResolvedValue(undefined),
  apagarToken: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/services/api', () => ({
  ErroApi: jest.requireActual('@/services/api').ErroApi,
  api: {
    criarConta: jest.fn(),
    entrar: jest.fn(),
    sair: jest.fn(),
    definirSenha: jest.fn(),
    trocarApelido: jest.fn(),
    enviarBackup: jest.fn(),
    baixarBackup: jest.fn(),
    ranking: jest.fn(),
  },
}));

const respostaEnvio = { usuario: { sincronizadoEm: '2026-11-20T10:00:00.000Z' }, totalItens: 1, posicao: 2 };
const SENHA = 'senha-secreta-1';
const acoes: Record<string, () => Promise<unknown>> = {};

function Painel() {
  const c = useConta();
  acoes.criar = () => c.criarConta('  Ana  ', SENHA);
  acoes.entrar = () => c.entrar(' Ana ', SENHA);
  acoes.sincronizar = () => c.sincronizar();
  acoes.restaurar = () => c.restaurarBackup();
  acoes.manter = async () => c.manterItensDoAparelho();
  acoes.sair = () => c.sair();
  acoes.definirSenha = () => c.definirSenha({ novaSenha: SENHA });
  acoes.trocarApelido = () => c.trocarApelido('  Bia ');
  acoes.ranking = () => c.buscarRanking(10);
  return (
    <>
      <Text>{`conta:${c.conta?.apelido ?? '-'} status:${c.status} posicao:${c.posicao} erro:${c.mensagemErro}`}</Text>
      <Text>{`senha:${c.temSenha} pendente:${c.restauracaoPendente ? JSON.stringify(c.restauracaoPendente) : '-'}`}</Text>
      <Pressable accessibilityLabel="nada" />
    </>
  );
}

async function avancar(ms = 2000) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function montar() {
  await render(
    <ContaProvider>
      <Painel />
    </ContaProvider>,
  );
  await avancar(0);
}

async function executar(nome: string) {
  let resultado: unknown;
  let falha: { erro: unknown } | null = null;
  // O erro é capturado dentro do act (para o React aplicar o novo estado) e relançado depois.
  await act(async () => {
    try {
      resultado = await acoes[nome]();
    } catch (erro) {
      falha = { erro };
    }
  });
  if (falha) throw (falha as { erro: unknown }).erro;
  return resultado;
}

const estado = () => screen.getByText(/^conta:/).props.children as string;
const extra = () => screen.getByText(/^senha:/).props.children as string;

beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(configuracoes.lerConfiguracoes).mockResolvedValue({
    notificacoesAtivas: true,
    diasAntecedencia: 3,
    conquistasVistas: [],
    conta: null,
    restauracaoPendente: null,
  });
  jest.mocked(credenciais.lerToken).mockResolvedValue(null);
  jest.mocked(api.enviarBackup).mockResolvedValue(respostaEnvio as never);
});
afterEach(() => jest.useRealTimers());

const comConta = () =>
  jest.mocked(configuracoes.lerConfiguracoes).mockResolvedValue({
    notificacoesAtivas: true,
    diasAntecedencia: 3,
    conquistasVistas: [],
    conta: { id: 'id-1', apelido: 'Ana' },
    restauracaoPendente: null,
  });

describe('ContaProvider', () => {
  test('sem conta: desconectado, nada é enviado', async () => {
    await montar();
    await avancar();
    expect(estado()).toBe('conta:- status:desconectado posicao:null erro:null');
    expect(api.enviarBackup).not.toHaveBeenCalled();
  });

  test('criar conta guarda o token no armazenamento seguro antes da conta e sincroniza', async () => {
    jest.mocked(api.criarConta).mockResolvedValue({ id: 'id-1', apelido: 'Ana', token: 'tk' } as never);
    await montar();
    await executar('criar');

    expect(api.criarConta).toHaveBeenCalledWith('Ana', SENHA);
    const ordemToken = jest.mocked(credenciais.salvarToken).mock.invocationCallOrder[0];
    const ordemConta = jest.mocked(configuracoes.salvarConfiguracao).mock.invocationCallOrder[0];
    expect(ordemToken).toBeLessThan(ordemConta);
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith(mockDb, 'conta', { id: 'id-1', apelido: 'Ana' });

    await avancar();
    expect(api.enviarBackup).toHaveBeenCalledWith({ id: 'id-1', token: 'tk' }, mockItens.lista);
    expect(estado()).toBe('conta:Ana status:sincronizado posicao:2 erro:null');
  });

  test('conta salva sem token (criada antes da etapa 8) pede para reconectar e não envia', async () => {
    comConta();
    await montar();
    await avancar();
    expect(estado()).toMatch(/status:sem-credencial .*erro:Esta conta não tem chave de acesso/);
    expect(api.enviarBackup).not.toHaveBeenCalled();
  });

  test('com token salvo, sincroniza sozinho; erro de rede vira "erro" e 401 vira "sem-credencial"', async () => {
    comConta();
    jest.mocked(credenciais.lerToken).mockResolvedValue('tk');
    await montar();
    await avancar();
    expect(estado()).toContain('status:sincronizado');

    jest.mocked(api.enviarBackup).mockRejectedValueOnce(new ErroApi('Sem conexão', 0));
    await expect(executar('sincronizar')).rejects.toThrow('Sem conexão');
    expect(estado()).toContain('status:erro');

    jest.mocked(api.enviarBackup).mockRejectedValueOnce(new ErroApi('não reconheceu', 401));
    await expect(executar('sincronizar')).rejects.toThrow();
    expect(estado()).toContain('status:sem-credencial');

    jest.mocked(api.enviarBackup).mockRejectedValueOnce('falha estranha');
    await expect(executar('sincronizar')).rejects.toBe('falha estranha');
    expect(estado()).toContain('erro:Erro desconhecido.');
  });

  test('restaurar backup troca os itens; ranking usa o token; sair encerra a sessão e apaga o token', async () => {
    comConta();
    jest.mocked(credenciais.lerToken).mockResolvedValue('tk');
    jest.mocked(api.baixarBackup).mockResolvedValue({ itens: [criarItem(), criarItem()] });
    jest.mocked(api.ranking).mockResolvedValue({ jogadores: [{ posicao: 1, apelido: 'Ana', xp: 2, nivel: 1, conquistas: 0, voce: true }] });
    await montar();
    await avancar();

    expect(await executar('restaurar')).toBe(2);
    expect(mockItens.substituirItens).toHaveBeenCalled();
    expect(await executar('ranking')).toHaveLength(1);
    expect(api.ranking).toHaveBeenCalledWith(10, 'tk');

    jest.mocked(api.sair).mockResolvedValue(undefined);
    await executar('sair');
    expect(api.sair).toHaveBeenCalledWith({ id: 'id-1', token: 'tk' });
    expect(credenciais.apagarToken).toHaveBeenCalled();
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith(mockDb, 'conta', null);
    expect(estado()).toBe('conta:- status:desconectado posicao:null erro:null');
    expect(await executar('restaurar')).toBe(0);
  });

  test('temSenha vem do servidor: desconhecido até a primeira resposta', async () => {
    comConta();
    jest.mocked(credenciais.lerToken).mockResolvedValue('tk');
    jest.mocked(api.enviarBackup).mockResolvedValue({ ...respostaEnvio, usuario: { ...respostaEnvio.usuario, temSenha: false } } as never);
    await montar();
    expect(extra()).toBe('senha:null pendente:-');
    await avancar();
    expect(extra()).toBe('senha:false pendente:-');
  });

  test('entrar sem backup no servidor guarda a sessão e sincroniza os itens do aparelho', async () => {
    jest.mocked(api.entrar).mockResolvedValue({ id: 'id-9', apelido: 'Ana', token: 'tk9', temSenha: true } as never);
    jest.mocked(api.baixarBackup).mockResolvedValue({ itens: [] });
    await montar();
    expect(await executar('entrar')).toEqual({ itensNoServidor: 0, itensNoAparelho: 1 });
    expect(api.entrar).toHaveBeenCalledWith('Ana', SENHA);
    expect(credenciais.salvarToken).toHaveBeenCalledWith('tk9');
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith(mockDb, 'conta', { id: 'id-9', apelido: 'Ana' });
    expect(extra()).toBe('senha:true pendente:-');
    await avancar();
    expect(api.enviarBackup).toHaveBeenCalledWith({ id: 'id-9', token: 'tk9' }, mockItens.lista);
  });

  test('entrar com backup no servidor não envia nada até o usuário escolher', async () => {
    jest.mocked(api.entrar).mockResolvedValue({ id: 'id-9', apelido: 'Ana', token: 'tk9', temSenha: true } as never);
    jest.mocked(api.baixarBackup).mockResolvedValue({ itens: [criarItem(), criarItem(), criarItem()] });
    await montar();
    expect(await executar('entrar')).toEqual({ itensNoServidor: 3, itensNoAparelho: 1 });
    await avancar(5000);
    expect(api.enviarBackup).not.toHaveBeenCalled();
    expect(extra()).toBe('senha:true pendente:{"itensNoServidor":3,"itensNoAparelho":1}');
    await executar('sincronizar'); // manual também espera a escolha
    expect(api.enviarBackup).not.toHaveBeenCalled();

    // Escolher "trazer da conta" restaura e libera a sincronização.
    expect(await executar('restaurar')).toBe(3);
    expect(mockItens.substituirItens).toHaveBeenCalled();
    expect(extra()).toBe('senha:true pendente:-');
  });

  test('restaurar chamado logo após entrar (closure de antes do login) usa a sessão nova', async () => {
    jest.mocked(api.entrar).mockResolvedValue({ id: 'id-9', apelido: 'Ana', token: 'tk9', temSenha: true } as never);
    jest.mocked(api.baixarBackup).mockResolvedValue({ itens: [criarItem(), criarItem()] });
    await montar();
    // Como no formulário de entrar: as duas funções vêm do mesmo render, anterior ao login.
    const { entrar: entrarAntigo, restaurar: restaurarAntigo } = acoes;
    let total: unknown;
    await act(async () => {
      await entrarAntigo();
      total = await restaurarAntigo();
    });
    expect(total).toBe(2);
    expect(api.baixarBackup).toHaveBeenLastCalledWith({ id: 'id-9', token: 'tk9' });
    expect(mockItens.substituirItens).toHaveBeenCalled();
  });

  test('a escolha pendente é salva antes da sessão e, ao reabrir o app, continua bloqueando o envio', async () => {
    jest.mocked(api.entrar).mockResolvedValue({ id: 'id-9', apelido: 'Ana', token: 'tk9', temSenha: true } as never);
    jest.mocked(api.baixarBackup).mockResolvedValue({ itens: [criarItem(), criarItem()] });
    await montar();
    await executar('entrar');
    const pendencia = { itensNoServidor: 2, itensNoAparelho: 1 };
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith(mockDb, 'restauracaoPendente', pendencia);
    const ordemPendencia = jest
      .mocked(configuracoes.salvarConfiguracao)
      .mock.calls.findIndex(([, chave]) => chave === 'restauracaoPendente');
    const ordemConta = jest
      .mocked(configuracoes.salvarConfiguracao)
      .mock.calls.findIndex(([, chave]) => chave === 'conta');
    expect(ordemPendencia).toBeLessThan(ordemConta);
    expect(jest.mocked(configuracoes.salvarConfiguracao).mock.invocationCallOrder[ordemPendencia]).toBeLessThan(
      jest.mocked(credenciais.salvarToken).mock.invocationCallOrder[0],
    );
  });

  test('app reaberto com escolha pendente salva não envia os itens do aparelho', async () => {
    jest.mocked(configuracoes.lerConfiguracoes).mockResolvedValue({
      notificacoesAtivas: true,
      diasAntecedencia: 3,
      conquistasVistas: [],
      conta: { id: 'id-1', apelido: 'Ana' },
      restauracaoPendente: { itensNoServidor: 50, itensNoAparelho: 3 },
    });
    jest.mocked(credenciais.lerToken).mockResolvedValue('tk');
    await montar();
    await avancar(5000);
    expect(api.enviarBackup).not.toHaveBeenCalled();
    expect(extra()).toContain('"itensNoServidor":50');

    await executar('manter');
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith(mockDb, 'restauracaoPendente', null);
    await avancar();
    expect(api.enviarBackup).toHaveBeenCalled();
  });

  test('apelido trocado pelo servidor (ex.: "Ana-2" na migração) é atualizado no aparelho', async () => {
    comConta();
    jest.mocked(credenciais.lerToken).mockResolvedValue('tk');
    jest.mocked(api.enviarBackup).mockResolvedValue({
      ...respostaEnvio,
      usuario: { ...respostaEnvio.usuario, apelido: 'Ana-2' },
    } as never);
    await montar();
    await avancar();
    expect(estado()).toContain('conta:Ana-2');
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith(mockDb, 'conta', { id: 'id-1', apelido: 'Ana-2' });
    // Trocar só o apelido não dispara outro envio.
    await avancar(5000);
    expect(api.enviarBackup).toHaveBeenCalledTimes(1);
  });

  test('entrar: falha ao consultar o backup deixa a escolha pendente; "manter os do aparelho" libera o envio', async () => {
    jest.mocked(api.entrar).mockResolvedValue({ id: 'id-9', apelido: 'Ana', token: 'tk9', temSenha: true } as never);
    jest.mocked(api.baixarBackup).mockRejectedValue(new ErroApi('Sem conexão', 0));
    await montar();
    expect(await executar('entrar')).toEqual({ itensNoServidor: -1, itensNoAparelho: 1 });
    await avancar();
    expect(api.enviarBackup).not.toHaveBeenCalled();
    await executar('manter');
    await avancar();
    expect(api.enviarBackup).toHaveBeenCalledWith({ id: 'id-9', token: 'tk9' }, mockItens.lista);
  });

  test('entrar com senha errada não guarda nada', async () => {
    jest.mocked(api.entrar).mockRejectedValue(new ErroApi('Apelido ou senha incorretos.', 401));
    await montar();
    await expect(executar('entrar')).rejects.toThrow('Apelido ou senha incorretos.');
    expect(credenciais.salvarToken).not.toHaveBeenCalled();
    expect(configuracoes.salvarConfiguracao).not.toHaveBeenCalled();
    expect(estado()).toContain('conta:- status:desconectado');
  });

  test('a senha nunca é persistida nem registrada em log', async () => {
    const espioes = (['log', 'info', 'warn', 'error', 'debug'] as const).map((metodo) =>
      jest.spyOn(console, metodo).mockImplementation(() => undefined),
    );
    jest.mocked(api.criarConta).mockResolvedValue({ id: 'id-1', apelido: 'Ana', token: 'tk', temSenha: true } as never);
    jest.mocked(api.entrar).mockResolvedValue({ id: 'id-1', apelido: 'Ana', token: 'tk2', temSenha: true } as never);
    jest.mocked(api.baixarBackup).mockResolvedValue({ itens: [] });
    jest.mocked(api.definirSenha).mockResolvedValue({ temSenha: true } as never);
    jest.mocked(api.sair).mockResolvedValue(undefined);
    await montar();
    await executar('criar');
    await executar('definirSenha');
    await executar('sair');
    await executar('entrar');
    await avancar();

    const gravado = JSON.stringify([
      jest.mocked(credenciais.salvarToken).mock.calls,
      jest.mocked(configuracoes.salvarConfiguracao).mock.calls,
      ...espioes.map((espiao) => espiao.mock.calls),
    ]);
    expect(gravado).not.toContain(SENHA);
    // O estado exposto pelo contexto também não guarda a senha.
    expect(JSON.stringify(screen.toJSON())).not.toContain(SENHA);
    espioes.forEach((espiao) => espiao.mockRestore());
  });

  test('sair funciona mesmo sem rede', async () => {
    comConta();
    jest.mocked(credenciais.lerToken).mockResolvedValue('tk');
    jest.mocked(api.sair).mockRejectedValue(new ErroApi('Sem conexão', 0));
    await montar();
    await avancar();
    await executar('sair');
    expect(credenciais.apagarToken).toHaveBeenCalled();
    expect(estado()).toBe('conta:- status:desconectado posicao:null erro:null');
  });

  test('conta sem token: sair não chama o servidor; definir senha e trocar apelido recusam', async () => {
    comConta();
    await montar();
    await expect(executar('definirSenha')).rejects.toMatchObject({ status: 401 });
    await expect(executar('trocarApelido')).rejects.toMatchObject({ status: 401 });
    await executar('sair');
    expect(api.sair).not.toHaveBeenCalled();
  });

  test('definir senha marca a conta como protegida; trocar apelido salva o novo nome', async () => {
    comConta();
    jest.mocked(credenciais.lerToken).mockResolvedValue('tk');
    jest.mocked(api.enviarBackup).mockResolvedValue({ ...respostaEnvio, usuario: { ...respostaEnvio.usuario, temSenha: false } } as never);
    jest.mocked(api.definirSenha).mockResolvedValue({} as never); // servidor sem o campo: assume que agora tem
    jest.mocked(api.trocarApelido).mockResolvedValue({ id: 'id-1', apelido: 'Bia' } as never);
    await montar();
    await avancar();
    expect(extra()).toContain('senha:false');

    await executar('definirSenha');
    expect(api.definirSenha).toHaveBeenCalledWith({ id: 'id-1', token: 'tk' }, { novaSenha: SENHA });
    expect(extra()).toContain('senha:true');

    await executar('trocarApelido');
    expect(api.trocarApelido).toHaveBeenCalledWith({ id: 'id-1', token: 'tk' }, 'Bia');
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith(mockDb, 'conta', { id: 'id-1', apelido: 'Bia' });
    expect(estado()).toContain('conta:Bia');
  });

  test('hook fora do provider lança erro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(render(<Painel />)).rejects.toThrow('useConta deve ser usado dentro de um ContaProvider');
  });
});
