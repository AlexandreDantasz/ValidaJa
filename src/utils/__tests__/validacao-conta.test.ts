import {
  validarApelido,
  validarConfirmacao,
  validarSenhaInformada,
  validarSenhaNova,
} from '@/utils/validacao-conta';

describe('validação da conta (mesmas regras do servidor)', () => {
  test('apelido: obrigatório, de 2 a 30 caracteres sem contar espaços nas pontas', () => {
    expect(validarApelido('   ')).toBe('Digite um apelido.');
    expect(validarApelido(' a ')).toBe('Use de 2 a 30 caracteres.');
    expect(validarApelido('x'.repeat(31))).toBe('Use de 2 a 30 caracteres.');
    expect(validarApelido(' Ana ')).toBeUndefined();
  });

  test('senha nova: 8 a 128 caracteres e diferente do apelido (sem maiúsculas nem espaços nas pontas)', () => {
    expect(validarSenhaNova('', 'Ana')).toBe('Crie uma senha.');
    expect(validarSenhaNova('1234567', 'Ana')).toBe('A senha precisa de pelo menos 8 caracteres (faltam 1).');
    expect(validarSenhaNova('x'.repeat(129), 'Ana')).toBe('A senha pode ter no máximo 128 caracteres.');
    expect(validarSenhaNova('ANA MARIA', 'ana maria')).toBe('A senha não pode ser igual ao apelido.');
    expect(validarSenhaNova(' ANA MARIA ', 'ana maria')).toBe('A senha não pode ser igual ao apelido.');
    // Espaços internos contam, como no servidor.
    expect(validarSenhaNova('anamaria', 'Ana Maria')).toBeUndefined();
    // Emoji conta como um caractere só (o servidor conta pontos de código).
    expect(validarSenhaNova('🍎🍎🍎🍎🍎🍎🍎', 'Ana')).toMatch(/faltam 1/);
    expect(validarSenhaNova('anamaria', '')).toBeUndefined();
    expect(validarSenhaNova('despensa-cheia', 'Ana')).toBeUndefined();
    expect(validarSenhaNova('x'.repeat(128), 'Ana')).toBeUndefined();
  });

  test('confirmação e senha informada', () => {
    expect(validarConfirmacao('abc', '')).toBe('Repita a senha para confirmar.');
    expect(validarConfirmacao('abc', 'abd')).toBe('As senhas não são iguais. Digite de novo.');
    expect(validarConfirmacao('abc', 'abc')).toBeUndefined();
    expect(validarSenhaInformada('')).toBe('Digite sua senha.');
    expect(validarSenhaInformada('', 'a senha atual')).toBe('Digite a senha atual.');
    expect(validarSenhaInformada('x')).toBeUndefined();
  });
});
