import Constants from 'expo-constants';
import { Platform } from 'react-native';

import type { Item } from '@/types/item';
import type { PerfilJogador } from '@/utils/gamificacao';

const PORTA_API = 3333;
const TEMPO_LIMITE_MS = 8000;

/**
 * Endereço do back-end do ValidaJá (pasta server/). Ordem de prioridade:
 * 1. variável EXPO_PUBLIC_API_URL (ex.: um servidor publicado);
 * 2. o mesmo computador que serve o app no Expo Go (o IP do Metro), na porta 3333;
 * 3. no navegador, o mesmo host da página;
 * 4. localhost (emulador iOS) ou 10.0.2.2 (emulador Android).
 */
function descobrirUrlBase(): string {
  const configurada = process.env.EXPO_PUBLIC_API_URL;
  if (configurada) return configurada.replace(/\/+$/, '');

  const hostDoMetro = Constants.expoConfig?.hostUri?.split(':')[0];
  if (hostDoMetro) return `http://${hostDoMetro}:${PORTA_API}/api`;

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}:${PORTA_API}/api`;
  }
  return `http://${Platform.OS === 'android' ? '10.0.2.2' : 'localhost'}:${PORTA_API}/api`;
}

export const URL_API = descobrirUrlBase();

export class ErroApi extends Error {
  constructor(
    mensagem: string,
    /** 0 = sem conexão / tempo esgotado. */
    readonly status: number,
  ) {
    super(mensagem);
  }
}

async function requisitar<T>(metodo: 'GET' | 'POST' | 'PUT', caminho: string, corpo?: unknown): Promise<T> {
  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);

  let resposta: Response;
  try {
    resposta = await fetch(`${URL_API}${caminho}`, {
      method: metodo,
      headers: corpo === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: controle.signal,
    });
  } catch {
    throw new ErroApi('Sem conexão com o servidor do ValidaJá.', 0);
  } finally {
    clearTimeout(temporizador);
  }

  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw new ErroApi(dados?.erro ?? `Erro ${resposta.status} no servidor.`, resposta.status);
  }
  return dados as T;
}

export interface ContaApi {
  id: string;
  apelido: string;
  criadoEm: string;
  sincronizadoEm: string | null;
  xp: number;
  nivel: number;
  conquistas: number;
}

export interface JogadorRanking {
  posicao: number;
  id: string;
  apelido: string;
  xp: number;
  nivel: number;
  conquistas: number;
}

export const api = {
  saude: () => requisitar<{ status: string }>('GET', '/saude'),
  criarConta: (apelido: string) => requisitar<ContaApi>('POST', '/usuarios', { apelido }),
  buscarConta: (id: string) => requisitar<ContaApi>('GET', `/usuarios/${encodeURIComponent(id)}`),
  enviarBackup: (id: string, itens: Item[]) =>
    requisitar<{ usuario: ContaApi; totalItens: number; posicao: number }>(
      'PUT',
      `/usuarios/${encodeURIComponent(id)}/itens`,
      { itens },
    ),
  baixarBackup: (id: string) =>
    requisitar<{ itens: Item[] }>('GET', `/usuarios/${encodeURIComponent(id)}/itens`),
  perfil: (id: string) =>
    requisitar<PerfilJogador & { apelido: string; posicao: number | null }>(
      'GET',
      `/usuarios/${encodeURIComponent(id)}/perfil`,
    ),
  ranking: (limite = 20) => requisitar<{ jogadores: JogadorRanking[] }>('GET', `/ranking?limite=${limite}`),
};
