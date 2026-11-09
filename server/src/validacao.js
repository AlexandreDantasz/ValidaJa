/** Validação dos dados recebidos pela API. Cada função devolve uma lista de erros (vazia = válido). */

export const CATEGORIAS = ['laticinios', 'carnes', 'hortifruti', 'mercearia', 'congelados', 'outros'];
export const LOCAIS = ['geladeira', 'freezer', 'despensa'];
export const STATUS = ['ativo', 'consumido', 'descartado'];

export const MAX_ITENS_POR_BACKUP = 5000;

const ehTexto = (valor) => typeof valor === 'string';
const ehDataISO = (valor) => ehTexto(valor) && !Number.isNaN(Date.parse(valor));

export function validarApelido(apelido) {
  if (!ehTexto(apelido)) return ['apelido é obrigatório'];
  const tamanho = apelido.trim().length;
  if (tamanho < 2 || tamanho > 30) return ['apelido deve ter de 2 a 30 caracteres'];
  return [];
}

export function validarItem(item, indice) {
  const prefixo = `itens[${indice}]`;
  if (typeof item !== 'object' || item === null) return [`${prefixo} deve ser um objeto`];

  const erros = [];
  if (!ehTexto(item.id) || item.id.length === 0 || item.id.length > 64) erros.push(`${prefixo}.id inválido`);
  if (!ehTexto(item.nome) || item.nome.trim().length === 0 || item.nome.length > 120)
    erros.push(`${prefixo}.nome inválido`);
  if (!CATEGORIAS.includes(item.categoria)) erros.push(`${prefixo}.categoria inválida`);
  if (typeof item.quantidade !== 'number' || !(item.quantidade > 0)) erros.push(`${prefixo}.quantidade inválida`);
  if (!ehDataISO(item.dataValidade)) erros.push(`${prefixo}.dataValidade inválida`);
  if (!LOCAIS.includes(item.local)) erros.push(`${prefixo}.local inválido`);
  if (!STATUS.includes(item.status)) erros.push(`${prefixo}.status inválido`);
  if (!ehDataISO(item.criadoEm)) erros.push(`${prefixo}.criadoEm inválido`);

  const finalizado = item.finalizadoEm ?? null;
  if (finalizado !== null && !ehDataISO(finalizado)) erros.push(`${prefixo}.finalizadoEm inválido`);
  if ((item.status === 'ativo') !== (finalizado === null))
    erros.push(`${prefixo}.finalizadoEm deve existir só para itens consumidos ou descartados`);

  return erros;
}

export function validarListaItens(itens) {
  if (!Array.isArray(itens)) return ['itens deve ser uma lista'];
  if (itens.length > MAX_ITENS_POR_BACKUP) return [`no máximo ${MAX_ITENS_POR_BACKUP} itens por backup`];

  const erros = itens.flatMap(validarItem);
  const ids = new Set();
  for (const item of itens) {
    if (item && ids.has(item.id)) erros.push(`id repetido: ${item.id}`);
    ids.add(item?.id);
  }
  return erros;
}
