import { Alert, Platform } from 'react-native';

import { confirmar } from '@/utils/confirmar';

const opcoes = { titulo: 'Apagar?', mensagem: 'Não dá para desfazer.', rotuloConfirmar: 'Apagar', destrutivo: true };
const plataformaOriginal = Platform.OS;
afterEach(() => {
  Platform.OS = plataformaOriginal;
});

describe('confirmar', () => {
  test('no celular usa o Alert nativo: confirmar, cancelar ou fechar', async () => {
    Platform.OS = 'android';
    const alerta = jest.spyOn(Alert, 'alert');

    alerta.mockImplementationOnce((_t, _m, botoes) => botoes![1].onPress!());
    await expect(confirmar(opcoes)).resolves.toBe(true);
    expect(alerta.mock.calls[0][2]![1]).toMatchObject({ text: 'Apagar', style: 'destructive' });

    alerta.mockImplementationOnce((_t, _m, botoes) => botoes![0].onPress!());
    await expect(confirmar({ ...opcoes, destrutivo: false })).resolves.toBe(false);
    expect(alerta.mock.calls[1][2]![1].style).toBe('default');

    alerta.mockImplementationOnce((_t, _m, _b, extras) => extras!.onDismiss!());
    await expect(confirmar(opcoes)).resolves.toBe(false);
  });

  test('na web usa window.confirm', async () => {
    Platform.OS = 'web';
    const original = window.confirm;
    window.confirm = jest.fn(() => true);
    await expect(confirmar(opcoes)).resolves.toBe(true);
    expect(window.confirm).toHaveBeenCalledWith('Apagar?\n\nNão dá para desfazer.');
    window.confirm = original;
  });
});
