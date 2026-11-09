/**
 * Regras da gamificação do ValidaJá: pontos (XP), níveis, sequência de dias e
 * conquistas. Tudo é calculado a partir da lista de itens, sem estado próprio:
 * o mesmo histórico sempre gera o mesmo perfil, e "Desfazer" uma ação também
 * desfaz os pontos dela.
 *
 * Este arquivo não tem imports em tempo de execução (só `import type`) para
 * que o back-end (server/) reaproveite exatamente as mesmas regras.
 */
import type { Categoria, Item } from '@/types/item';

/** Pontos de cada ação. Consumir antes de vencer vale mais; descartar tira pontos. */
export const PONTOS = {
  cadastro: 2,
  consumidoNoPrazo: 15,
  consumidoVencido: 5,
  descartado: -5,
} as const;

/** Nome de cada nível, do 1 em diante. Do último em diante o nome se repete. */
export const TITULOS_NIVEL = ['Semente', 'Broto', 'Muda', 'Horta', 'Pomar', 'Floresta'] as const;

export type IdConquista =
  | 'primeiro-item'
  | 'primeiro-consumo'
  | 'dez-consumidos'
  | 'ultima-hora'
  | 'sequencia-3'
  | 'sequencia-7'
  | 'desperdicio-zero'
  | 'cardapio-variado'
  | 'tudo-sob-controle'
  | 'nivel-5';

export interface Conquista {
  id: IdConquista;
  titulo: string;
  descricao: string;
  /** Nome de um ícone do Material Icons. */
  icone: string;
  progresso: number;
  meta: number;
  desbloqueada: boolean;
}

export interface PerfilJogador {
  xp: number;
  nivel: number;
  tituloNivel: string;
  /** XP mínimo do nível atual e do próximo, para a barra de progresso. */
  xpInicioNivel: number;
  xpProximoNivel: number;
  /** De 0 a 1: quanto do caminho até o próximo nível já foi percorrido. */
  progressoNivel: number;
  /** Dias seguidos (até hoje ou ontem) com pelo menos um item consumido. */
  sequenciaAtual: number;
  melhorSequencia: number;
  consumidos: number;
  descartados: number;
  conquistas: Conquista[];
  conquistasDesbloqueadas: number;
}

const DIA_EM_MS = 1000 * 60 * 60 * 24;

/** Dia local no formato AAAA-MM-DD (chave para comparar datas sem horário). */
function chaveDoDia(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function diferencaEmDias(deISO: string, ateISO: string): number {
  const de = new Date(deISO);
  const ate = new Date(ateISO);
  de.setHours(0, 0, 0, 0);
  ate.setHours(0, 0, 0, 0);
  return Math.round((ate.getTime() - de.getTime()) / DIA_EM_MS);
}

/** Dias entre o consumo e a validade: 0 = consumido no dia do vencimento, negativo = depois de vencer. */
function folgaNoConsumo(item: Item): number {
  return diferencaEmDias(item.finalizadoEm ?? item.dataValidade, item.dataValidade);
}

/** Pontos que um item rende no estado atual dele. */
export function pontosDoItem(item: Item): number {
  let pontos = PONTOS.cadastro;
  if (item.status === 'consumido') {
    pontos += folgaNoConsumo(item) >= 0 ? PONTOS.consumidoNoPrazo : PONTOS.consumidoVencido;
  } else if (item.status === 'descartado') {
    pontos += PONTOS.descartado;
  }
  return pontos;
}

/** Pontos ganhos (ou perdidos) ao mudar o status de um item ativo. Usado nos avisos "+15 XP". */
export function pontosDaAcao(item: Item, novoStatus: 'consumido' | 'descartado', agora = new Date()): number {
  const depois: Item = { ...item, status: novoStatus, finalizadoEm: agora.toISOString() };
  return pontosDoItem(depois) - pontosDoItem({ ...item, status: 'ativo', finalizadoEm: undefined });
}

export function formatarPontos(pontos: number): string {
  return `${pontos >= 0 ? '+' : '−'}${Math.abs(pontos)} XP`;
}

/** XP necessário para chegar ao nível `nivel`: 0, 25, 100, 225, 400... (cada nível pede um pouco mais). */
export function xpParaNivel(nivel: number): number {
  return 25 * (nivel - 1) ** 2;
}

export function nivelPorXp(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 25)) + 1;
}

export function tituloDoNivel(nivel: number): string {
  return TITULOS_NIVEL[Math.min(nivel, TITULOS_NIVEL.length) - 1];
}

function calcularSequencias(consumidos: Item[], hoje: Date) {
  const dias = new Set(consumidos.map((item) => chaveDoDia(new Date(item.finalizadoEm!))));

  // Sequência atual: conta para trás a partir de hoje (ou de ontem, se hoje ainda não houve consumo).
  const cursor = new Date(hoje);
  if (!dias.has(chaveDoDia(cursor))) cursor.setDate(cursor.getDate() - 1);
  let atual = 0;
  while (dias.has(chaveDoDia(cursor))) {
    atual += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Melhor sequência: maior trecho de dias consecutivos.
  const ordenados = [...dias].sort();
  let melhor = 0;
  let trecho = 0;
  for (let i = 0; i < ordenados.length; i += 1) {
    const consecutivo = i > 0 && diferencaEmDias(ordenados[i - 1], ordenados[i]) === 1;
    trecho = consecutivo ? trecho + 1 : 1;
    melhor = Math.max(melhor, trecho);
  }

  return { atual, melhor: Math.max(melhor, atual) };
}

function conquista(
  id: IdConquista,
  titulo: string,
  descricao: string,
  icone: string,
  progresso: number,
  meta: number,
): Conquista {
  return { id, titulo, descricao, icone, progresso: Math.min(progresso, meta), meta, desbloqueada: progresso >= meta };
}

export function calcularPerfil(itens: Item[], hoje: Date = new Date()): PerfilJogador {
  const consumidos = itens.filter((item) => item.status === 'consumido');
  const descartados = itens.filter((item) => item.status === 'descartado');
  const ativos = itens.filter((item) => item.status === 'ativo');

  const xp = Math.max(0, itens.reduce((soma, item) => soma + pontosDoItem(item), 0));
  const nivel = nivelPorXp(xp);
  const xpInicioNivel = xpParaNivel(nivel);
  const xpProximoNivel = xpParaNivel(nivel + 1);

  const sequencias = calcularSequencias(consumidos, hoje);

  // Quantos dos últimos itens finalizados foram consumidos, sem nenhum descarte no meio.
  const finalizados = [...consumidos, ...descartados].sort((a, b) =>
    b.finalizadoEm!.localeCompare(a.finalizadoEm!),
  );
  const indiceDescarte = finalizados.findIndex((item) => item.status === 'descartado');
  const consumidosSemDescarte = indiceDescarte === -1 ? finalizados.length : indiceDescarte;

  const categoriasConsumidas = new Set<Categoria>(consumidos.map((item) => item.categoria));
  const salvosNoUltimoDia = consumidos.filter((item) => folgaNoConsumo(item) === 0).length;
  const hojeISO = hoje.toISOString();
  const temVencido = ativos.some((item) => diferencaEmDias(hojeISO, item.dataValidade) < 0);

  const conquistas = [
    conquista('primeiro-item', 'Primeira compra', 'Cadastre seu primeiro item.', 'shopping-basket', itens.length, 1),
    conquista('primeiro-consumo', 'Nada se perde', 'Marque um item como consumido.', 'restaurant', consumidos.length, 1),
    conquista('dez-consumidos', 'Despensa girando', 'Consuma 10 itens.', 'autorenew', consumidos.length, 10),
    conquista('ultima-hora', 'Salvo pelo gongo', 'Consuma um item no dia em que ele vence.', 'alarm-on', salvosNoUltimoDia, 1),
    conquista('sequencia-3', 'Três dias seguidos', 'Consuma algum item em 3 dias seguidos.', 'local-fire-department', sequencias.melhor, 3),
    conquista('sequencia-7', 'Semana perfeita', 'Consuma algum item em 7 dias seguidos.', 'whatshot', sequencias.melhor, 7),
    conquista('desperdicio-zero', 'Desperdício zero', 'Consuma 5 itens seguidos sem descartar nenhum.', 'eco', consumidosSemDescarte, 5),
    conquista('cardapio-variado', 'Cardápio variado', 'Consuma itens de 4 categorias diferentes.', 'restaurant-menu', categoriasConsumidas.size, 4),
    conquista('tudo-sob-controle', 'Tudo sob controle', 'Tenha 5 itens na lista e nenhum vencido.', 'verified', temVencido ? 0 : ativos.length, 5),
    conquista('nivel-5', 'Pomar', 'Chegue ao nível 5.', 'park', nivel, 5),
  ];

  return {
    xp,
    nivel,
    tituloNivel: tituloDoNivel(nivel),
    xpInicioNivel,
    xpProximoNivel,
    progressoNivel: (xp - xpInicioNivel) / (xpProximoNivel - xpInicioNivel),
    sequenciaAtual: sequencias.atual,
    melhorSequencia: sequencias.melhor,
    consumidos: consumidos.length,
    descartados: descartados.length,
    conquistas,
    conquistasDesbloqueadas: conquistas.filter((c) => c.desbloqueada).length,
  };
}
