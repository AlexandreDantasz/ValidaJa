import {
  buscarProdutoPorCodigo,
  categoriaPorTags,
  codigoDeBarrasValido,
  ErroBuscaProduto,
} from '@/services/open-food-facts';

const fetchFalso = jest.fn();
beforeEach(() => {
  globalThis.fetch = fetchFalso as unknown as typeof fetch;
});

const resposta = (status: number, corpo: unknown = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => corpo,
});

describe('Open Food Facts', () => {
  test('valida formatos EAN/UPC/GTIN', () => {
    expect(codigoDeBarrasValido('12345678')).toBe(true);
    expect(codigoDeBarrasValido('7891000100103')).toBe(true);
    expect(codigoDeBarrasValido('12345678901234')).toBe(true);
    expect(codigoDeBarrasValido('123')).toBe(false);
    expect(codigoDeBarrasValido('123456789')).toBe(false);
    expect(codigoDeBarrasValido('78910001001a3')).toBe(false);
  });

  test.each([
    [['en:frozen-foods', 'en:dairies'], 'congelados'],
    [['en:dairies'], 'laticinios'],
    [['pt:Frango'], 'carnes'],
    [['en:fruits'], 'hortifruti'],
    [['pt:Bebida'], 'mercearia'],
    [['en:something-else'], 'outros'],
    [undefined, 'outros'],
  ])('categoria de %j → %s', (tags, categoria) => {
    expect(categoriaPorTags(tags)).toBe(categoria);
  });

  test('busca por HTTPS e converte o produto', async () => {
    fetchFalso.mockResolvedValue(
      resposta(200, {
        status: 1,
        product: {
          product_name: 'Condensed milk',
          product_name_pt: ' Leite Condensado ',
          brands: 'Nestlé, Moça',
          quantity: '395 g',
          categories_tags: ['en:dairies'],
          image_front_small_url: 'https://images.openfoodfacts.org/x.jpg',
        },
      }),
    );
    const produto = await buscarProdutoPorCodigo('7891000100103');
    expect(fetchFalso.mock.calls[0][0]).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/7891000100103\.json\?fields=/);
    expect(produto).toEqual({
      codigo: '7891000100103',
      nome: 'Leite Condensado',
      marca: 'Nestlé',
      embalagem: '395 g',
      categoria: 'laticinios',
      imagemUrl: 'https://images.openfoodfacts.org/x.jpg',
    });
  });

  test('produto inexistente ou sem nome devolve null', async () => {
    fetchFalso.mockResolvedValueOnce(resposta(404));
    expect(await buscarProdutoPorCodigo('00000000')).toBeNull();
    fetchFalso.mockResolvedValueOnce(resposta(200, { status: 0 }));
    expect(await buscarProdutoPorCodigo('00000000')).toBeNull();
    fetchFalso.mockResolvedValueOnce(resposta(200, { status: 1, product: { brands: 'X' } }));
    expect(await buscarProdutoPorCodigo('00000000')).toBeNull();
  });

  test('campos opcionais ausentes viram null', async () => {
    fetchFalso.mockResolvedValueOnce(resposta(200, { status: 1, product: { generic_name_pt: 'Arroz' } }));
    expect(await buscarProdutoPorCodigo('12345678')).toMatchObject({
      nome: 'Arroz',
      marca: null,
      embalagem: null,
      imagemUrl: null,
      categoria: 'outros',
    });
  });

  test('erro do servidor e falta de conexão lançam ErroBuscaProduto', async () => {
    fetchFalso.mockResolvedValueOnce(resposta(503));
    await expect(buscarProdutoPorCodigo('12345678')).rejects.toThrow('erro 503');
    fetchFalso.mockRejectedValueOnce(new TypeError('offline'));
    await expect(buscarProdutoPorCodigo('12345678')).rejects.toBeInstanceOf(ErroBuscaProduto);
  });
});
