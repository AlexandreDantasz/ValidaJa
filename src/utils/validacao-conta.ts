/**
 * Regras do apelido e da senha, iguais às do servidor, checadas no aparelho
 * antes de enviar (prevenção de erros: o usuário vê o problema no próprio
 * campo, sem esperar a resposta da rede).
 */
export const APELIDO_MIN = 2;
export const APELIDO_MAX = 30;
export const SENHA_MIN = 8;
export const SENHA_MAX = 128;

/** Texto de ajuda exibido sob o campo de senha nova desde o início, não só depois do erro. */
export const AJUDA_SENHA = `Mínimo de ${SENHA_MIN} caracteres. Não use o seu apelido.`;

export const AVISO_SEM_RECUPERACAO =
  'Guarde sua senha; sem ela não é possível recuperar a conta em outro aparelho. Não há recuperação por e-mail.';

/** Mesma forma do servidor: NFKC, sem espaços nas pontas e em minúsculas (" ANA " = "ana"). */
const normalizar = (texto: string) => texto.normalize('NFKC').trim().toLowerCase();

/** Conta caracteres como o servidor (pontos de código da forma NFKC): um emoji conta como 1. */
export const contarCaracteres = (texto: string) => [...texto.normalize('NFKC')].length;

export function validarApelido(apelido: string): string | undefined {
  const tamanho = contarCaracteres(apelido.trim());
  if (tamanho === 0) return 'Digite um apelido.';
  if (tamanho < APELIDO_MIN || tamanho > APELIDO_MAX) return `Use de ${APELIDO_MIN} a ${APELIDO_MAX} caracteres.`;
  return undefined;
}

/** Valida uma senha nova (criar conta, definir ou trocar senha). */
export function validarSenhaNova(senha: string, apelido: string): string | undefined {
  const tamanho = contarCaracteres(senha);
  if (tamanho === 0) return 'Crie uma senha.';
  if (tamanho < SENHA_MIN) {
    const faltam = SENHA_MIN - tamanho;
    return `A senha precisa de pelo menos ${SENHA_MIN} caracteres (faltam ${faltam}).`;
  }
  if (tamanho > SENHA_MAX) return `A senha pode ter no máximo ${SENHA_MAX} caracteres.`;
  if (apelido.trim() && normalizar(senha) === normalizar(apelido)) return 'A senha não pode ser igual ao apelido.';
  return undefined;
}

export function validarConfirmacao(senha: string, confirmacao: string): string | undefined {
  if (confirmacao.length === 0) return 'Repita a senha para confirmar.';
  if (confirmacao !== senha) return 'As senhas não são iguais. Digite de novo.';
  return undefined;
}

/** Para entrar, só confere se foi preenchida: as regras de tamanho são da criação. */
export function validarSenhaInformada(senha: string, rotulo = 'sua senha'): string | undefined {
  return senha.length === 0 ? `Digite ${rotulo}.` : undefined;
}
