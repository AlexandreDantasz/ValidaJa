import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, StyleSheet, View } from 'react-native';

import { FormField } from '@/components/form-field';
import { PrimaryButton } from '@/components/primary-button';
import { ThemedText } from '@/components/themed-text';
import { labelCategoria } from '@/constants/categorias';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  buscarProdutoPorCodigo,
  codigoDeBarrasValido,
  ErroBuscaProduto,
  type ProdutoEncontrado,
} from '@/services/open-food-facts';

type Estado =
  | { tipo: 'ocioso' }
  | { tipo: 'buscando' }
  | { tipo: 'encontrado'; produto: ProdutoEncontrado }
  | { tipo: 'nao-encontrado' }
  | { tipo: 'erro'; mensagem: string };

interface BuscaCodigoBarrasProps {
  /** Chamado quando um produto é encontrado, para o formulário preencher os campos. */
  aoEncontrar: (produto: ProdutoEncontrado) => void;
}

/**
 * Campo opcional no topo do cadastro: o usuário digita o código de barras da
 * embalagem e o app busca nome, marca e categoria no Open Food Facts (API
 * externa e gratuita, só GET). Tudo continua editável depois.
 */
export function BuscaCodigoBarras({ aoEncontrar }: BuscaCodigoBarrasProps) {
  const theme = useTheme();
  const [codigo, setCodigo] = useState('');
  const [erroCampo, setErroCampo] = useState<string>();
  const [estado, setEstado] = useState<Estado>({ tipo: 'ocioso' });

  async function buscar() {
    const limpo = codigo.replace(/\D/g, '');
    if (!codigoDeBarrasValido(limpo)) {
      setErroCampo('Digite os 8 ou 13 números do código de barras.');
      return;
    }
    setErroCampo(undefined);
    setEstado({ tipo: 'buscando' });

    try {
      const produto = await buscarProdutoPorCodigo(limpo);
      if (!produto) {
        setEstado({ tipo: 'nao-encontrado' });
        AccessibilityInfo.announceForAccessibility('Produto não encontrado. Preencha os campos manualmente.');
        return;
      }
      setEstado({ tipo: 'encontrado', produto });
      aoEncontrar(produto);
      AccessibilityInfo.announceForAccessibility(
        `Produto encontrado: ${produto.nome}. Nome e categoria preenchidos.`,
      );
    } catch (erro) {
      const mensagem = erro instanceof ErroBuscaProduto ? erro.message : 'Não foi possível buscar o produto.';
      setEstado({ tipo: 'erro', mensagem });
      AccessibilityInfo.announceForAccessibility(mensagem);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.titulo}>
        <MaterialIcons name="qr-code-scanner" size={20} color={theme.primary} />
        <ThemedText type="smallBold">Preencher pelo código de barras (opcional)</ThemedText>
      </View>

      <FormField
        label="Código de barras"
        placeholder="Ex.: 7891000100103"
        keyboardType="number-pad"
        maxLength={14}
        value={codigo}
        onChangeText={(texto) => {
          setCodigo(texto);
          if (erroCampo) setErroCampo(undefined);
        }}
        erro={erroCampo}
        returnKeyType="search"
        onSubmitEditing={buscar}
      />

      <PrimaryButton
        label={estado.tipo === 'buscando' ? 'Buscando…' : 'Buscar produto'}
        variante="secundaria"
        icone="search"
        disabled={estado.tipo === 'buscando'}
        accessibilityHint="Busca o produto no Open Food Facts e preenche nome e categoria"
        onPress={buscar}
      />

      {estado.tipo === 'buscando' ? (
        <ActivityIndicator color={theme.primary} accessibilityLabel="Buscando produto" />
      ) : null}

      {estado.tipo === 'encontrado' ? (
        <View
          style={[styles.resultado, { borderColor: theme.success }]}
          accessible
          accessibilityLabel={
            `Produto encontrado: ${estado.produto.nome}` +
            (estado.produto.marca ? `, marca ${estado.produto.marca}` : '') +
            `. Categoria sugerida: ${labelCategoria(estado.produto.categoria)}.`
          }>
          {estado.produto.imagemUrl ? (
            <Image
              source={estado.produto.imagemUrl}
              style={[styles.imagem, { backgroundColor: theme.background }]}
              contentFit="contain"
              accessibilityIgnoresInvertColors
            />
          ) : null}
          <View style={styles.resultadoTexto}>
            <ThemedText type="smallBold">{estado.produto.nome}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {[estado.produto.marca, estado.produto.embalagem, labelCategoria(estado.produto.categoria)]
                .filter(Boolean)
                .join(' · ')}
            </ThemedText>
            <ThemedText type="small" themeColor="success">
              Nome e categoria preenchidos abaixo
            </ThemedText>
          </View>
        </View>
      ) : null}

      {estado.tipo === 'nao-encontrado' ? (
        <ThemedText type="small" themeColor="warning" accessibilityLiveRegion="polite">
          Produto não encontrado no Open Food Facts. Preencha os campos abaixo manualmente.
        </ThemedText>
      ) : null}

      {estado.tipo === 'erro' ? (
        <ThemedText type="small" themeColor="danger" accessibilityLiveRegion="polite">
          {estado.mensagem}
        </ThemedText>
      ) : null}

      <ThemedText type="small" themeColor="textSecondary">
        Dados de produtos: Open Food Facts (openfoodfacts.org), licença ODbL.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  titulo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  resultado: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 1.5,
    borderRadius: Spacing.three,
    padding: Spacing.two,
  },
  imagem: {
    width: 56,
    height: 56,
    borderRadius: Spacing.two,
  },
  resultadoTexto: {
    flex: 1,
    gap: Spacing.half,
  },
});
