import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

import { useConta } from '@/context/conta-context';
import { useFeedback } from '@/context/feedback-context';

export const MENSAGEM_LEMBRETE_SENHA = 'Sua conta ainda não tem senha. Defina uma para não perder sua conta.';

/**
 * Lembrete para contas antigas (criadas sem senha): um aviso na base da tela,
 * uma única vez por sessão do app, com atalho para definir a senha. Não é um
 * modal: não interrompe o uso. O aviso que fica em Ajustes é o permanente.
 *
 * Só aparece quando o servidor confirmou que a conta não tem senha
 * (`temSenha === false`), nunca por suposição.
 */
export function LembreteSenha() {
  const { temSenha } = useConta();
  const { mostrarFeedback } = useFeedback();
  const jaMostrado = useRef(false);

  useEffect(() => {
    if (temSenha !== false || jaMostrado.current) return;
    jaMostrado.current = true;
    mostrarFeedback(MENSAGEM_LEMBRETE_SENHA, {
      tipo: 'info',
      acao: { rotulo: 'Definir senha', aoPressionar: () => router.push('/conta/senha') },
    });
  }, [temSenha, mostrarFeedback]);

  return null;
}
