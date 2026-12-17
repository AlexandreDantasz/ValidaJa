import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

// Mesmas regras de pontuação do app: um único arquivo, sem duplicar a lógica.
import { calcularPerfil } from '../../src/utils/gamificacao.ts';
import { extrairToken, gerarToken, hashToken } from './autenticacao.js';
import { transacao } from './banco.js';
import { criarLimitador } from './limitador.js';
import { validarApelido, validarListaItens } from './validacao.js';

const LIMITE_CORPO_BYTES = 2 * 1024 * 1024; // 2 MB
const LIMITE_DESCARTE_BYTES = 8 * LIMITE_CORPO_BYTES;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class ErroHttp extends Error {
  constructor(status, mensagem, detalhes) {
    super(mensagem);
    this.status = status;
    this.detalhes = detalhes;
  }
}

function enviarJson(res, status, corpo) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(corpo === undefined ? undefined : JSON.stringify(corpo));
}

async function lerCorpoJson(req) {
  let tamanho = 0;
  const partes = [];
  for await (const parte of req) {
    tamanho += parte.length;
    // Acima do limite, descarta o resto (sem guardar na memória) para o cliente conseguir ler o 413;
    // muito acima disso, derruba a conexão.
    if (tamanho > LIMITE_DESCARTE_BYTES) {
      req.destroy();
      break;
    }
    if (tamanho <= LIMITE_CORPO_BYTES) partes.push(parte);
  }
  if (tamanho > LIMITE_CORPO_BYTES) throw new ErroHttp(413, 'corpo da requisição muito grande');
  if (partes.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(partes).toString('utf8'));
  } catch {
    throw new ErroHttp(400, 'JSON inválido');
  }
}

function paraItemApi(row) {
  return {
    id: row.id_local,
    nome: row.nome,
    categoria: row.categoria,
    quantidade: row.quantidade,
    dataValidade: row.data_validade,
    local: row.local,
    status: row.status,
    criadoEm: row.criado_em,
    ...(row.finalizado_em ? { finalizadoEm: row.finalizado_em } : {}),
  };
}

function paraUsuarioApi(row) {
  return {
    id: row.id,
    apelido: row.apelido,
    criadoEm: row.criado_em,
    sincronizadoEm: row.sincronizado_em ?? null,
    xp: row.xp,
    nivel: row.nivel,
    conquistas: row.conquistas,
  };
}

const LIMITE_RANKING_PADRAO = 20;
const LIMITE_RANKING_MAX = 100;

/** Padrão: no máximo 10 contas novas por minuto por endereço e 100 por minuto no total. */
const LIMITE_CONTAS_PADRAO = { maximo: 10, maximoGlobal: 100, janelaMs: 60_000 };

/**
 * Chave do limitador por cliente. IPv6 é agrupado por /64 (a faixa que um
 * provedor entrega a um único cliente); sem isso, cada endereço da faixa
 * teria o próprio limite.
 */
export function chaveDoCliente(endereco) {
  if (!endereco) return 'desconhecido';
  const semPrefixo = endereco.replace(/^::ffff:/i, ''); // IPv4 mapeado em IPv6
  if (!semPrefixo.includes(':')) return semPrefixo;
  const [inicio, fim = ''] = semPrefixo.toLowerCase().split('::');
  const grupos = inicio.split(':').filter(Boolean);
  const finais = fim.split(':').filter(Boolean);
  const completos = [...grupos, ...Array(Math.max(0, 8 - grupos.length - finais.length)).fill('0'), ...finais];
  return `${completos.slice(0, 4).join(':')}::/64`;
}

/** Cabeçalhos enviados em toda resposta. */
const CABECALHOS_SEGURANCA = {
  // CORS: a versão web do app (outra origem) chama a API. Não há cookies, então '*' não expõe sessão.
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // Respostas com dados da conta não devem ficar em cache de navegador ou proxy.
  'Cache-Control': 'no-store',
};

/**
 * Manipulador das requisições da API do ValidaJá. As rotas ficam numa tabela
 * (método + expressão regular); cada handler recebe a requisição e os
 * parâmetros capturados da URL, e devolve `[status, corpo]`.
 *
 * Opções: `limiteContas` ({ maximo, janelaMs }), `https` (envia HSTS) e
 * `registrar` (função de log; os testes passam uma vazia) e `confiarProxy`: atrás de um
 * proxy reverso (Caddy, Nginx), o IP real vem do último valor de X-Forwarded-For
 * (o que o próprio proxy acrescentou). Só ative com um proxy na frente.
 */
export function criarManipulador(
  db,
  { limiteContas = LIMITE_CONTAS_PADRAO, https = false, confiarProxy = false, registrar = console.log } = {},
) {
  const permitirNovaConta = criarLimitador(limiteContas);

  const sql = {
    inserirUsuario: db.prepare('INSERT INTO usuarios (id, apelido, token_hash) VALUES (?, ?, ?) RETURNING *'),
    buscarPorToken: db.prepare('SELECT * FROM usuarios WHERE token_hash = ?'),
    marcarSincronizado: db.prepare(`
      UPDATE usuarios
         SET sincronizado_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), xp = ?, nivel = ?, conquistas = ?
       WHERE id = ? RETURNING *`),
    ranking: db.prepare(`
      SELECT id, apelido, xp, nivel, conquistas
        FROM usuarios
       WHERE sincronizado_em IS NOT NULL
       ORDER BY xp DESC, sincronizado_em ASC
       LIMIT ?`),
    // Posição = 1 + quantas contas têm mais XP (empates ficam com a mesma posição).
    posicao: db.prepare(`
      SELECT 1 + COUNT(*) AS posicao FROM usuarios
       WHERE sincronizado_em IS NOT NULL AND xp > (SELECT xp FROM usuarios WHERE id = ?)`),
    listarItens: db.prepare('SELECT * FROM itens WHERE usuario_id = ? ORDER BY data_validade, nome'),
    apagarItens: db.prepare('DELETE FROM itens WHERE usuario_id = ?'),
    inserirItem: db.prepare(`
      INSERT INTO itens (usuario_id, id_local, nome, categoria, quantidade, data_validade,
                         local, status, criado_em, finalizado_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  };

  function enderecoDoCliente(req) {
    const encaminhado = confiarProxy ? req.headers['x-forwarded-for'] : undefined;
    if (typeof encaminhado === 'string' && encaminhado.trim()) return encaminhado.split(',').at(-1).trim();
    return req.socket.remoteAddress;
  }

  /** Conta dona do token enviado em `Authorization: Bearer`, ou undefined. */
  function usuarioDoToken(req) {
    const token = extrairToken(req.headers.authorization);
    return token ? sql.buscarPorToken.get(hashToken(token)) : undefined;
  }

  /**
   * Autorização das rotas de uma conta: o token precisa existir E pertencer à
   * conta do caminho. Conta inexistente, token ausente, inválido ou de outra
   * conta recebem a mesma resposta (401), para não revelar quais contas existem.
   */
  function exigirDono(req, id) {
    const usuario = UUID.test(id) ? usuarioDoToken(req) : undefined;
    if (!usuario || usuario.id !== id) {
      throw new ErroHttp(401, 'não autorizado: token de acesso ausente ou inválido');
    }
    return usuario;
  }

  const rotas = [
    ['GET', /^\/api\/saude$/, () => [200, { status: 'ok', servico: 'validaja-api' }]],

    // Cria uma conta anônima (só um apelido). O token de acesso é devolvido UMA vez, aqui;
    // o servidor guarda só o hash dele.
    [
      'POST',
      /^\/api\/usuarios$/,
      async (req) => {
        if (!permitirNovaConta(chaveDoCliente(enderecoDoCliente(req)))) {
          throw new ErroHttp(429, 'muitas contas criadas em pouco tempo; tente de novo em instantes');
        }
        const { apelido } = await lerCorpoJson(req);
        const erros = validarApelido(apelido);
        if (erros.length) throw new ErroHttp(422, 'dados inválidos', erros);
        const token = gerarToken();
        const usuario = sql.inserirUsuario.get(randomUUID(), apelido.trim(), hashToken(token));
        return [201, { ...paraUsuarioApi(usuario), token }];
      },
    ],

    ['GET', /^\/api\/usuarios\/([^/]+)$/, (req, [id]) => [200, paraUsuarioApi(exigirDono(req, id))]],

    // Backup: devolve os itens salvos da conta.
    [
      'GET',
      /^\/api\/usuarios\/([^/]+)\/itens$/,
      (req, [id]) => {
        exigirDono(req, id);
        return [200, { itens: sql.listarItens.all(id).map(paraItemApi) }];
      },
    ],

    // Backup: substitui todos os itens da conta pela lista enviada (numa transação).
    [
      'PUT',
      /^\/api\/usuarios\/([^/]+)\/itens$/,
      async (req, [id]) => {
        exigirDono(req, id);
        const { itens } = await lerCorpoJson(req);
        const erros = validarListaItens(itens);
        if (erros.length) throw new ErroHttp(422, 'dados inválidos', erros.slice(0, 20));

        // A pontuação é recalculada aqui, a partir dos itens, e não enviada pelo app.
        const perfil = calcularPerfil(itens);

        const usuario = transacao(db, () => {
          sql.apagarItens.run(id);
          for (const item of itens) {
            sql.inserirItem.run(
              id,
              item.id,
              item.nome.trim(),
              item.categoria,
              item.quantidade,
              item.dataValidade,
              item.local,
              item.status,
              item.criadoEm,
              item.finalizadoEm ?? null,
            );
          }
          return sql.marcarSincronizado.get(perfil.xp, perfil.nivel, perfil.conquistasDesbloqueadas, id);
        });
        return [
          200,
          {
            usuario: paraUsuarioApi(usuario),
            totalItens: itens.length,
            posicao: sql.posicao.get(id).posicao,
          },
        ];
      },
    ],

    // Perfil completo (nível, sequência, conquistas) calculado a partir do backup.
    [
      'GET',
      /^\/api\/usuarios\/([^/]+)\/perfil$/,
      (req, [id]) => {
        const usuario = exigirDono(req, id);
        const itens = sql.listarItens.all(id).map(paraItemApi);
        const posicao = usuario.sincronizado_em ? sql.posicao.get(id).posicao : null;
        return [200, { apelido: usuario.apelido, posicao, ...calcularPerfil(itens) }];
      },
    ],

    // Ranking das contas por XP. ?limite=N (1 a 100). Público, mas sem o id das contas;
    // quem envia o próprio token recebe `voce: true` na sua linha.
    [
      'GET',
      /^\/api\/ranking$/,
      (req) => {
        const pedido = Number(new URL(req.url, 'http://localhost').searchParams.get('limite'));
        const limite = Number.isInteger(pedido) && pedido > 0 ? Math.min(pedido, LIMITE_RANKING_MAX) : LIMITE_RANKING_PADRAO;

        const eu = usuarioDoToken(req);
        let posicao = 0;
        let xpAnterior = null;
        const jogadores = sql.ranking.all(limite).map((row, indice) => {
          if (row.xp !== xpAnterior) posicao = indice + 1;
          xpAnterior = row.xp;
          return {
            posicao,
            apelido: row.apelido,
            xp: row.xp,
            nivel: row.nivel,
            conquistas: row.conquistas,
            voce: row.id === eu?.id,
          };
        });
        return [200, { jogadores }];
      },
    ],
  ];

  return async function manipular(req, res) {
    for (const [nome, valor] of Object.entries(CABECALHOS_SEGURANCA)) res.setHeader(nome, valor);
    // Com HTTPS, o navegador passa a recusar HTTP para este host (HSTS).
    if (https) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (req.method === 'OPTIONS') return enviarJson(res, 204);

    let pathname = '(url inválida)';
    try {
      // Dentro do try: uma URL malformada (ex.: "GET http://[/") responde 400 em vez de derrubar o processo.
      try {
        pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
      } catch {
        throw new ErroHttp(400, 'URL inválida');
      }
      const doCaminho = rotas.filter(([, padrao]) => padrao.test(pathname));
      if (doCaminho.length === 0) throw new ErroHttp(404, 'rota não encontrada');
      const rota = doCaminho.find(([metodo]) => metodo === req.method);
      if (!rota) throw new ErroHttp(405, 'método não permitido');

      let parametros;
      try {
        parametros = pathname.match(rota[1]).slice(1).map(decodeURIComponent);
      } catch {
        throw new ErroHttp(400, 'URL inválida');
      }
      const [status, corpo] = await rota[2](req, parametros);
      enviarJson(res, status, corpo);
    } catch (erro) {
      if (erro instanceof ErroHttp) {
        if (erro.status === 413) res.setHeader('Connection', 'close');
        enviarJson(res, erro.status, { erro: erro.message, detalhes: erro.detalhes });
      } else {
        registrar(erro);
        if (!res.headersSent) enviarJson(res, 500, { erro: 'erro interno do servidor' });
      }
    } finally {
      // O log nunca inclui cabeçalhos nem corpo (onde ficam o token e os itens).
      registrar(`${req.method} ${pathname} → ${res.statusCode}`);
    }
  };
}

/** Servidor HTTP com a API (usado nos testes e no desenvolvimento local). */
export function criarApp(db, opcoes) {
  return createServer(criarManipulador(db, opcoes));
}
