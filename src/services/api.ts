import Constants from 'expo-constants';
import { Platform } from 'react-native';

import type { Item } from '@/types/item';
import type { PerfilJogador } from '@/utils/gamificacao';

const PORTA_API = 3333;
const TEMPO_LIMITE_MS = 8000;

/**
 * Endereço do back-end do ValidaJá (pasta server/). Ordem de prioridade:
 * 1. variável EXPO_PUBLIC_API_URL (arquivo .env, ex.: um servidor publicado em HTTPS);
 * 2. o mesmo computador que serve o app no Expo Go (o IP do Metro), na porta 3333;
 * 3. no navegador, o mesmo host da página;
 * 4. localhost (emulador iOS) ou 10.0.2.2 (emulador Android).
 */
export function descobrirUrlBase(): string {
  const configurada = process.env.EXPO_PUBLIC_API_URL;
  if (configurada) return configurada.replace(/\/+$/, '');

  const hostDoMetro = Constants.expoConfig?.hostUri?.split(':')[0];
  if (hostDoMetro) return `http://${hostDoMetro}:${PORTA_API}/api`;

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}:${PORTA_API}/api`;
  }
  return `http://${Platform.OS === 'android' ? '10.0.2.2' : 'localhost'}:${PORTA_API}/api`;
}

/** localhost, emuladores e faixas de rede privada (RFC 1918): onde o servidor de desenvolvimento roda. */
const HOST_LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/**
 * Comunicação segura: HTTPS é sempre aceito. HTTP só em modo de
 * desenvolvimento E para um endereço da rede local (o servidor rodando no
 * computador do desenvolvedor). Num build de produção, ou para qualquer host
 * público, HTTP é recusado antes de sair qualquer dado do aparelho.
 */
export function urlPermitida(url: string, emDesenvolvimento: boolean): boolean {
  // Barra invertida e "usuário@" são lidos de jeitos diferentes por parsers diferentes: recusa logo.
  if (/[\\@]/.test(url)) return false;
  let endereco: URL;
  try {
    endereco = new URL(url);
  } catch {
    return false;
  }
  if (endereco.protocol === 'https:') return true;
  return endereco.protocol === 'http:' && emDesenvolvimento && HOST_LOCAL.test(endereco.hostname);
}

export const URL_API = descobrirUrlBase();

export class ErroApi extends Error {
  constructor(
    mensagem: string,
    /** 0 = sem conexão, tempo esgotado ou conexão insegura bloqueada. */
    readonly status: number,
  ) {
    super(mensagem);
  }
}

/** Conta identificada (id) e autenticada (token). */
export interface Credencial {
  id: string;
  token: string;
}

interface OpcoesRequisicao {
  corpo?: unknown;
  token?: string | null;
}

async function requisitar<T>(
  metodo: 'GET' | 'POST' | 'PUT',
  caminho: string,
  { corpo, token }: OpcoesRequisicao = {},
): Promise<T> {
  if (!urlPermitida(URL_API, __DEV__)) {
    throw new ErroApi('Conexão insegura bloqueada: o servidor precisa usar HTTPS.', 0);
  }

  const headers: Record<string, string> = {};
  if (corpo !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), TEMPO_LIMITE_MS);

  let resposta: Response;
  try {
    resposta = await fetch(`${URL_API}${caminho}`, {
      method: metodo,
      headers,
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
    if (resposta.status === 401) {
      throw new ErroApi('O servidor não reconheceu esta conta. Desconecte e crie uma nova.', 401);
    }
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
  apelido: string;
  xp: number;
  nivel: number;
  conquistas: number;
  /** true na linha da conta dona do token enviado. */
  voce: boolean;
}

const caminhoConta = (id: string) => `/usuarios/${encodeURIComponent(id)}`;

export const api = {
  saude: () => requisitar<{ status: string }>('GET', '/saude'),
  /** O token vem só nesta resposta; o app guarda no armazenamento seguro. */
  criarConta: (apelido: string) =>
    requisitar<ContaApi & { token: string }>('POST', '/usuarios', { corpo: { apelido } }),
  buscarConta: ({ id, token }: Credencial) => requisitar<ContaApi>('GET', caminhoConta(id), { token }),
  enviarBackup: ({ id, token }: Credencial, itens: Item[]) =>
    requisitar<{ usuario: ContaApi; totalItens: number; posicao: number }>('PUT', `${caminhoConta(id)}/itens`, {
      corpo: { itens },
      token,
    }),
  baixarBackup: ({ id, token }: Credencial) =>
    requisitar<{ itens: Item[] }>('GET', `${caminhoConta(id)}/itens`, { token }),
  perfil: ({ id, token }: Credencial) =>
    requisitar<PerfilJogador & { apelido: string; posicao: number | null }>('GET', `${caminhoConta(id)}/perfil`, {
      token,
    }),
  /** Público; com o token, a linha da própria conta vem marcada com `voce: true`. */
  ranking: (limite = 20, token?: string | null) =>
    requisitar<{ jogadores: JogadorRanking[] }>('GET', `/ranking?limite=${limite}`, { token }),
};
