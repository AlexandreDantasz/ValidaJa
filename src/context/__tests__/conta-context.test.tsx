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
    enviarBackup: jest.fn(),
    baixarBackup: jest.fn(),
    ranking: jest.fn(),
  },
}));

const respostaEnvio = { usuario: { sincronizadoEm: '2026-11-20T10:00:00.000Z' }, totalItens: 1, posicao: 2 };
const acoes: Record<string, () => Promise<unknown>> = {};

function Painel() {
  const c = useConta();
  acoes.criar = () => c.criarConta('  Ana  ');
  acoes.sincronizar = () => c.sincronizar();
  acoes.restaurar = () => c.restaurarBackup();
  acoes.desconectar = () => c.desconectar();
  acoes.ranking = () => c.buscarRanking(10);
  return (
    <>
      <Text>{`conta:${c.conta?.apelido ?? '-'} status:${c.status} posicao:${c.posicao} erro:${c.mensagemErro}`}</Text>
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

beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(configuracoes.lerConfiguracoes).mockResolvedValue({
    notificacoesAtivas: true,
    diasAntecedencia: 3,
    conquistasVistas: [],
    conta: null,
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

    expect(api.criarConta).toHaveBeenCalledWith('Ana');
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
    expect(estado()).toMatch(/status:sem-credencial .*erro:Esta conta não tem token/);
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

  test('restaurar backup troca os itens; ranking usa o token; desconectar apaga o token', async () => {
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

    await executar('desconectar');
    expect(credenciais.apagarToken).toHaveBeenCalled();
    expect(configuracoes.salvarConfiguracao).toHaveBeenCalledWith(mockDb, 'conta', null);
    expect(estado()).toBe('conta:- status:desconectado posicao:null erro:null');
    expect(await executar('restaurar')).toBe(0);
  });

  test('hook fora do provider lança erro', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(render(<Painel />)).rejects.toThrow('useConta deve ser usado dentro de um ContaProvider');
  });
});
