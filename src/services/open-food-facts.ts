import type { Categoria } from '@/types/item';

/**
 * Cliente da API pública do Open Food Facts (https://world.openfoodfacts.org),
 * uma base colaborativa e gratuita de produtos alimentícios. Só usa GET, não
 * precisa de cadastro nem de chave. Documentação:
 * https://openfoodfacts.github.io/openfoodfacts-server/api/
 */
const URL_BASE = 'https://world.openfoodfacts.org/api/v2/product';
const TEMPO_LIMITE_MS = 10000;

/** Só os campos usados pelo app, para a resposta ficar pequena. */
const CAMPOS = [
  'code',
  'product_name',
  'product_name_pt',
  'generic_name_pt',
  'brands',
  'quantity',
  'categories_tags',
  'image_front_small_url',
].join(',');

export interface ProdutoEncontrado {
  codigo: string;
  nome: string;
  marca: string | null;
  /** Quantidade descrita na embalagem, ex.: "395 g". */
  embalagem: string | null;
  categoria: Categoria;
  imagemUrl: string | null;
}

interface RespostaOff {
  status: 0 | 1;
  product?: {
    product_name?: string;
    product_name_pt?: string;
    generic_name_pt?: string;
    brands?: string;
    quantity?: string;
    categories_tags?: string[];
    image_front_small_url?: string;
  };
}

export class ErroBuscaProduto extends Error {}

/** Código de barras EAN-8, UPC-A (12), EAN-13 ou GTIN-14: só dígitos. */
export function codigoDeBarrasValido(codigo: string): boolean {
  return /^(\d{8}|\d{12,14})$/.test(codigo);
}

/**
 * Traduz as categorias do Open Food Facts para as do ValidaJá. As tags vêm
 * normalmente em inglês ("en:dairies"), mas produtos cadastrados por
 * brasileiros podem vir em português ("pt:bebida"), então as regras cobrem os
 * dois idiomas. A primeira regra que casar vence: as mais específicas
 * (congelados) vêm antes.
 */
const REGRAS_CATEGORIA: [Categoria, RegExp][] = [
  ['congelados', /frozen|ice-cream|surgeles|congelad|sorvete/],
  ['laticinios', /dair|milk|cheese|yogurt|butter|cream|leite|laticin|queijo|iogurte|manteiga|requeijao/],
  ['carnes', /meat|poultry|chicken|beef|pork|sausage|ham|fish|seafood|carne|frango|peixe|linguica|presunto|embutido/],
  ['hortifruti', /fruit|vegetable|fresh-food|salad|fruta|legume|verdura|hortalica|hortifruti/],
  ['mercearia', /cereal|pasta|rice|bean|bread|biscuit|cookie|snack|sauce|condiment|canned|grocer|beverage|drink|coffee|sugar|oil|spread|chocolate|flour|bebida|refrigerante|suco|arroz|feijao|macarrao|massa|biscoito|bolacha|cafe|acucar|farinha|molho|enlatado|pao/],
];

export function categoriaPorTags(tags: string[] = []): Categoria {
  // Remove acentos por segurança (as tags do Open Food Facts normalmente já vêm sem).
  const texto = tags.join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return REGRAS_CATEGORIA.find(([, regra]) => regra.test(texto))?.[0] ?? 'outros';
}

/**
 * Busca um produto pelo código de barras. Devolve `null` se o produto não
 * estiver na base; lança `ErroBuscaProduto` se não houver conexão.
 */
export async function buscarProdutoPorCodigo(codigo: string): Promise<ProdutoEncontrado | null> {
  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);

  let resposta: Response;
  try {
    resposta = await fetch(`${URL_BASE}/${encodeURIComponent(codigo)}.json?fields=${CAMPOS}`, {
      // O Open Food Facts pede que cada app se identifique (o navegador ignora este cabeçalho).
      headers: { 'User-Agent': 'ValidaJa/1.0 (app academico de controle de validade)' },
      signal: controle.signal,
    });
  } catch {
    throw new ErroBuscaProduto('Sem conexão com o Open Food Facts. Verifique a internet.');
  } finally {
    clearTimeout(temporizador);
  }

  // Produto inexistente pode vir como 404 ou como 200 com status 0.
  if (resposta.status === 404) return null;
  if (!resposta.ok) throw new ErroBuscaProduto(`O Open Food Facts respondeu com erro ${resposta.status}.`);

  const dados = (await resposta.json()) as RespostaOff;
  const produto = dados.product;
  if (dados.status !== 1 || !produto) return null;

  const nome = (produto.product_name_pt || produto.product_name || produto.generic_name_pt || '').trim();
  if (!nome) return null;

  return {
    codigo,
    nome,
    marca: produto.brands?.split(',')[0]?.trim() || null,
    embalagem: produto.quantity?.trim() || null,
    categoria: categoriaPorTags(produto.categories_tags),
    imagemUrl: produto.image_front_small_url ?? null,
  };
}
