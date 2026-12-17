import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAssincrono = promisify(scrypt);

/**
 * Token de acesso (uma sessão por aparelho). É gerado no servidor com 256 bits
 * aleatórios, entregue ao app uma única vez (na criação da conta ou no login) e
 * guardado no banco (tabela `sessoes`) só como hash SHA-256: quem ler o banco
 * não consegue usar os tokens. Como o token já é aleatório e longo, um hash
 * rápido (sem sal) é suficiente; as senhas usam scrypt (mais abaixo).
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

/**
 * Senhas escolhidas por pessoas são fracas e repetidas: o hash precisa ser lento
 * e com sal. Usa scrypt (nativo do Node) na versão ASSÍNCRONA, que roda no pool
 * de threads do libuv e não trava o event loop. Parâmetros: N = 2^15, r = 8,
 * p = 1 (32 MB de memória por cálculo), sal aleatório de 16 bytes, chave de 64 bytes.
 *
 * Formato guardado (autoexplicativo; permite subir o custo no futuro sem
 * invalidar os hashes antigos): `scrypt$N$r$p$salBase64$hashBase64`.
 * A senha passa por NFKC antes do hash (NIST 800-63B), para que a mesma senha
 * digitada em teclados diferentes produza o mesmo resultado.
 */
const SCRYPT = { N: 2 ** 15, r: 8, p: 1 };
const BYTES_SAL = 16;
const BYTES_CHAVE = 64;
const FORMATO_HASH_SENHA = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/;

function derivar(senha, sal, { N, r, p }, bytes) {
  // maxmem acima de 128 * N * r (o mínimo que o scrypt exige), com folga.
  return scryptAssincrono(senha.normalize('NFKC'), sal, bytes, { N, r, p, maxmem: 256 * N * r * p });
}

export async function gerarHashSenha(senha) {
  const sal = randomBytes(BYTES_SAL);
  const chave = await derivar(senha, sal, SCRYPT, BYTES_CHAVE);
  const { N, r, p } = SCRYPT;
  return `scrypt$${N}$${r}$${p}$${sal.toString('base64')}$${chave.toString('base64')}`;
}

/** Lê um hash guardado. Parâmetros fora de faixas razoáveis contam como hash inválido. */
function lerHashSenha(armazenado) {
  const partes = typeof armazenado === 'string' ? FORMATO_HASH_SENHA.exec(armazenado) : null;
  if (!partes) return null;
  const [N, r, p] = partes.slice(1, 4).map(Number);
  const potenciaDe2 = (N & (N - 1)) === 0;
  if (!potenciaDe2 || N < 2 ** 14 || N > 2 ** 20 || r < 1 || r > 32 || p < 1 || p > 16) return null;
  const sal = Buffer.from(partes[4], 'base64');
  const chave = Buffer.from(partes[5], 'base64');
  if (sal.length < BYTES_SAL || chave.length < 32) return null;
  return { parametros: { N, r, p }, sal, chave };
}

/** Hash de uma senha aleatória, calculado uma vez, para gastar o mesmo tempo quando não há conta. */
let hashFalso;

/** Calcula o hash de mentira já na subida do servidor (o primeiro login não demora o dobro). */
export function prepararHashFalso() {
  hashFalso ??= gerarHashSenha(gerarToken());
  return hashFalso;
}

/**
 * Confere a senha com o hash guardado, em tempo constante (timingSafeEqual).
 * Sem hash válido (conta inexistente ou sem senha), calcula um scrypt de
 * mentira e devolve false: a resposta leva o mesmo tempo, sem revelar se a
 * conta existe.
 */
export async function verificarSenha(senha, armazenado) {
  const texto = typeof senha === 'string' ? senha : '';
  const lido = lerHashSenha(armazenado);
  if (!lido) {
    const falso = lerHashSenha(await prepararHashFalso());
    await derivar(texto, falso.sal, falso.parametros, falso.chave.length);
    return false;
  }
  const calculada = await derivar(texto, lido.sal, lido.parametros, lido.chave.length);
  return timingSafeEqual(calculada, lido.chave);
}
