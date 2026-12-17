/** Validação dos dados recebidos pela API. Cada função devolve uma lista de erros (vazia = válido). */

export const CATEGORIAS = ['laticinios', 'carnes', 'hortifruti', 'mercearia', 'congelados', 'outros'];
export const LOCAIS = ['geladeira', 'freezer', 'despensa'];
export const STATUS = ['ativo', 'consumido', 'descartado'];

export const MAX_ITENS_POR_BACKUP = 5000;

export const MAX_QUANTIDADE = 100_000;
/** Tolerância para relógios de aparelho levemente adiantados. */
const TOLERANCIA_FUTURO_MS = 24 * 60 * 60 * 1000;

const ehTexto = (valor) => typeof valor === 'string';
/** Só ISO 8601 estrito (AAAA-MM-DD, opcionalmente com hora e fuso): o Date.parse sozinho aceita "1". */
const FORMATO_ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/;
const ehDataISO = (valor) => ehTexto(valor) && FORMATO_ISO.test(valor) && !Number.isNaN(Date.parse(valor));
/** Datas de acontecimentos (cadastro, consumo) não podem estar no futuro. */
const ehPassado = (valor, agora) => Date.parse(valor) <= agora + TOLERANCIA_FUTURO_MS;
/** Caracteres de controle, formatação invisível (zero-width, bidi) etc.: permitiriam imitar outro apelido. */
const CARACTERE_INVISIVEL = /\p{C}/u;

/** Tamanho em caracteres (code points): um emoji conta 1, como no length() do SQLite. */
const tamanho = (texto) => [...texto].length;

export const SENHA_MIN = 8;
export const SENHA_MAX = 128;

/**
 * Forma usada para comparar apelidos (unicidade e login): NFKC junta formas
 * compatíveis (ex.: "ａｎａ", de largura total, vira "ana"), depois sem espaços
 * nas pontas e em minúsculas. O apelido exibido continua o original (com trim).
 * Fica em JS porque o lower() do SQLite só trata ASCII.
 */
export function normalizarApelido(apelido) {
  return apelido.normalize('NFKC').trim().toLowerCase();
}

export function validarApelido(apelido) {
  if (!ehTexto(apelido)) return ['apelido é obrigatório'];
  if (CARACTERE_INVISIVEL.test(apelido) || CARACTERE_INVISIVEL.test(apelido.normalize('NFKC')))
    return ['apelido contém caracteres inválidos'];
  // Confere o original (é o que vai para o banco) e a forma NFKC (é a que identifica a conta).
  for (const forma of [apelido.trim(), apelido.normalize('NFKC').trim()]) {
    const total = tamanho(forma);
    if (total < 2 || total > 30) return ['apelido deve ter de 2 a 30 caracteres'];
  }
  return [];
}

/**
 * Senha (NIST SP 800-63B): só tamanho, de 8 a 128 caracteres, sem regras de
 * composição. Conta a forma NFKC, que é a que vai para o hash. Recusa a senha
 * igual ao apelido (a primeira que alguém tentaria).
 */
export function validarSenha(senha, apelido) {
  if (!ehTexto(senha)) return ['senha é obrigatória'];
  const total = tamanho(senha.normalize('NFKC'));
  if (total < SENHA_MIN || total > SENHA_MAX) return [`senha deve ter de ${SENHA_MIN} a ${SENHA_MAX} caracteres`];
  if (ehTexto(apelido) && normalizarApelido(senha) === normalizarApelido(apelido))
    return ['senha não pode ser igual ao apelido'];
  return [];
}

export function validarItem(item, indice, agora = Date.now()) {
  const prefixo = `itens[${indice}]`;
  if (typeof item !== 'object' || item === null) return [`${prefixo} deve ser um objeto`];

  const erros = [];
  if (!ehTexto(item.id) || item.id.length === 0 || item.id.length > 64) erros.push(`${prefixo}.id inválido`);
  if (!ehTexto(item.nome) || item.nome.trim().length === 0 || item.nome.length > 120)
    erros.push(`${prefixo}.nome inválido`);
  if (!CATEGORIAS.includes(item.categoria)) erros.push(`${prefixo}.categoria inválida`);
  if (!Number.isFinite(item.quantidade) || item.quantidade <= 0 || item.quantidade > MAX_QUANTIDADE)
    erros.push(`${prefixo}.quantidade inválida`);
  if (!ehDataISO(item.dataValidade)) erros.push(`${prefixo}.dataValidade inválida`);
  if (!LOCAIS.includes(item.local)) erros.push(`${prefixo}.local inválido`);
  if (!STATUS.includes(item.status)) erros.push(`${prefixo}.status inválido`);
  if (!ehDataISO(item.criadoEm) || !ehPassado(item.criadoEm, agora)) erros.push(`${prefixo}.criadoEm inválido`);

  const finalizado = item.finalizadoEm ?? null;
  if (finalizado !== null && (!ehDataISO(finalizado) || !ehPassado(finalizado, agora)))
    erros.push(`${prefixo}.finalizadoEm inválido`);
  if ((item.status === 'ativo') !== (finalizado === null))
    erros.push(`${prefixo}.finalizadoEm deve existir só para itens consumidos ou descartados`);

  return erros;
}

export function validarListaItens(itens) {
  if (!Array.isArray(itens)) return ['itens deve ser uma lista'];
  if (itens.length > MAX_ITENS_POR_BACKUP) return [`no máximo ${MAX_ITENS_POR_BACKUP} itens por backup`];

  const agora = Date.now();
  const erros = itens.flatMap((item, indice) => validarItem(item, indice, agora));
  const ids = new Set();
  for (const item of itens) {
    if (item && ids.has(item.id)) erros.push(`id repetido: ${item.id}`);
    ids.add(item?.id);
  }
  return erros;
}
