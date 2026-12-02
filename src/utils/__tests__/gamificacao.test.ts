import { criarItem, dia } from '@/test-utils/fabricas';
import {
  calcularPerfil,
  formatarPontos,
  nivelPorXp,
  PONTOS,
  pontosDaAcao,
  pontosDoItem,
  tituloDoNivel,
  xpParaNivel,
} from '@/utils/gamificacao';

const hoje = new Date(2026, 10, 20, 12);

describe('pontuação', () => {
  test('cada estado do item rende os pontos da tabela', () => {
    expect(pontosDoItem(criarItem())).toBe(PONTOS.cadastro);
    expect(pontosDoItem(criarItem({ status: 'consumido', dataValidade: dia(2), finalizadoEm: dia(0) }))).toBe(17);
    expect(pontosDoItem(criarItem({ status: 'consumido', dataValidade: dia(0), finalizadoEm: dia(0) }))).toBe(17);
    expect(pontosDoItem(criarItem({ status: 'consumido', dataValidade: dia(-2), finalizadoEm: dia(0) }))).toBe(7);
    expect(pontosDoItem(criarItem({ status: 'descartado', finalizadoEm: dia(0) }))).toBe(-3);
  });

  test('pontos da ação mostram só a diferença', () => {
    const item = criarItem({ dataValidade: dia(3) });
    expect(pontosDaAcao(item, 'consumido', hoje)).toBe(15);
    expect(pontosDaAcao(item, 'descartado', hoje)).toBe(-5);
    expect(pontosDaAcao(criarItem({ dataValidade: dia(-1) }), 'consumido', hoje)).toBe(5);
  });

  test('formata com sinal', () => {
    expect(formatarPontos(15)).toBe('+15 XP');
    expect(formatarPontos(0)).toBe('+0 XP');
    expect(formatarPontos(-5)).toBe('−5 XP');
  });
});

describe('níveis', () => {
  test('curva 25·(n−1)²', () => {
    expect([1, 2, 3, 4].map(xpParaNivel)).toEqual([0, 25, 100, 225]);
    expect(nivelPorXp(0)).toBe(1);
    expect(nivelPorXp(24)).toBe(1);
    expect(nivelPorXp(25)).toBe(2);
    expect(nivelPorXp(-10)).toBe(1);
  });

  test('títulos repetem o último depois do nível 6', () => {
    expect(tituloDoNivel(1)).toBe('Semente');
    expect(tituloDoNivel(6)).toBe('Floresta');
    expect(tituloDoNivel(9)).toBe('Floresta');
  });
});

describe('perfil', () => {
  test('lista vazia', () => {
    const perfil = calcularPerfil([], hoje);
    expect(perfil.xp).toBe(0);
    expect(perfil.nivel).toBe(1);
    expect(perfil.conquistasDesbloqueadas).toBe(0);
    expect(perfil.progressoNivel).toBe(0);
  });

  test('sequência de dias, conquistas e XP', () => {
    const consumidoEm = (d: number, categoria: 'laticinios' | 'carnes' | 'hortifruti' | 'mercearia' = 'laticinios') =>
      criarItem({ status: 'consumido', categoria, dataValidade: dia(d + 1), finalizadoEm: dia(d) });
    const itens = [
      consumidoEm(0, 'laticinios'),
      consumidoEm(-1, 'carnes'),
      consumidoEm(-2, 'hortifruti'),
      consumidoEm(-3, 'mercearia'),
      consumidoEm(-10),
      criarItem({ status: 'descartado', finalizadoEm: dia(-20) }),
      criarItem({ dataValidade: dia(3) }),
    ];
    const perfil = calcularPerfil(itens, hoje);

    expect(perfil.sequenciaAtual).toBe(4);
    expect(perfil.melhorSequencia).toBe(4);
    expect(perfil.consumidos).toBe(5);
    expect(perfil.descartados).toBe(1);
    expect(perfil.xp).toBe(5 * 17 - 3 + 2);
    const desbloqueadas = perfil.conquistas.filter((c) => c.desbloqueada).map((c) => c.id);
    expect(desbloqueadas).toEqual(
      expect.arrayContaining(['primeiro-item', 'primeiro-consumo', 'sequencia-3', 'desperdicio-zero', 'cardapio-variado']),
    );
    expect(desbloqueadas).not.toContain('sequencia-7');
    const dez = perfil.conquistas.find((c) => c.id === 'dez-consumidos')!;
    expect(dez.progresso).toBe(5);
  });

  test('sequência conta a partir de ontem quando hoje ainda não houve consumo', () => {
    const itens = [
      criarItem({ status: 'consumido', dataValidade: dia(5), finalizadoEm: dia(-1) }),
      criarItem({ status: 'consumido', dataValidade: dia(5), finalizadoEm: dia(-2) }),
    ];
    expect(calcularPerfil(itens, hoje).sequenciaAtual).toBe(2);
  });

  test('item vencido na lista bloqueia "Tudo sob controle"; salvo no último dia conta', () => {
    const ativos = Array.from({ length: 5 }, () => criarItem({ dataValidade: dia(4) }));
    expect(calcularPerfil(ativos, hoje).conquistas.find((c) => c.id === 'tudo-sob-controle')!.desbloqueada).toBe(true);
    const comVencido = [...ativos, criarItem({ dataValidade: dia(-1) })];
    expect(calcularPerfil(comVencido, hoje).conquistas.find((c) => c.id === 'tudo-sob-controle')!.progresso).toBe(0);

    const salvo = criarItem({ status: 'consumido', dataValidade: dia(0), finalizadoEm: dia(0) });
    expect(calcularPerfil([salvo], hoje).conquistas.find((c) => c.id === 'ultima-hora')!.desbloqueada).toBe(true);
  });

  test('XP nunca fica negativo', () => {
    const descartes = Array.from({ length: 3 }, () => criarItem({ status: 'descartado', finalizadoEm: dia(0) }));
    expect(calcularPerfil(descartes, hoje).xp).toBe(0);
  });
});
