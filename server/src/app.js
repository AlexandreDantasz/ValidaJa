import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

// Mesmas regras de pontuação do app: um único arquivo, sem duplicar a lógica.
import { calcularPerfil } from '../../src/utils/gamificacao.ts';
import { extrairToken, gerarHashSenha, gerarToken, hashToken, verificarSenha } from './autenticacao.js';
import { transacao } from './banco.js';
import { criarLimitador } from './limitador.js';
import { normalizarApelido, validarApelido, validarListaItens, validarSenha } from './validacao.js';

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
    // Só um booleano: o hash da senha nunca sai do servidor.
    temSenha: Boolean(row.senha_hash),
  };
}

const LIMITE_RANKING_PADRAO = 20;
const LIMITE_RANKING_MAX = 100;

/** Padrão: no máximo 10 contas novas por minuto por endereço e 100 por minuto no total. */
const LIMITE_CONTAS_PADRAO = { maximo: 10, maximoGlobal: 100, janelaMs: 60_000 };
/** Tentativas de login: 20 a cada 15 min por endereço e 5 a cada 15 min por apelido. */
const LIMITE_LOGIN_IP_PADRAO = { maximo: 20, janelaMs: 15 * 60_000 };
const LIMITE_LOGIN_APELIDO_PADRAO = { maximo: 5, janelaMs: 15 * 60_000 };

const MENSAGEM_LOGIN = 'apelido ou senha incorretos';
const MENSAGEM_APELIDO_EM_USO = 'apelido já está em uso';
const MENSAGEM_MUITAS_TENTATIVAS = 'muitas tentativas em pouco tempo; tente de novo mais tarde';

/** Erro do SQLite por violar o índice único do apelido (SQLITE_CONSTRAINT_UNIQUE = 2067). */
function ehApelidoRepetido(erro) {
  return erro?.errcode === 2067 && /apelido_normalizado/.test(erro.message);
}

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
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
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
 * Opções: `limiteContas` ({ maximo, janelaMs }), `limiteLoginIp` e
 * `limiteLoginApelido` (tentativas de login e de conferir a senha atual),
 * `https` (envia HSTS), `registrar` (função de log; os testes passam uma vazia)
 * e `confiarProxy`: atrás de um proxy reverso (Caddy, Nginx), o IP real vem do
 * último valor de X-Forwarded-For (o que o próprio proxy acrescentou). Só ative
 * com um proxy na frente.
 */
export function criarManipulador(
  db,
  {
    limiteContas = LIMITE_CONTAS_PADRAO,
    limiteLoginIp = LIMITE_LOGIN_IP_PADRAO,
    limiteLoginApelido = LIMITE_LOGIN_APELIDO_PADRAO,
    https = false,
    confiarProxy = false,
    registrar = console.log,
  } = {},
) {
  const permitirNovaConta = criarLimitador(limiteContas);
  const permitirLoginDoIp = criarLimitador(limiteLoginIp);
  // Chave: apelido normalizado (login) ou "conta:<id>" (conferir a senha atual na troca).
  const permitirTentativaNaConta = criarLimitador(limiteLoginApelido);

  const sql = {
    inserirUsuario: db.prepare(`
      INSERT INTO usuarios (id, apelido, apelido_normalizado, senha_hash) VALUES (?, ?, ?, ?) RETURNING *`),
    inserirSessao: db.prepare('INSERT INTO sessoes (token_hash, usuario_id) VALUES (?, ?)'),
    // Login: só cria a sessão se a senha não mudou enquanto o scrypt rodava.
    inserirSessaoSeMesmaSenha: db.prepare(`
      INSERT INTO sessoes (token_hash, usuario_id)
      SELECT ?, id FROM usuarios WHERE id = ? AND senha_hash = ?`),
    sessaoExiste: db.prepare('SELECT 1 AS existe FROM sessoes WHERE token_hash = ? AND usuario_id = ?'),
    apagarSessao: db.prepare('DELETE FROM sessoes WHERE token_hash = ?'),
    apagarOutrasSessoes: db.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND token_hash <> ?'),
    // `sessao` = hash do token usado nesta requisição (para logout e troca de senha).
    buscarPorToken: db.prepare(`
      SELECT u.*, s.token_hash AS sessao
        FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
       WHERE s.token_hash = ?`),
    buscarPorApelido: db.prepare('SELECT * FROM usuarios WHERE apelido_normalizado = ?'),
    // Troca da senha só se ela ainda for a que foi conferida (evita corrida entre dois pedidos).
    trocarSenha: db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ? AND senha_hash IS ? RETURNING *'),
    trocarApelido: db.prepare(
      'UPDATE usuarios SET apelido = ?, apelido_normalizado = ? WHERE id = ? RETURNING *',
    ),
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

  /** Cria uma sessão nova para a conta e devolve o token (só nesta resposta). */
  function novaSessao(usuarioId) {
    const token = gerarToken();
    sql.inserirSessao.run(hashToken(token), usuarioId);
    return token;
  }

  /** Converte a violação do índice único do apelido em 409 (a checagem que vale é a do banco). */
  function comApelidoUnico(fn) {
    try {
      return fn();
    } catch (erro) {
      if (ehApelidoRepetido(erro)) throw new ErroHttp(409, MENSAGEM_APELIDO_EM_USO);
      throw erro;
    }
  }

  const rotas = [
    ['GET', /^\/api\/saude$/, () => [200, { status: 'ok', servico: 'validaja-api' }]],

    // Cria uma conta com apelido (único) e senha. O token de acesso é devolvido UMA vez, aqui;
    // o servidor guarda só o hash dele (e o da senha, com scrypt).
    [
      'POST',
      /^\/api\/usuarios$/,
      async (req) => {
        if (!permitirNovaConta(chaveDoCliente(enderecoDoCliente(req)))) {
          throw new ErroHttp(429, 'muitas contas criadas em pouco tempo; tente de novo em instantes');
        }
        const { apelido, senha } = await lerCorpoJson(req);
        const erros = validarApelido(apelido);
        if (erros.length === 0) erros.push(...validarSenha(senha, apelido));
        if (erros.length) throw new ErroHttp(422, 'dados inválidos', erros);

        const normalizado = normalizarApelido(apelido);
        // Atalho para não gastar um scrypt à toa; a garantia real é o índice único (abaixo).
        if (sql.buscarPorApelido.get(normalizado)) throw new ErroHttp(409, MENSAGEM_APELIDO_EM_USO);
        const senhaHash = await gerarHashSenha(senha);

        const resposta = comApelidoUnico(() =>
          transacao(db, () => {
            const usuario = sql.inserirUsuario.get(randomUUID(), apelido.trim(), normalizado, senhaHash);
            return { ...paraUsuarioApi(usuario), token: novaSessao(usuario.id) };
          }),
        );
        return [201, resposta];
      },
    ],

    // Login (entrar em outro aparelho): apelido + senha → nova sessão com token próprio.
    // Qualquer falha responde igual (401), no mesmo tempo, para não revelar se o apelido existe.
    [
      'POST',
      /^\/api\/sessoes$/,
      async (req) => {
        if (!permitirLoginDoIp(chaveDoCliente(enderecoDoCliente(req)))) {
          throw new ErroHttp(429, MENSAGEM_MUITAS_TENTATIVAS);
        }
        const { apelido, senha } = await lerCorpoJson(req);
        if (typeof apelido !== 'string' || typeof senha !== 'string' || apelido.length > 200 || senha.length > 1024) {
          throw new ErroHttp(422, 'dados inválidos', ['apelido e senha são obrigatórios']);
        }
        const normalizado = normalizarApelido(apelido);
        if (!permitirTentativaNaConta(normalizado)) throw new ErroHttp(429, MENSAGEM_MUITAS_TENTATIVAS);

        const usuario = sql.buscarPorApelido.get(normalizado);
        // Sem conta ou sem senha, verificarSenha roda um scrypt de mentira e devolve false.
        const senhaHash = usuario?.senha_hash ?? null;
        if (!(await verificarSenha(senha, senhaHash))) throw new ErroHttp(401, MENSAGEM_LOGIN);

        const token = gerarToken();
        const criada = sql.inserirSessaoSeMesmaSenha.run(hashToken(token), usuario.id, senhaHash);
        // A senha foi trocada (ou a conta apagada) enquanto o scrypt rodava.
        if (criada.changes !== 1) throw new ErroHttp(401, MENSAGEM_LOGIN);
        return [200, { ...paraUsuarioApi(usuario), token }];
      },
    ],

    // Logout: apaga só a sessão do token enviado (os outros aparelhos continuam conectados).
    [
      'DELETE',
      /^\/api\/sessoes\/atual$/,
      (req) => {
        const usuario = usuarioDoToken(req);
        if (!usuario) throw new ErroHttp(401, 'não autorizado: token de acesso ausente ou inválido');
        sql.apagarSessao.run(usuario.sessao);
        return [204, undefined];
      },
    ],

    ['GET', /^\/api\/usuarios\/([^/]+)$/, (req, [id]) => [200, paraUsuarioApi(exigirDono(req, id))]],

    // Define ou troca a senha. Conta que já tem senha precisa confirmar a atual
    // (um token roubado não basta para tomar a conta). Ao trocar, os outros
    // aparelhos são desconectados; a sessão atual continua.
    [
      'PUT',
      /^\/api\/usuarios\/([^/]+)\/senha$/,
      async (req, [id]) => {
        const usuario = exigirDono(req, id);
        const { senhaAtual, novaSenha } = await lerCorpoJson(req);
        const erros = validarSenha(novaSenha, usuario.apelido);
        if (erros.length) throw new ErroHttp(422, 'dados inválidos', erros.map((e) => e.replace(/^senha/, 'novaSenha')));

        if (usuario.senha_hash) {
          if (!permitirTentativaNaConta(`conta:${id}`)) throw new ErroHttp(429, MENSAGEM_MUITAS_TENTATIVAS);
          if (!(await verificarSenha(senhaAtual, usuario.senha_hash))) throw new ErroHttp(401, MENSAGEM_LOGIN);
        }
        const novoHash = await gerarHashSenha(novaSenha);

        const atualizado = transacao(db, () => {
          // Durante o scrypt, esta sessão pode ter sido derrubada ou a senha trocada por outro pedido.
          if (!sql.sessaoExiste.get(usuario.sessao, id)) return undefined;
          const linha = sql.trocarSenha.get(novoHash, id, usuario.senha_hash ?? null);
          if (linha) sql.apagarOutrasSessoes.run(id, usuario.sessao);
          return linha;
        });
        if (!atualizado) throw new ErroHttp(401, MENSAGEM_LOGIN);
        return [200, paraUsuarioApi(atualizado)];
      },
    ],

    // Troca o apelido (continua único).
    [
      'PUT',
      /^\/api\/usuarios\/([^/]+)\/apelido$/,
      async (req, [id]) => {
        exigirDono(req, id);
        const { apelido } = await lerCorpoJson(req);
        const erros = validarApelido(apelido);
        if (erros.length) throw new ErroHttp(422, 'dados inválidos', erros);
        const atualizado = comApelidoUnico(() =>
          sql.trocarApelido.get(apelido.trim(), normalizarApelido(apelido), id),
        );
        return [200, paraUsuarioApi(atualizado)];
      },
    ],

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
        return [
          200,
          { apelido: usuario.apelido, temSenha: Boolean(usuario.senha_hash), posicao, ...calcularPerfil(itens) },
        ];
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
