import { useSyncExternalStore } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

const assinarNada = () => () => {};

/**
 * Na renderização estática (web), o tema do sistema só é conhecido no cliente:
 * até a hidratação, usa 'light'. `useSyncExternalStore` devolve false no
 * servidor e true no cliente, sem setState dentro de efeito.
 */
export function useColorScheme() {
  const hidratado = useSyncExternalStore(assinarNada, () => true, () => false);
  const colorScheme = useRNColorScheme();
  return hidratado ? colorScheme : 'light';
}
