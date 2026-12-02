import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { BuscaCodigoBarras } from '@/components/busca-codigo-barras';
import { ItemForm } from '@/components/item-form';
import { buscarProdutoPorCodigo, ErroBuscaProduto } from '@/services/open-food-facts';
import { criarItem } from '@/test-utils/fabricas';

jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@/services/open-food-facts', () => {
  const real = jest.requireActual('@/services/open-food-facts');
  return { ...real, buscarProdutoPorCodigo: jest.fn() };
});

const produto = {
  codigo: '7891000100103',
  nome: 'Sorvete de creme',
  marca: 'Kibon',
  embalagem: '1,5 L',
  categoria: 'congelados' as const,
  imagemUrl: 'https://images.openfoodfacts.org/x.jpg',
};

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
});

describe('BuscaCodigoBarras', () => {
  async function buscar(codigo: string) {
    await fireEvent.changeText(screen.getByLabelText('Código de barras'), codigo);
    await fireEvent.press(screen.getByRole('button', { name: 'Buscar produto' }));
  }

  test('código inválido mostra erro no campo e não chama a API', async () => {
    await render(<BuscaCodigoBarras aoEncontrar={jest.fn()} />);
    await buscar('123');
    expect(screen.getByText(/Digite os 8 ou 13 números/)).toBeTruthy();
    expect(buscarProdutoPorCodigo).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Código de barras'), '1234');
    expect(screen.queryByText(/Digite os 8 ou 13 números/)).toBeNull();
  });

  test('produto encontrado: mostra prévia e avisa o formulário', async () => {
    const aoEncontrar = jest.fn();
    jest.mocked(buscarProdutoPorCodigo).mockResolvedValue(produto);
    await render(<BuscaCodigoBarras aoEncontrar={aoEncontrar} />);
    await buscar('789 1000-100103');
    expect(buscarProdutoPorCodigo).toHaveBeenCalledWith('7891000100103');
    expect(aoEncontrar).toHaveBeenCalledWith(produto);
    expect(await screen.findByLabelText(/Produto encontrado: Sorvete de creme, marca Kibon/)).toBeTruthy();
  });

  test('não encontrado e sem conexão exibem mensagens', async () => {
    jest.mocked(buscarProdutoPorCodigo).mockResolvedValueOnce(null);
    await render(<BuscaCodigoBarras aoEncontrar={jest.fn()} />);
    await buscar('12345678');
    expect(await screen.findByText(/Produto não encontrado/)).toBeTruthy();

    jest.mocked(buscarProdutoPorCodigo).mockRejectedValueOnce(new ErroBuscaProduto('Sem conexão com o Open Food Facts.'));
    await buscar('12345678');
    expect(await screen.findByText('Sem conexão com o Open Food Facts.')).toBeTruthy();

    jest.mocked(buscarProdutoPorCodigo).mockRejectedValueOnce(new Error('???'));
    await buscar('12345678');
    expect(await screen.findByText('Não foi possível buscar o produto.')).toBeTruthy();
  });
});

describe('ItemForm', () => {
  test('valida nome e quantidade antes de salvar', async () => {
    const aoSalvar = jest.fn();
    await render(<ItemForm textoBotao="Salvar item" aoSalvar={aoSalvar} />);
    await fireEvent.changeText(screen.getByLabelText('Quantidade'), '0');
    await fireEvent.press(screen.getByRole('button', { name: 'Salvar item' }));
    expect(aoSalvar).not.toHaveBeenCalled();
    expect(screen.getByText(/Informe o nome do item/)).toBeTruthy();
    expect(screen.getByText('Informe uma quantidade maior que zero.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Nome do item'), '  Arroz  ');
    await fireEvent.changeText(screen.getByLabelText('Quantidade'), '2,5');
    expect(screen.queryByText(/Informe o nome do item/)).toBeNull();
    await fireEvent.press(screen.getByRole('radio', { name: 'Despensa' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Salvar item' }));
    expect(aoSalvar).toHaveBeenCalledWith(
      expect.objectContaining({ nome: 'Arroz', quantidade: 2.5, categoria: 'mercearia', local: 'despensa' }),
    );
  });

  test('edição começa com os dados do item', async () => {
    const aoSalvar = jest.fn();
    const item = criarItem({ nome: 'Leite', quantidade: 3, categoria: 'laticinios', local: 'geladeira' });
    await render(<ItemForm itemInicial={item} textoBotao="Salvar alterações" aoSalvar={aoSalvar} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Salvar alterações' }));
    expect(aoSalvar).toHaveBeenCalledWith({
      nome: 'Leite',
      quantidade: 3,
      categoria: 'laticinios',
      local: 'geladeira',
      dataValidade: item.dataValidade,
    });
  });

  test('busca por código preenche nome com a marca, categoria e freezer para congelados', async () => {
    jest.mocked(buscarProdutoPorCodigo).mockResolvedValue(produto);
    const aoSalvar = jest.fn();
    await render(<ItemForm textoBotao="Salvar item" aoSalvar={aoSalvar} comBuscaPorCodigo />);
    await fireEvent.press(screen.getByRole('button', { name: 'Salvar item' })); // gera erro de nome
    await fireEvent.changeText(screen.getByLabelText('Código de barras'), '7891000100103');
    await fireEvent.press(screen.getByRole('button', { name: 'Buscar produto' }));
    await waitFor(() => expect(screen.getByDisplayValue('Sorvete de creme Kibon')).toBeTruthy());
    expect(screen.queryByText(/Informe o nome do item/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Salvar item' }));
    expect(aoSalvar).toHaveBeenCalledWith(expect.objectContaining({ categoria: 'congelados', local: 'freezer' }));
  });
});
