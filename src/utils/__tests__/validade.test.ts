import {
  adicionarDias,
  descricaoPrazo,
  diasAteValidade,
  formatarData,
  urgenciaPorDias,
} from '@/utils/validade';

const hoje = new Date(2026, 10, 20, 15, 30);

describe('validade', () => {
  test('conta os dias até a validade ignorando o horário', () => {
    expect(diasAteValidade(new Date(2026, 10, 20, 0).toISOString(), hoje)).toBe(0);
    expect(diasAteValidade(new Date(2026, 10, 23, 23).toISOString(), hoje)).toBe(3);
    expect(diasAteValidade(new Date(2026, 10, 18).toISOString(), hoje)).toBe(-2);
  });

  test.each([
    [-1, 'vencido'],
    [0, 'urgente'],
    [2, 'urgente'],
    [3, 'atencao'],
    [5, 'atencao'],
    [6, 'ok'],
  ])('%i dias → %s', (dias, urgencia) => {
    expect(urgenciaPorDias(dias)).toBe(urgencia);
  });

  test.each([
    [-1, 'Venceu há 1 dia'],
    [-3, 'Venceu há 3 dias'],
    [0, 'Vence hoje'],
    [1, 'Vence amanhã'],
    [4, 'Vence em 4 dias'],
  ])('descrição do prazo para %i', (dias, texto) => {
    expect(descricaoPrazo(dias)).toBe(texto);
  });

  test('adiciona dias a partir do início do dia', () => {
    const resultado = new Date(adicionarDias(3, hoje));
    expect(resultado.getDate()).toBe(23);
    expect(resultado.getHours()).toBe(0);
  });

  test('formata a data no padrão brasileiro', () => {
    expect(formatarData(new Date(2026, 0, 5).toISOString())).toBe('05/01/2026');
  });
});
