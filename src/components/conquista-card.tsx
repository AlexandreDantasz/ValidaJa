import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Conquista } from '@/utils/gamificacao';

type NomeIcone = ComponentProps<typeof MaterialIcons>['name'];

/**
 * Uma conquista: colorida e com selo "Desbloqueada" quando obtida; apagada,
 * com cadeado e progresso ("3/10") enquanto bloqueada. O estado não depende
 * só da cor: há ícone e texto.
 */
export function ConquistaCard({ conquista }: { conquista: Conquista }) {
  const theme = useTheme();
  const cor = conquista.desbloqueada ? theme.attention : theme.textSecondary;
  const estado = conquista.desbloqueada
    ? 'desbloqueada'
    : `bloqueada, progresso ${conquista.progresso} de ${conquista.meta}`;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.backgroundElement,
          borderColor: conquista.desbloqueada ? theme.attention : 'transparent',
        },
      ]}
      accessible
      accessibilityLabel={`Conquista ${conquista.titulo}: ${conquista.descricao} ${estado}.`}>
      <View style={[styles.icone, { borderColor: cor, opacity: conquista.desbloqueada ? 1 : 0.6 }]}>
        <MaterialIcons name={conquista.icone as NomeIcone} size={26} color={cor} />
      </View>
      <View style={styles.texto}>
        <ThemedText type="smallBold">{conquista.titulo}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {conquista.descricao}
        </ThemedText>
      </View>
      <View style={styles.estado}>
        <MaterialIcons name={conquista.desbloqueada ? 'emoji-events' : 'lock'} size={18} color={cor} />
        <ThemedText type="smallBold" style={{ color: cor }}>
          {conquista.desbloqueada ? 'Feita' : `${conquista.progresso}/${conquista.meta}`}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1.5,
    padding: Spacing.three,
  },
  icone: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texto: {
    flex: 1,
    gap: Spacing.half,
  },
  estado: {
    alignItems: 'center',
    gap: Spacing.half,
    minWidth: 44,
  },
});
