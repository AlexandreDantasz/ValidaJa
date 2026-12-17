import { useRef, useState } from 'react';

/**
 * Impede envio duplicado de formulários: enquanto uma tarefa está em
 * andamento, `enviando` fica true (o botão é desabilitado) e, mesmo que dois
 * toques cheguem antes da nova renderização, a trava (ref) deixa passar só o
 * primeiro. Evita, por exemplo, criar duas contas com um toque duplo.
 */
export function useEnvioUnico() {
  const [enviando, setEnviando] = useState(false);
  const emAndamento = useRef(false);

  async function enviar(tarefa: () => Promise<void>) {
    if (emAndamento.current) return;
    emAndamento.current = true;
    setEnviando(true);
    try {
      await tarefa();
    } finally {
      emAndamento.current = false;
      setEnviando(false);
    }
  }

  return { enviando, enviar };
}
