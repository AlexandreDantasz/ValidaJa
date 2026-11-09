import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import { ConquistaCard } from '@/components/conquista-card';
import { NivelCard } from '@/components/nivel-card';
import { PrimaryButton } from '@/components/primary-button';
import { ScreenContainer } from '@/components/screen-container';
import { ScreenHeader } from '@/components/screen-header';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useGamificacao } from '@/context/gamificacao-context';
import { formatarPontos, PONTOS } from '@/utils/gamificacao';

const REGRAS: [string, number][] = [
  ['Cadastrar um item', PONTOS.cadastro],
  ['Consumir antes de vencer', PONTOS.consumidoNoPrazo],
  ['Consumir depois de vencer', PONTOS.consumidoVencido],
  ['Descartar um item', PONTOS.descartado],
];

export default function ConquistasScreen() {
  const { perfil, marcarConquistasVistas } = useGamificacao();

  // Ao abrir a aba, as conquistas novas passam a contar como vistas (some o número da aba).
  useFocusEffect(
    useCallback(() => {
      marcarConquistasVistas();
    }, [marcarConquistasVistas]),
  );

  const total = perfil.conquistas.length;

  return (
    <ScreenContainer scroll tipo="aba">
      <ScreenHeader
        titulo="Conquistas"
        subtitulo={`${perfil.conquistasDesbloqueadas} de ${total} conquistas desbloqueadas`}
      />

      <NivelCard perfil={perfil} />

      <PrimaryButton
        label="Ver ranking"
        variante="secundaria"
        icone="leaderboard"
        accessibilityHint="Mostra a classificação das contas por pontos, vinda do servidor"
        onPress={() => router.push('/ranking')}
      />

      <View style={styles.lista}>
        {/* Desbloqueadas primeiro; entre as bloqueadas, as mais perto de sair. */}
        {[...perfil.conquistas]
          .sort(
            (a, b) =>
              Number(b.desbloqueada) - Number(a.desbloqueada) ||
              b.progresso / b.meta - a.progresso / a.meta,
          )
          .map((conquista) => (
            <ConquistaCard key={conquista.id} conquista={conquista} />
          ))}
      </View>

      <ThemedView type="backgroundElement" style={styles.regras}>
        <ThemedText type="smallBold" accessibilityRole="header">
          Como ganhar XP
        </ThemedText>
        {REGRAS.map(([acao, pontos]) => (
          <View key={acao} style={styles.regra} accessible accessibilityLabel={`${acao}: ${formatarPontos(pontos)}`}>
            <ThemedText type="small" themeColor="textSecondary">
              {acao}
            </ThemedText>
            <ThemedText type="smallBold" themeColor={pontos >= 0 ? 'success' : 'danger'}>
              {formatarPontos(pontos)}
            </ThemedText>
          </View>
        ))}
      </ThemedView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  lista: {
    gap: Spacing.two,
  },
  regras: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  regra: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
