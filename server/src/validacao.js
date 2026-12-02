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

export function validarApelido(apelido) {
  if (!ehTexto(apelido)) return ['apelido é obrigatório'];
  const tamanho = apelido.trim().length;
  if (tamanho < 2 || tamanho > 30) return ['apelido deve ter de 2 a 30 caracteres'];
  if (CARACTERE_INVISIVEL.test(apelido)) return ['apelido contém caracteres inválidos'];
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
