import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import { apagarToken, lerToken, salvarToken } from '@/services/credenciais';

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'afterFirstUnlockThisDeviceOnly',
  setItemAsync: jest.fn().mockResolvedValue(undefined),
  getItemAsync: jest.fn().mockResolvedValue('token-salvo'),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

const plataformaOriginal = Platform.OS;
afterEach(() => {
  Platform.OS = plataformaOriginal;
});

describe('credenciais no aparelho (SecureStore)', () => {
  beforeEach(() => {
    Platform.OS = 'android';
  });

  test('salva, lê e apaga pelo SecureStore, sem backup para outro aparelho', async () => {
    await salvarToken('abc');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('validaja.token-conta', 'abc', {
      keychainAccessible: 'afterFirstUnlockThisDeviceOnly',
    });
    expect(await lerToken()).toBe('token-salvo');
    await apagarToken();
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('validaja.token-conta', expect.any(Object));
  });

  test('falha ao ler vira null (o app trata como conta sem credencial)', async () => {
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('keystore indisponível'));
    expect(await lerToken()).toBeNull();
  });
});

describe('credenciais na web (localStorage)', () => {
  beforeEach(() => {
    Platform.OS = 'web';
    const dados = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        setItem: (k: string, v: string) => dados.set(k, v),
        getItem: (k: string) => dados.get(k) ?? null,
        removeItem: (k: string) => dados.delete(k),
      },
    });
  });

  test('usa o localStorage do navegador', async () => {
    expect(await lerToken()).toBeNull();
    await salvarToken('web-token');
    expect(await lerToken()).toBe('web-token');
    await apagarToken();
    expect(await lerToken()).toBeNull();
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
  });
});
