import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing, type ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Tom = 'perigo' | 'atencao' | 'info';

const COR_TOM: Record<Tom, ThemeColor> = {
  perigo: 'danger',
  atencao: 'warning',
  info: 'textSecondary',
};

const ICONE_PADRAO: Record<Tom, ComponentProps<typeof MaterialIcons>['name']> = {
  perigo: 'error',
  atencao: 'warning',
  info: 'info',
};

interface AvisoProps {
  tom: Tom;
  titulo?: string;
  mensagem: string;
  icone?: ComponentProps<typeof MaterialIcons>['name'];
  /** Ações do aviso (ex.: "Definir senha"), abaixo do texto. */
  children?: ReactNode;
  /** `alert`: anuncia na hora (erro de envio de formulário); sem isso, o aviso é lido na ordem normal. */
  urgente?: boolean;
}

/**
 * Aviso que fica na tela (diferente do toast, que some): borda inteira,
 * ícone e texto na cor do tom — nunca só a cor. Usado para erros de
 * formulário que não pertencem a um campo e para pendências da conta.
 */
export function Aviso({ tom, titulo, mensagem, icone, children, urgente }: AvisoProps) {
  const theme = useTheme();
  const cor = theme[COR_TOM[tom]];

  return (
    <View style={[styles.container, { borderColor: cor, backgroundColor: theme.background }]}>
      {/* O texto é um único elemento para o leitor de tela; as ações (children) continuam focáveis à parte. */}
      <View
        style={styles.linha}
        accessible
        accessibilityRole={urgente ? 'alert' : 'text'}
        accessibilityLiveRegion={urgente ? 'assertive' : 'polite'}
        accessibilityLabel={titulo ? `${titulo}. ${mensagem}` : mensagem}>
        <MaterialIcons name={icone ?? ICONE_PADRAO[tom]} size={22} color={cor} />
        <View style={styles.textos}>
          {titulo ? (
            <ThemedText type="smallBold" style={{ color: tom === 'info' ? theme.text : cor }}>
              {titulo}
            </ThemedText>
          ) : null}
          <ThemedText type="small" style={tom === 'perigo' && !titulo ? { color: cor } : undefined}>
            {mensagem}
          </ThemedText>
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: Spacing.three,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  linha: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  textos: {
    flex: 1,
    gap: Spacing.half,
  },
});
