import type { SQLiteDatabase } from 'expo-sqlite';

import {
  CONFIGURACOES_PADRAO,
  lerConfiguracoes,
  salvarConfiguracao,
} from '@/database/configuracoes-repository';
import * as repositorio from '@/database/itens-repository';
import { migrarBanco } from '@/database/schema';
import { criarBancoFalso, criarItem } from '@/test-utils/fabricas';

const comoDb = (falso: ReturnType<typeof criarBancoFalso>) => falso as unknown as SQLiteDatabase;

describe('configurações (chave/valor em JSON)', () => {
  test('mistura salvas com o padrão', async () => {
    const falso = criarBancoFalso({
      configuracoes: [
        { chave: 'diasAntecedencia', valor: '5' },
        { chave: 'conta', valor: '{"id":"a","apelido":"Ana"}' },
      ],
    });
    const config = await lerConfiguracoes(comoDb(falso));
    expect(config).toEqual({ ...CONFIGURACOES_PADRAO, diasAntecedencia: 5, conta: { id: 'a', apelido: 'Ana' } });
  });

  test('salva com UPSERT parametrizado', async () => {
    const falso = criarBancoFalso();
    await salvarConfiguracao(comoDb(falso), 'notificacoesAtivas', false);
    const [sql, chave, valor] = falso.runAsync.mock.calls[0];
    expect(sql).toMatch(/ON CONFLICT \(chave\) DO UPDATE/);
    expect([chave, valor]).toEqual(['notificacoesAtivas', 'false']);
  });
});

describe('repositório de itens', () => {
  const linha = {
    id: 7,
    nome: 'Queijo',
    categoria: 'laticinios',
    quantidade: 2,
    data_validade: '2026-11-25T03:00:00.000Z',
    local: 'geladeira',
    status: 'consumido',
    criado_em: '2026-11-01T00:00:00.000Z',
    finalizado_em: '2026-11-20T00:00:00.000Z',
  };

  test('converte linhas snake_case em Item', async () => {
    const falso = criarBancoFalso({ itens: [linha, { ...linha, id: 8, status: 'ativo', finalizado_em: null }] });
    const itens = await repositorio.listarItens(comoDb(falso));
    expect(itens[0]).toEqual({
      id: '7',
      nome: 'Queijo',
      categoria: 'laticinios',
      quantidade: 2,
      dataValidade: linha.data_validade,
      local: 'geladeira',
      status: 'consumido',
      criadoEm: linha.criado_em,
      finalizadoEm: linha.finalizado_em,
    });
    expect(itens[1].finalizadoEm).toBeUndefined();
  });

  test('inserir, atualizar, mudar status e restaurar usam parâmetros (sem concatenar SQL)', async () => {
    const falso = criarBancoFalso();
    const db = comoDb(falso);
    const item = criarItem({ id: '3', nome: "'); DROP TABLE itens;--" });

    await repositorio.inserirItem(db, item);
    expect(falso.runAsync.mock.calls[0][0]).not.toContain(item.nome);
    expect(falso.runAsync.mock.calls[0][1]).toBe(item.nome);

    await repositorio.atualizarItem(db, '3', item);
    expect(falso.runAsync.mock.calls[1].at(-1)).toBe(3);

    await repositorio.definirStatus(db, '3', 'consumido');
    expect(falso.runAsync.mock.calls[2][1]).toBe('consumido');
    expect(typeof falso.runAsync.mock.calls[2][2]).toBe('string');
    await repositorio.definirStatus(db, '3', 'ativo');
    expect(falso.runAsync.mock.calls[3][2]).toBeNull();

    await repositorio.restaurarItem(db, item);
    expect(falso.runAsync.mock.calls[4].at(-2)).toBeNull();
  });

  test('substituir itens roda em transação e finaliza o statement', async () => {
    const falso = criarBancoFalso();
    await repositorio.substituirItens(comoDb(falso), [criarItem({ id: '10' }), criarItem({ id: 'abc' })]);
    expect(falso.withTransactionAsync).toHaveBeenCalled();
    expect(falso.runAsync).toHaveBeenCalledWith('DELETE FROM itens');
    expect(falso.preparado.executeAsync.mock.calls[0][0]).toBe(10);
    expect(falso.preparado.executeAsync.mock.calls[1][0]).toBeNull(); // id não numérico recebe id novo
    expect(falso.preparado.finalizeAsync).toHaveBeenCalled();
  });

  test('restaurar dados de exemplo apaga, zera a sequência e recria a seed', async () => {
    const falso = criarBancoFalso();
    await repositorio.restaurarDadosExemplo(comoDb(falso));
    const sqls = falso.runAsync.mock.calls.map((c) => c[0] as string);
    expect(sqls[0]).toBe('DELETE FROM itens');
    expect(sqls[1]).toMatch(/sqlite_sequence/);
    expect(falso.preparado.executeAsync.mock.calls.length).toBeGreaterThanOrEqual(10);
    expect(falso.preparado.finalizeAsync).toHaveBeenCalled();
  });
});

describe('migrações', () => {
  test('banco novo: cria as tabelas, roda a seed e grava a versão', async () => {
    const falso = criarBancoFalso();
    falso.getFirstAsync.mockResolvedValue({ user_version: 0 });
    await migrarBanco(comoDb(falso));
    expect(falso.execAsync.mock.calls[0][0]).toMatch(/CREATE TABLE itens/);
    expect(falso.execAsync).toHaveBeenLastCalledWith('PRAGMA user_version = 1');
  });

  test('banco já migrado não roda nada', async () => {
    const falso = criarBancoFalso();
    falso.getFirstAsync.mockResolvedValue({ user_version: 1 });
    await migrarBanco(comoDb(falso));
    expect(falso.execAsync).not.toHaveBeenCalled();
  });
});
