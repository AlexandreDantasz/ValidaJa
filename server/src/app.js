import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

// Mesmas regras de pontuação do app: um único arquivo, sem duplicar a lógica.
import { calcularPerfil } from '../../src/utils/gamificacao.ts';
import { transacao } from './banco.js';
import { validarApelido, validarListaItens } from './validacao.js';

const LIMITE_CORPO_BYTES = 2 * 1024 * 1024; // 2 MB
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
    if (tamanho > LIMITE_CORPO_BYTES) throw new ErroHttp(413, 'corpo da requisição muito grande');
    partes.push(parte);
  }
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

/**
 * Cria o servidor HTTP da API do ValidaJá. As rotas ficam numa tabela
 * (método + expressão regular); cada handler recebe o banco, a requisição e
 * os parâmetros capturados da URL, e devolve `[status, corpo]`.
 */
export function criarApp(db) {
  const sql = {
    inserirUsuario: db.prepare('INSERT INTO usuarios (id, apelido) VALUES (?, ?) RETURNING *'),
    buscarUsuario: db.prepare('SELECT * FROM usuarios WHERE id = ?'),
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

  function exigirUsuario(id) {
    const usuario = UUID.test(id) ? sql.buscarUsuario.get(id) : undefined;
    if (!usuario) throw new ErroHttp(404, 'conta não encontrada');
    return usuario;
  }

  const rotas = [
    ['GET', /^\/api\/saude$/, () => [200, { status: 'ok', servico: 'validaja-api' }]],

    // Cria uma conta anônima: só um apelido, sem e-mail nem senha. O id (UUID) funciona como chave.
    [
      'POST',
      /^\/api\/usuarios$/,
      async (req) => {
        const { apelido } = await lerCorpoJson(req);
        const erros = validarApelido(apelido);
        if (erros.length) throw new ErroHttp(422, 'dados inválidos', erros);
        return [201, paraUsuarioApi(sql.inserirUsuario.get(randomUUID(), apelido.trim()))];
      },
    ],

    ['GET', /^\/api\/usuarios\/([^/]+)$/, (_req, [id]) => [200, paraUsuarioApi(exigirUsuario(id))]],

    // Backup: devolve os itens salvos da conta.
    [
      'GET',
      /^\/api\/usuarios\/([^/]+)\/itens$/,
      (_req, [id]) => {
        exigirUsuario(id);
        return [200, { itens: sql.listarItens.all(id).map(paraItemApi) }];
      },
    ],

    // Backup: substitui todos os itens da conta pela lista enviada (numa transação).
    [
      'PUT',
      /^\/api\/usuarios\/([^/]+)\/itens$/,
      async (req, [id]) => {
        exigirUsuario(id);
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
      (_req, [id]) => {
        const usuario = exigirUsuario(id);
        const itens = sql.listarItens.all(id).map(paraItemApi);
        const posicao = usuario.sincronizado_em ? sql.posicao.get(id).posicao : null;
        return [200, { apelido: usuario.apelido, posicao, ...calcularPerfil(itens) }];
      },
    ],

    // Ranking das contas por XP. ?limite=N (1 a 100).
    [
      'GET',
      /^\/api\/ranking$/,
      (req) => {
        const pedido = Number(new URL(req.url, 'http://localhost').searchParams.get('limite'));
        const limite = Number.isInteger(pedido) && pedido > 0 ? Math.min(pedido, LIMITE_RANKING_MAX) : LIMITE_RANKING_PADRAO;

        let posicao = 0;
        let xpAnterior = null;
        const jogadores = sql.ranking.all(limite).map((row, indice) => {
          if (row.xp !== xpAnterior) posicao = indice + 1;
          xpAnterior = row.xp;
          return { posicao, id: row.id, apelido: row.apelido, xp: row.xp, nivel: row.nivel, conquistas: row.conquistas };
        });
        return [200, { jogadores }];
      },
    ],
  ];

  return createServer(async (req, res) => {
    // CORS: permite que a versão web do app (outra origem) chame a API.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return enviarJson(res, 204);

    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    try {
      const doCaminho = rotas.filter(([, padrao]) => padrao.test(pathname));
      if (doCaminho.length === 0) throw new ErroHttp(404, 'rota não encontrada');
      const rota = doCaminho.find(([metodo]) => metodo === req.method);
      if (!rota) throw new ErroHttp(405, 'método não permitido');

      const parametros = pathname.match(rota[1]).slice(1).map(decodeURIComponent);
      const [status, corpo] = await rota[2](req, parametros);
      enviarJson(res, status, corpo);
    } catch (erro) {
      if (erro instanceof ErroHttp) {
        enviarJson(res, erro.status, { erro: erro.message, detalhes: erro.detalhes });
      } else {
        console.error(erro);
        enviarJson(res, 500, { erro: 'erro interno do servidor' });
      }
    } finally {
      console.log(`${req.method} ${pathname} → ${res.statusCode}`);
    }
  });
}
