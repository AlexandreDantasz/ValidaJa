import type { Item } from '@/types/item';

/** Data local à meia-noite, como o app grava `dataValidade`, deslocada em dias a partir de `base`. */
export function dia(deslocamento: number, base = new Date(2026, 10, 20, 12)): string {
  const data = new Date(base);
  data.setHours(0, 0, 0, 0);
  data.setDate(data.getDate() + deslocamento);
  return data.toISOString();
}

let proximoId = 1;

export function criarItem(sobrescrever: Partial<Item> = {}): Item {
  const id = String(proximoId++);
  return {
    id,
    nome: `Item ${id}`,
    categoria: 'laticinios',
    quantidade: 1,
    dataValidade: dia(5),
    local: 'geladeira',
    status: 'ativo',
    criadoEm: dia(-1),
    ...sobrescrever,
  };
}

/**
 * Banco SQLite falso para testar repositórios e contextos sem o módulo nativo.
 * Guarda as chamadas e devolve linhas configuráveis.
 */
export function criarBancoFalso(linhas: Record<string, unknown[]> = {}) {
  const preparado = {
    executeAsync: jest.fn().mockResolvedValue(undefined),
    finalizeAsync: jest.fn().mockResolvedValue(undefined),
  };
  const db = {
    linhas,
    preparado,
    getAllAsync: jest.fn(async (sql: string) => {
      const tabela = Object.keys(linhas).find((nome) => sql.includes(nome));
      return tabela ? linhas[tabela] : [];
    }),
    getFirstAsync: jest.fn().mockResolvedValue(null),
    runAsync: jest.fn().mockResolvedValue({ changes: 1, lastInsertRowId: 1 }),
    execAsync: jest.fn().mockResolvedValue(undefined),
    prepareAsync: jest.fn().mockResolvedValue(preparado),
    withTransactionAsync: jest.fn(async (fn: () => Promise<void>) => fn()),
  };
  return db;
}
