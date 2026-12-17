import { act, renderHook } from '@testing-library/react-native';

import { useEnvioUnico } from '@/hooks/use-envio-unico';

describe('useEnvioUnico', () => {
  test('dois envios seguidos executam a tarefa uma vez só; depois libera de novo', async () => {
    const { result } = await renderHook(() => useEnvioUnico());
    let terminar!: () => void;
    const tarefa = jest.fn(() => new Promise<void>((resolve) => (terminar = resolve)));

    let primeiro!: Promise<void>;
    await act(async () => {
      primeiro = result.current.enviar(tarefa);
      void result.current.enviar(tarefa);
    });
    expect(tarefa).toHaveBeenCalledTimes(1);
    expect(result.current.enviando).toBe(true);

    await act(async () => {
      terminar();
      await primeiro;
    });
    expect(result.current.enviando).toBe(false);

    await act(async () => {
      await result.current.enviar(async () => undefined);
    });
    expect(result.current.enviando).toBe(false);
  });

  test('libera a trava mesmo se a tarefa falhar', async () => {
    const { result } = await renderHook(() => useEnvioUnico());
    await act(async () => {
      await expect(result.current.enviar(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    });
    const tarefa = jest.fn().mockResolvedValue(undefined);
    await act(async () => {
      await result.current.enviar(tarefa);
    });
    expect(tarefa).toHaveBeenCalledTimes(1);
  });
});
