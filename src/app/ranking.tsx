import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { PrimaryButton } from '@/components/primary-button';
import { ScreenContainer } from '@/components/screen-container';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useConta } from '@/context/conta-context';
import { useTheme } from '@/hooks/use-theme';
import type { JogadorRanking } from '@/services/api';
import { tituloDoNivel } from '@/utils/gamificacao';

type Estado =
  | { tipo: 'carregando' }
  | { tipo: 'erro'; mensagem: string }
  | { tipo: 'pronto'; jogadores: JogadorRanking[] };

const COR_PODIO = ['attention', 'textSecondary', 'warning'] as const;

function LinhaRanking({ jogador, ehVoce }: { jogador: JogadorRanking; ehVoce: boolean }) {
  const theme = useTheme();
  const corPodio = jogador.posicao <= 3 ? theme[COR_PODIO[jogador.posicao - 1]] : null;

  return (
    <View
      style={[
        styles.linha,
        {
          backgroundColor: ehVoce ? theme.backgroundSelected : theme.backgroundElement,
          borderColor: ehVoce ? theme.primary : 'transparent',
        },
      ]}
      accessible
      accessibilityLabel={
        `${jogador.posicao}º lugar: ${jogador.apelido}${ehVoce ? ' (você)' : ''}, ` +
        `nível ${jogador.nivel}, ${jogador.xp} XP, ${jogador.conquistas} conquistas`
      }>
      <View style={styles.posicao}>
        {corPodio ? (
          <MaterialIcons name="emoji-events" size={22} color={corPodio} />
        ) : null}
        <ThemedText type="smallBold">{jogador.posicao}º</ThemedText>
      </View>
      <View style={styles.nome}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {jogador.apelido}
          {ehVoce ? ' (você)' : ''}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Nível {jogador.nivel} · {tituloDoNivel(jogador.nivel)} · {jogador.conquistas} conquistas
        </ThemedText>
      </View>
      <ThemedText type="smallBold" themeColor="success">
        {jogador.xp} XP
      </ThemedText>
    </View>
  );
}

/** Ranking das contas por XP, lido do back-end (GET /api/ranking). */
export default function RankingScreen() {
  const { conta, buscarRanking } = useConta();
  const theme = useTheme();
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });
  const [atualizando, setAtualizando] = useState(false);

  // Só busca e devolve o novo estado; quem chama decide quando gravá-lo.
  const buscar = useCallback(async (): Promise<Estado> => {
    try {
      return { tipo: 'pronto', jogadores: await buscarRanking(50) };
    } catch (erro) {
      return { tipo: 'erro', mensagem: erro instanceof Error ? erro.message : 'Erro desconhecido.' };
    }
  }, [buscarRanking]);

  useEffect(() => {
    let ativo = true;
    buscar().then((novo) => {
      if (ativo) setEstado(novo);
    });
    return () => {
      ativo = false;
    };
  }, [buscar]);

  async function atualizar() {
    setAtualizando(true);
    setEstado(await buscar());
    setAtualizando(false);
  }

  if (estado.tipo === 'carregando') {
    return (
      <ScreenContainer>
        <View style={styles.centro} accessible accessibilityLabel="Carregando o ranking">
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      </ScreenContainer>
    );
  }

  if (estado.tipo === 'erro') {
    return (
      <ScreenContainer>
        <EmptyState
          titulo="Ranking indisponível"
          descricao={`${estado.mensagem} Verifique se o servidor está ligado e se o celular está na mesma rede.`}
          icone="cloud-off"
        />
        <PrimaryButton label="Tentar de novo" icone="refresh" onPress={async () => { setEstado({ tipo: 'carregando' }); setEstado(await buscar()); }} />
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer>
      {!conta ? (
        <View style={[styles.aviso, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="small" themeColor="textSecondary">
            Você ainda não aparece aqui. Crie uma conta em Ajustes para entrar no ranking.
          </ThemedText>
          <PrimaryButton
            label="Criar conta"
            variante="secundaria"
            icone="person-add"
            onPress={() => router.navigate('/configuracoes')}
          />
        </View>
      ) : null}

      {estado.jogadores.length === 0 ? (
        <EmptyState
          titulo="Ninguém no ranking ainda"
          descricao="Assim que alguém sincronizar a conta, a pontuação aparece aqui."
          icone="leaderboard"
        />
      ) : (
        <FlatList
          data={estado.jogadores}
          keyExtractor={(jogador, indice) => `${indice}-${jogador.apelido}`}
          renderItem={({ item }) => <LinhaRanking jogador={item} ehVoce={item.voce} />}
          contentContainerStyle={styles.lista}
          refreshControl={<RefreshControl refreshing={atualizando} onRefresh={atualizar} />}
          accessibilityLabel="Ranking por pontos de experiência"
        />
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  centro: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aviso: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  lista: {
    gap: Spacing.two,
    paddingBottom: Spacing.three,
  },
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1.5,
    padding: Spacing.three,
  },
  posicao: {
    width: 40,
    alignItems: 'center',
  },
  nome: {
    flex: 1,
    gap: Spacing.half,
  },
});
