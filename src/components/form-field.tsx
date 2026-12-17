import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useId, useState, type ReactNode, type Ref } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

interface FormFieldProps extends TextInputProps {
  label: string;
  /** Mensagem de erro exibida abaixo do campo (e anunciada ao leitor de tela). */
  erro?: string;
  /** Orientação fixa sob o campo (ex.: tamanho mínimo), visível antes de qualquer erro. */
  ajuda?: string;
  /** Controle dentro do campo, à direita (ex.: botão de mostrar a senha). */
  acessorio?: ReactNode;
  /** Permite levar o foco ao próximo campo pela tecla "próximo" do teclado. */
  ref?: Ref<TextInput>;
}

/**
 * Campo de texto rotulado, reutilizado em todos os formulários do app.
 * O rótulo é associado ao campo para leitores de tela, a borda muda de cor
 * ao receber foco e, em caso de erro, o campo ganha borda vermelha, ícone e
 * mensagem explicativa.
 */
export function FormField({ label, erro, ajuda, acessorio, style, onFocus, onBlur, ...rest }: FormFieldProps) {
  const theme = useTheme();
  const idRotulo = useId();
  const [focado, setFocado] = useState(false);

  const corBorda = erro ? theme.danger : focado ? theme.primary : theme.border;

  return (
    <View style={styles.container}>
      <ThemedText type="smallBold" nativeID={idRotulo}>
        {label}
      </ThemedText>
      <View>
      <TextInput
        accessibilityLabel={label}
        accessibilityLabelledBy={idRotulo}
        accessibilityHint={erro ?? ajuda}
        placeholderTextColor={theme.textSecondary}
        onFocus={(evento) => {
          setFocado(true);
          onFocus?.(evento);
        }}
        onBlur={(evento) => {
          setFocado(false);
          onBlur?.(evento);
        }}
        style={[
          styles.input,
          {
            color: theme.text,
            backgroundColor: theme.backgroundElement,
            borderColor: corBorda,
            borderWidth: erro || focado ? 2 : 1,
          },
          acessorio ? styles.inputComAcessorio : null,
          style,
        ]}
        {...rest}
      />
      {acessorio ? <View style={styles.acessorio}>{acessorio}</View> : null}
      </View>
      {ajuda ? (
        <ThemedText type="small" themeColor="textSecondary">
          {ajuda}
        </ThemedText>
      ) : null}
      {erro ? (
        <View style={styles.erro} accessibilityLiveRegion="polite">
          <MaterialIcons name="error" size={16} color={theme.danger} />
          <ThemedText type="small" style={{ color: theme.danger }}>
            {erro}
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.two,
  },
  input: {
    minHeight: MinTouchTarget + Spacing.one,
    borderRadius: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  inputComAcessorio: {
    paddingRight: MinTouchTarget + Spacing.one,
  },
  acessorio: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: Spacing.half,
    justifyContent: 'center',
  },
  erro: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
});
