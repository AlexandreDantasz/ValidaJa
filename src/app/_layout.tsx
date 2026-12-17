import { DarkTheme, DefaultTheme, Stack, ThemeProvider, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { Pressable, StyleSheet, useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { LembreteSenha } from '@/components/lembrete-senha';
import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget, Spacing } from '@/constants/theme';
import { ContaProvider } from '@/context/conta-context';
import { FeedbackProvider } from '@/context/feedback-context';
import { GamificacaoProvider } from '@/context/gamificacao-context';
import { ItemsProvider } from '@/context/items-context';
import { LembretesProvider } from '@/context/lembretes-context';
import { migrarBanco, NOME_BANCO } from '@/database/schema';
import { useTheme } from '@/hooks/use-theme';

SplashScreen.preventAutoHideAsync();

/** Botão "Cancelar" dos formulários abertos como modal — saída explícita, além do gesto/botão voltar. */
function BotaoCancelar() {
  const theme = useTheme();

  return (
    <Pressable
      onPress={() => router.back()}
      accessibilityRole="button"
      accessibilityLabel="Cancelar"
      accessibilityHint="Fecha o formulário sem salvar"
      style={({ pressed }) => [styles.botaoCabecalho, pressed && { opacity: 0.6 }]}>
      <ThemedText type="default" style={{ color: theme.primary }}>
        Cancelar
      </ThemedText>
    </Pressable>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const theme = useTheme();

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      {/* Abre o banco e roda as migrações (e o seed, na primeira abertura) antes de renderizar o app. */}
      <SQLiteProvider databaseName={NOME_BANCO} onInit={migrarBanco}>
        <ItemsProvider>
          <GamificacaoProvider>
            <ContaProvider>
              <LembretesProvider>
                <FeedbackProvider>
                  <AnimatedSplashOverlay />
                  <LembreteSenha />
                  <Stack
                    screenOptions={{
                      headerTintColor: theme.primary,
                      headerTitleStyle: { color: theme.text },
                      headerBackButtonDisplayMode: 'minimal',
                    }}>
                    <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Início' }} />
                    <Stack.Screen
                      name="item/novo"
                      options={{ title: 'Novo item', presentation: 'modal', headerLeft: BotaoCancelar }}
                    />
                    <Stack.Screen name="item/[id]" options={{ title: 'Detalhes do item' }} />
                    <Stack.Screen
                      name="item/editar/[id]"
                      options={{ title: 'Editar item', presentation: 'modal', headerLeft: BotaoCancelar }}
                    />
                    <Stack.Screen name="historico" options={{ title: 'Histórico' }} />
                    <Stack.Screen name="ranking" options={{ title: 'Ranking' }} />
                    <Stack.Screen
                      name="conta/criar"
                      options={{ title: 'Criar conta', presentation: 'modal', headerLeft: BotaoCancelar }}
                    />
                    <Stack.Screen
                      name="conta/entrar"
                      options={{ title: 'Entrar na conta', presentation: 'modal', headerLeft: BotaoCancelar }}
                    />
                    <Stack.Screen
                      name="conta/senha"
                      options={{ title: 'Senha da conta', presentation: 'modal', headerLeft: BotaoCancelar }}
                    />
                    <Stack.Screen
                      name="conta/apelido"
                      options={{ title: 'Trocar apelido', presentation: 'modal', headerLeft: BotaoCancelar }}
                    />
                  </Stack>
                </FeedbackProvider>
              </LembretesProvider>
            </ContaProvider>
          </GamificacaoProvider>
        </ItemsProvider>
      </SQLiteProvider>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  botaoCabecalho: {
    minHeight: MinTouchTarget,
    minWidth: MinTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: Spacing.one,
  },
});
