import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { PerfilJogador } from '@/utils/gamificacao';

interface NivelCardProps {
  perfil: PerfilJogador;
  /** Versão resumida (uma linha), usada no topo da tela Início. */
  compacto?: boolean;
  onPress?: () => void;
}

function textoSequencia(dias: number) {
  return `${dias} ${dias === 1 ? 'dia seguido' : 'dias seguidos'}`;
}

/** Nível, barra de XP até o próximo nível e sequência de dias do jogador. */
export function NivelCard({ perfil, compacto, onPress }: NivelCardProps) {
  const theme = useTheme();
  const faltam = perfil.xpProximoNivel - perfil.xp;
  const descricao =
    `Nível ${perfil.nivel}, ${perfil.tituloNivel}. ${perfil.xp} pontos de experiência, ` +
    `faltam ${faltam} para o nível ${perfil.nivel + 1}. Sequência: ${textoSequencia(perfil.sequenciaAtual)}.`;

  const barra = (
    <View
      style={[styles.trilho, { backgroundColor: theme.backgroundSelected }]}
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <View
        style={[
          styles.preenchimento,
          { backgroundColor: theme.success, width: `${Math.round(perfil.progressoNivel * 100)}%` },
        ]}
      />
    </View>
  );

  const sequencia = (
    <View style={styles.sequencia}>
      <MaterialIcons
        name="local-fire-department"
        size={18}
        color={perfil.sequenciaAtual > 0 ? theme.warning : theme.textSecondary}
      />
      <ThemedText type="smallBold" themeColor={perfil.sequenciaAtual > 0 ? 'warning' : 'textSecondary'}>
        {perfil.sequenciaAtual}
      </ThemedText>
    </View>
  );

  if (compacto) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={descricao}
        accessibilityHint="Abre a aba Conquistas"
        style={({ pressed }) => [
          styles.compacto,
          { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement },
        ]}>
        <View style={[styles.selo, { backgroundColor: theme.success }]}>
          <ThemedText type="smallBold" style={{ color: theme.background }}>
            {perfil.nivel}
          </ThemedText>
        </View>
        <View style={styles.compactoMeio}>
          <ThemedText type="smallBold">
            {perfil.tituloNivel} · {perfil.xp} XP
          </ThemedText>
          {barra}
        </View>
        {sequencia}
      </Pressable>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]} accessible accessibilityLabel={descricao}>
      <View style={styles.topo}>
        <View style={[styles.seloGrande, { backgroundColor: theme.success }]}>
          <ThemedText type="subtitle" style={{ color: theme.background }}>
            {perfil.nivel}
          </ThemedText>
        </View>
        <View style={styles.compactoMeio}>
          <ThemedText type="small" themeColor="textSecondary">
            Nível {perfil.nivel}
          </ThemedText>
          <ThemedText type="subtitle" style={styles.tituloNivel}>
            {perfil.tituloNivel}
          </ThemedText>
        </View>
        {sequencia}
      </View>
      {barra}
      <View style={styles.rodape}>
        <ThemedText type="small" themeColor="textSecondary">
          {perfil.xp} XP
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          faltam {faltam} XP para o nível {perfil.nivel + 1}
        </ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        Sequência: {textoSequencia(perfil.sequenciaAtual)} consumindo itens (recorde: {perfil.melhorSequencia})
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  topo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  compacto: {
    minHeight: MinTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  compactoMeio: {
    flex: 1,
    gap: Spacing.one,
  },
  selo: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seloGrande: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tituloNivel: {
    fontSize: 24,
    lineHeight: 30,
  },
  trilho: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  preenchimento: {
    height: '100%',
    borderRadius: 4,
  },
  sequencia: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.half,
  },
  rodape: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
});
