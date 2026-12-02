import { createHash, randomBytes } from 'node:crypto';

/**
 * Token de acesso das contas. É gerado no servidor com 256 bits aleatórios,
 * entregue ao app uma única vez (na criação da conta) e guardado no banco só
 * como hash SHA-256: quem ler o banco não consegue usar os tokens.
 * Como o token já é aleatório e longo, um hash rápido (sem sal) é suficiente;
 * senhas escolhidas por pessoas precisariam de bcrypt/scrypt/argon2.
 */
const BYTES_TOKEN = 32;

export function gerarToken() {
  return randomBytes(BYTES_TOKEN).toString('base64url');
}

export function hashToken(token) {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Formato de um token gerado por `gerarToken` (43 caracteres base64url). */
const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Lê o cabeçalho `Authorization: Bearer <token>`. Devolve null se ausente ou malformado. */
export function extrairToken(cabecalho) {
  if (typeof cabecalho !== 'string') return null;
  const [esquema, token, ...resto] = cabecalho.trim().split(/\s+/);
  if (resto.length > 0 || esquema?.toLowerCase() !== 'bearer') return null;
  return FORMATO_TOKEN.test(token ?? '') ? token : null;
}
