import type { useConta } from '@/context/conta-context';

export type ValorConta = ReturnType<typeof useConta>;

/** Valor falso do ContaContext para testar componentes sem servidor nem banco. */
export function contaCom(parcial: Partial<ValorConta> = {}): ValorConta {
  return {
    conta: null,
    status: 'desconectado',
    ultimaSincronizacao: null,
    posicao: null,
    mensagemErro: null,
    temSenha: null,
    restauracaoPendente: null,
    criarConta: jest.fn().mockResolvedValue(undefined),
    entrar: jest.fn(),
    sincronizar: jest.fn().mockResolvedValue(undefined),
    restaurarBackup: jest.fn().mockResolvedValue(3),
    manterItensDoAparelho: jest.fn(),
    sair: jest.fn().mockResolvedValue(undefined),
    definirSenha: jest.fn().mockResolvedValue(undefined),
    trocarApelido: jest.fn().mockResolvedValue(undefined),
    buscarRanking: jest.fn(),
    ...parcial,
  };
}
