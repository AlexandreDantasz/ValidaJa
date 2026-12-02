import { fireEvent, render, screen } from '@testing-library/react-native';

import { ConquistaCard } from '@/components/conquista-card';
import { DateQuickPicker } from '@/components/date-quick-picker';
import { EmptyState } from '@/components/empty-state';
import { FormField } from '@/components/form-field';
import { ItemCard } from '@/components/item-card';
import { NivelCard } from '@/components/nivel-card';
import { OptionPills } from '@/components/option-pills';
import { PrimaryButton } from '@/components/primary-button';
import { ScreenContainer } from '@/components/screen-container';
import { ScreenHeader } from '@/components/screen-header';
import { ThemedText } from '@/components/themed-text';
import { UrgencyBadge } from '@/components/urgency-badge';
import { criarItem } from '@/test-utils/fabricas';
import { calcularPerfil, type Conquista } from '@/utils/gamificacao';
import { adicionarDias } from '@/utils/validade';

describe('PrimaryButton', () => {
  test('chama onPress e expõe papel e rótulo acessíveis', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton label="Salvar" icone="check" onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Salvar' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test('desabilitado não dispara e informa o estado', async () => {
    const onPress = jest.fn();
    await render(<PrimaryButton label="Excluir" variante="perigo" disabled onPress={onPress} />);
    const botao = screen.getByRole('button', { name: 'Excluir' });
    await fireEvent.press(botao);
    expect(onPress).not.toHaveBeenCalled();
    expect(botao).toBeDisabled();
  });

  test('variante secundária renderiza o rótulo', async () => {
    await render(<PrimaryButton label="Voltar" variante="secundaria" onPress={jest.fn()} />);
    expect(screen.getByText('Voltar')).toBeTruthy();
  });
});

describe('FormField', () => {
  test('mostra rótulo, repassa digitação e exibe o erro', async () => {
    const onChangeText = jest.fn();
    const onFocus = jest.fn();
    const onBlur = jest.fn();
    await render(
      <FormField label="Nome" value="" onChangeText={onChangeText} onFocus={onFocus} onBlur={onBlur} erro="Obrigatório" />,
    );
    const campo = screen.getByLabelText('Nome');
    await fireEvent.changeText(campo, 'Leite');
    await fireEvent(campo, 'focus');
    await fireEvent(campo, 'blur');
    expect(onChangeText).toHaveBeenCalledWith('Leite');
    expect(onFocus).toHaveBeenCalled();
    expect(onBlur).toHaveBeenCalled();
    expect(screen.getByText('Obrigatório')).toBeTruthy();
  });
});

describe('OptionPills', () => {
  test('marca a opção atual e avisa a escolha', async () => {
    const aoSelecionar = jest.fn();
    await render(
      <OptionPills
        label="Local"
        opcoes={[
          { value: 'geladeira', label: 'Geladeira' },
          { value: 'freezer', label: 'Freezer' },
        ]}
        valor="geladeira"
        aoSelecionar={aoSelecionar}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Geladeira' })).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Freezer' }));
    expect(aoSelecionar).toHaveBeenCalledWith('freezer');
  });
});

describe('DateQuickPicker', () => {
  test('atalhos de data selecionam dias a partir de hoje', async () => {
    const aoSelecionar = jest.fn();
    await render(<DateQuickPicker label="Validade" valorISO={adicionarDias(7)} aoSelecionar={aoSelecionar} />);
    await fireEvent.press(screen.getByText('+3 dias'));
    expect(aoSelecionar).toHaveBeenCalledWith(adicionarDias(3));
  });
});

describe('cartões e textos', () => {
  test('ItemCard descreve o item e abre os detalhes', async () => {
    const onPress = jest.fn();
    await render(<ItemCard item={criarItem({ nome: 'Iogurte', dataValidade: adicionarDias(1), quantidade: 2 })} onPress={onPress} />);
    const cartao = screen.getByRole('button', { name: /Iogurte\. Vence amanhã/ });
    await fireEvent.press(cartao);
    expect(onPress).toHaveBeenCalled();
  });

  test('UrgencyBadge usa texto padrão ou personalizado', async () => {
    await render(<UrgencyBadge urgencia="vencido" />);
    expect(screen.getByLabelText(/Situação:/)).toBeTruthy();
    await render(<UrgencyBadge urgencia="ok" texto="Tudo certo" />);
    expect(screen.getByText('Tudo certo')).toBeTruthy();
  });

  test('EmptyState, ScreenHeader, ThemedText e ScreenContainer', async () => {
    await render(
      <ScreenContainer scroll tipo="aba">
        <ScreenHeader titulo="Ajustes" subtitulo="Preferências" />
        <EmptyState titulo="Nada aqui" descricao="Cadastre um item" icone="inbox" />
        <ThemedText type="title">Título</ThemedText>
        <ThemedText type="link" themeColor="primary">Link</ThemedText>
      </ScreenContainer>,
    );
    for (const texto of ['Ajustes', 'Preferências', 'Nada aqui', 'Cadastre um item', 'Título', 'Link']) {
      expect(screen.getByText(texto)).toBeTruthy();
    }
    await render(
      <ScreenContainer>
        <ThemedText type="code">fixo</ThemedText>
      </ScreenContainer>,
    );
    expect(screen.getByText('fixo')).toBeTruthy();
  });

  test('NivelCard completo e compacto (com toque)', async () => {
    const perfil = calcularPerfil([criarItem({ status: 'consumido', finalizadoEm: adicionarDias(0) })]);
    await render(<NivelCard perfil={perfil} />);
    expect(screen.getByText(/Semente/)).toBeTruthy();

    const onPress = jest.fn();
    await render(<NivelCard perfil={perfil} compacto onPress={onPress} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalled();
  });

  test('ConquistaCard informa bloqueada ou desbloqueada', async () => {
    const base: Conquista = {
      id: 'primeiro-item',
      titulo: 'Primeira compra',
      descricao: 'Cadastre seu primeiro item.',
      icone: 'shopping-basket',
      progresso: 0,
      meta: 1,
      desbloqueada: false,
    };
    await render(<ConquistaCard conquista={base} />);
    expect(screen.getByLabelText(/Conquista Primeira compra:.*bloqueada/)).toBeTruthy();
    await render(<ConquistaCard conquista={{ ...base, progresso: 1, desbloqueada: true }} />);
    expect(screen.getByLabelText(/desbloqueada/)).toBeTruthy();
  });
});
