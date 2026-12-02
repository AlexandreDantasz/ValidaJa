import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Armazenamento do token de acesso da conta. No Android e no iOS usa o
 * `expo-secure-store`, que cifra o valor com o Keystore (Android) ou o
 * Keychain (iOS): o token não fica no banco SQLite nem em texto puro.
 *
 * Na versão web não existe armazenamento seguro equivalente; o token fica no
 * `localStorage` do navegador (limitação documentada em docs/etapa-08.md).
 */
const CHAVE_TOKEN = 'validaja.token-conta';

const OPCOES: SecureStore.SecureStoreOptions = {
  // Disponível depois do primeiro desbloqueio e nunca copiado para outro aparelho via backup.
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

function armazenamentoWeb(): Storage | null {
  return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
}

export async function salvarToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    armazenamentoWeb()?.setItem(CHAVE_TOKEN, token);
    return;
  }
  await SecureStore.setItemAsync(CHAVE_TOKEN, token, OPCOES);
}

/** Devolve o token salvo, ou null se não houver (ou se o armazenamento falhar). */
export async function lerToken(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') return armazenamentoWeb()?.getItem(CHAVE_TOKEN) ?? null;
    return await SecureStore.getItemAsync(CHAVE_TOKEN, OPCOES);
  } catch {
    return null;
  }
}

export async function apagarToken(): Promise<void> {
  if (Platform.OS === 'web') {
    armazenamentoWeb()?.removeItem(CHAVE_TOKEN);
    return;
  }
  await SecureStore.deleteItemAsync(CHAVE_TOKEN, OPCOES);
}
