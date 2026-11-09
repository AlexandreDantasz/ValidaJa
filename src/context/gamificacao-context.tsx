import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useItems } from '@/context/items-context';
import { lerConfiguracoes, salvarConfiguracao } from '@/database/configuracoes-repository';
import { calcularPerfil, type PerfilJogador } from '@/utils/gamificacao';

interface GamificacaoContextValue {
  perfil: PerfilJogador;
  /** Conquistas desbloqueadas que o usuário ainda não viu (número no ícone da aba). */
  novasConquistas: number;
  marcarConquistasVistas: () => void;
}

const GamificacaoContext = createContext<GamificacaoContextValue | null>(null);

/**
 * O perfil (XP, nível, conquistas) é derivado dos itens a cada mudança. Só a
 * lista de conquistas já vistas é guardada, na tabela `configuracoes`, para
 * destacar as novas.
 */
export function GamificacaoProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { itens } = useItems();
  const perfil = useMemo(() => calcularPerfil(itens), [itens]);
  const [vistas, setVistas] = useState<string[] | null>(null);

  useEffect(() => {
    lerConfiguracoes(db).then((config) => setVistas(config.conquistasVistas));
  }, [db]);

  const desbloqueadas = useMemo(
    () => perfil.conquistas.filter((c) => c.desbloqueada).map((c) => c.id),
    [perfil],
  );

  // Até as vistas carregarem, não marca nada como novo (evita um "piscar" do contador).
  const novasConquistas = vistas === null ? 0 : desbloqueadas.filter((id) => !vistas.includes(id)).length;

  const marcarConquistasVistas = useCallback(() => {
    if (vistas === null || novasConquistas === 0) return;
    const todas = [...new Set([...vistas, ...desbloqueadas])];
    setVistas(todas);
    salvarConfiguracao(db, 'conquistasVistas', todas);
  }, [db, vistas, desbloqueadas, novasConquistas]);

  const value = useMemo(
    () => ({ perfil, novasConquistas, marcarConquistasVistas }),
    [perfil, novasConquistas, marcarConquistasVistas],
  );

  return <GamificacaoContext.Provider value={value}>{children}</GamificacaoContext.Provider>;
}

export function useGamificacao() {
  const context = useContext(GamificacaoContext);
  if (!context) {
    throw new Error('useGamificacao deve ser usado dentro de um GamificacaoProvider');
  }
  return context;
}
