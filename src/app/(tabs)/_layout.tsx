import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';

import { useGamificacao } from '@/context/gamificacao-context';
import { useTheme } from '@/hooks/use-theme';

type NomeIcone = ComponentProps<typeof MaterialIcons>['name'];

function iconeDaAba(nome: NomeIcone) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <MaterialIcons name={nome} size={size} color={color} />;
  };
}

/**
 * Navegação principal por abas na base da tela — zona de alcance do polegar
 * (Lei de Fitts) — entre as quatro áreas do app: Início, Estatísticas,
 * Conquistas e Ajustes. A aba Conquistas mostra quantas conquistas novas há. A aba ativa é indicada pela cor do ícone e do rótulo e anunciada
 * como "selecionada" pelo leitor de tela; cada aba tem um rótulo acessível
 * próprio.
 */
export default function TabsLayout() {
  const theme = useTheme();
  const { novasConquistas } = useGamificacao();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: theme.textSecondary,
        tabBarLabelStyle: { fontSize: 12, fontWeight: 600 },
        tabBarStyle: { backgroundColor: theme.background, borderTopColor: theme.border },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Início',
          tabBarAccessibilityLabel: 'Início, lista de itens',
          tabBarIcon: iconeDaAba('kitchen'),
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          title: 'Estatísticas',
          tabBarAccessibilityLabel: 'Estatísticas de desperdício',
          tabBarIcon: iconeDaAba('insights'),
        }}
      />
      <Tabs.Screen
        name="conquistas"
        options={{
          title: 'Conquistas',
          tabBarAccessibilityLabel:
            novasConquistas > 0
              ? `Conquistas, nível e pontos, ${novasConquistas} ${novasConquistas === 1 ? 'nova' : 'novas'}`
              : 'Conquistas, nível e pontos',
          tabBarIcon: iconeDaAba('emoji-events'),
          tabBarBadge: novasConquistas > 0 ? novasConquistas : undefined,
          tabBarBadgeStyle: { backgroundColor: theme.danger, color: theme.background },
        }}
      />
      <Tabs.Screen
        name="configuracoes"
        options={{
          title: 'Ajustes',
          tabBarAccessibilityLabel: 'Ajustes de notificação',
          tabBarIcon: iconeDaAba('settings'),
        }}
      />
    </Tabs>
  );
}
