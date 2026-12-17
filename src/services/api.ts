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

/** Mensagens das respostas de erro comuns, na linguagem de quem usa o app. */
export const MENSAGENS_ERRO = {
  acessoNaoReconhecido:
    'O servidor não reconheceu o acesso deste aparelho. Saia da conta e entre de novo com seu apelido e senha.',
  apelidoEmUso: 'Este apelido já está em uso. Escolha outro.',
  credenciaisIncorretas: 'Apelido ou senha incorretos. Confira e tente de novo.',
  senhaAtualIncorreta: 'A senha atual está incorreta.',
  muitasTentativas: 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.',
  dadosRecusados: 'O servidor não aceitou os dados enviados. Confira os campos e tente de novo.',
} as const;

interface OpcoesRequisicao {
  corpo?: unknown;
  token?: string | null;
  /** Mensagem própria da rota para um código de erro (ex.: 401 no login = apelido ou senha incorretos). */
  mensagens?: Partial<Record<number, string>>;
}

/** Mensagem padrão por código, quando a rota não define uma própria. */
const MENSAGEM_POR_STATUS: Partial<Record<number, string>> = {
  401: MENSAGENS_ERRO.acessoNaoReconhecido,
  // O servidor responde 422 com texto técnico ("dados inválidos"); o app já valida os campos antes.
  422: MENSAGENS_ERRO.dadosRecusados,
  429: MENSAGENS_ERRO.muitasTentativas,
};

/*
 * Atenção: o corpo das requisições pode conter a senha (criar conta, entrar,
 * trocar senha). Ele só é serializado para o fetch: nunca é registrado em log
 * nem incluído nas mensagens de erro.
 */
async function requisitar<T>(
  metodo: 'GET' | 'POST' | 'PUT' | 'DELETE',
  caminho: string,
  { corpo, token, mensagens }: OpcoesRequisicao = {},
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
    throw new ErroApi('Sem conexão com o servidor do ValidaJá. Verifique a internet e tente de novo.', 0);
  } finally {
    clearTimeout(temporizador);
  }

  // 204 (sem conteúdo) e respostas que não são JSON viram objeto vazio.
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    const mensagem =
      mensagens?.[resposta.status] ??
      MENSAGEM_POR_STATUS[resposta.status] ??
      dados?.erro ??
      `Erro ${resposta.status} no servidor.`;
    throw new ErroApi(mensagem, resposta.status);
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
  /** false nas contas antigas, criadas só com apelido: sem senha, não dá para entrar em outro aparelho. */
  temSenha: boolean;
}

/** Resposta de criar conta e de entrar: a conta e o token de acesso deste aparelho. */
export type ContaComToken = ContaApi & { token: string };

export interface DadosNovaSenha {
  /** Obrigatória quando a conta já tem senha. */
  senhaAtual?: string;
  novaSenha: string;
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
  /** O token vem só nesta resposta; o app guarda no armazenamento seguro. A senha não é guardada. */
  criarConta: (apelido: string, senha: string) =>
    requisitar<ContaComToken>('POST', '/usuarios', {
      corpo: { apelido, senha },
      mensagens: { 409: MENSAGENS_ERRO.apelidoEmUso },
    }),
  /** Entra numa conta existente (outro aparelho ou depois de sair) e recebe um token novo. */
  entrar: (apelido: string, senha: string) =>
    requisitar<ContaComToken>('POST', '/sessoes', {
      corpo: { apelido, senha },
      mensagens: { 401: MENSAGENS_ERRO.credenciaisIncorretas },
    }),
  /** Invalida no servidor o token deste aparelho. */
  sair: ({ token }: Credencial) => requisitar<void>('DELETE', '/sessoes/atual', { token }),
  definirSenha: ({ id, token }: Credencial, dados: DadosNovaSenha) =>
    requisitar<ContaApi>('PUT', `${caminhoConta(id)}/senha`, {
      corpo: dados,
      token,
      // Sem senha atual no pedido, um 401 só pode ser o token: fica a mensagem padrão.
      mensagens: dados.senhaAtual === undefined ? undefined : { 401: MENSAGENS_ERRO.senhaAtualIncorreta },
    }),
  trocarApelido: ({ id, token }: Credencial, apelido: string) =>
    requisitar<ContaApi>('PUT', `${caminhoConta(id)}/apelido`, {
      corpo: { apelido },
      token,
      mensagens: { 409: MENSAGENS_ERRO.apelidoEmUso },
    }),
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
