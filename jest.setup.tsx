// Configuração comum dos testes do app.

// Reanimated/worklets não rodam no Jest; os componentes testados não dependem de animação.
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'));

// Ícones: renderiza um marcador simples (evita carregar fontes nativas).
jest.mock('@expo/vector-icons/MaterialIcons', () => {
  const { Text } = require('react-native');
  const Icone = ({ name, ...props }: { name: string }) => <Text {...props}>{`icone:${name}`}</Text>;
  return { __esModule: true, default: Icone };
});

// Áreas seguras (notch, barra de gestos) com valores fixos.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
