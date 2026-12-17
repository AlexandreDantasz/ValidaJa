import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';

import { criarApp } from '../src/app.js';
import { gerarHashSenha, gerarToken, hashToken, verificarSenha } from '../src/autenticacao.js';
import { abrirBanco, migrar, sufixarRepetidos } from '../src/banco.js';
import { normalizarApelido, validarApelido, validarSenha } from '../src/validacao.js';

const SENHA = 'uma senha bem comprida';

/** Sobe um servidor com banco em memória; devolve { db, chamar, fechar, logs }. */
async function subir(opcoes = {}) {
  const db = opcoes.db ?? abrirBanco(':memory:');
  const logs = [];
  const servidor = criarApp(db, {
    registrar: (...args) => logs.push(args.map((a) => (a instanceof Error ? a.stack : String(a))).join(' ')),
    limiteContas: { maximo: 1000, janelaMs: 60_000 },
    limiteLoginIp: { maximo: 1000, janelaMs: 60_000 },
    limiteLoginApelido: { maximo: 1000, janelaMs: 60_000 },
    ...opcoes,
  });
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${servidor.address().port}/api`;
  const respostas = [];

  async function chamar(metodo, caminho, corpo, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const resposta = await fetch(base + caminho, {
      method: metodo,
      headers,
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const texto = await resposta.text();
    respostas.push(texto);
    return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null, headers: resposta.headers };
  }

  return { db, chamar, logs, respostas, fechar: () => servidor.close() };
}

describe('migração 4: apelido único e sessões', () => {
  /** Banco na versão 3 (antes desta etapa), com contas e tokens. */
  function bancoAntigo(contas) {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    migrar(db, 3);
    const inserir = db.prepare('INSERT INTO usuarios (id, apelido, criado_em, token_hash) VALUES (?, ?, ?, ?)');
    for (const conta of contas) inserir.run(conta.id, conta.apelido, conta.criadoEm, conta.tokenHash ?? null);
    return db;
  }

  const ID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

  test('a conta mais antiga fica com o apelido; as outras recebem sufixo sem colidir', () => {
    const longo = 'A'.repeat(30);
    const db = bancoAntigo([
      { id: ID(3), apelido: ' ana ', criadoEm: '2026-01-03T00:00:00.000Z' },
      { id: ID(1), apelido: 'Ana', criadoEm: '2026-01-01T00:00:00.000Z' },
      { id: ID(2), apelido: 'ＡＮＡ', criadoEm: '2026-01-02T00:00:00.000Z' },
      // Já existe uma "ana-2" de verdade: a repetida não pode virar "Ana-2".
      { id: ID(4), apelido: 'ana-2', criadoEm: '2026-01-04T00:00:00.000Z' },
      { id: ID(5), apelido: longo, criadoEm: '2026-01-05T00:00:00.000Z' },
      { id: ID(6), apelido: longo.toLowerCase(), criadoEm: '2026-01-06T00:00:00.000Z' },
      // Empate de criado_em: desempata pelo id.
      { id: ID(8), apelido: 'Rui', criadoEm: '2026-01-07T00:00:00.000Z' },
      { id: ID(7), apelido: 'rui', criadoEm: '2026-01-07T00:00:00.000Z' },
      { id: ID(9), apelido: 'Única', criadoEm: '2026-01-08T00:00:00.000Z' },
    ]);
    migrar(db);

    const linhas = Object.fromEntries(
      db.prepare('SELECT id, apelido, apelido_normalizado AS n FROM usuarios').all().map((l) => [l.id, { ...l }]),
    );
    assert.deepEqual(linhas[ID(1)], { id: ID(1), apelido: 'Ana', n: 'ana' });
    assert.deepEqual(linhas[ID(2)], { id: ID(2), apelido: 'ＡＮＡ-3', n: 'ana-3' });
    assert.deepEqual(linhas[ID(3)], { id: ID(3), apelido: 'ana-4', n: 'ana-4' });
    assert.deepEqual(linhas[ID(4)], { id: ID(4), apelido: 'ana-2', n: 'ana-2' });
    assert.equal(linhas[ID(5)].apelido, longo);
    assert.equal(linhas[ID(6)].apelido, `${'a'.repeat(28)}-2`, 'corta a base para caber em 30');
    assert.equal(linhas[ID(7)].apelido, 'rui');
    assert.equal(linhas[ID(8)].apelido, 'Rui-2');
    assert.equal(linhas[ID(9)].n, 'única');
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 4);
  });

  test('tokens antigos viram sessões e continuam valendo; contas ficam sem senha', async () => {
    const token = gerarToken();
    const db = bancoAntigo([
      { id: ID(1), apelido: 'Antiga', criadoEm: '2026-01-01T00:00:00.000Z', tokenHash: hashToken(token) },
      { id: ID(2), apelido: 'Sem token', criadoEm: '2026-01-02T00:00:00.000Z' },
    ]);
    migrar(db);
    assert.deepEqual(
      db.prepare('SELECT token_hash, usuario_id FROM sessoes').all().map((l) => ({ ...l })),
      [{ token_hash: hashToken(token), usuario_id: ID(1) }],
    );

    const { chamar, fechar } = await subir({ db });
    try {
      const conta = await chamar('GET', `/usuarios/${ID(1)}`, undefined, token);
      assert.equal(conta.status, 200);
      assert.equal(conta.corpo.temSenha, false);
      // Conta antiga, sem senha: não entra por login (mesma resposta de senha errada).
      const login = await chamar('POST', '/sessoes', { apelido: 'Antiga', senha: 'qualquer coisa' });
      assert.deepEqual([login.status, login.corpo.erro], [401, 'apelido ou senha incorretos']);
    } finally {
      fechar();
    }
  });

  test('o banco recusa conta sem apelido_normalizado e apelidos repetidos', () => {
    const db = abrirBanco(':memory:');
    const inserir = db.prepare('INSERT INTO usuarios (id, apelido, apelido_normalizado) VALUES (?, ?, ?)');
    assert.throws(() => db.prepare("INSERT INTO usuarios (id, apelido) VALUES ('a', 'Ana')").run(), /obrigatório/);
    inserir.run('a', 'Ana', 'ana');
    assert.throws(() => inserir.run('b', 'ANA', 'ana'), /UNIQUE/);
    assert.throws(() => db.prepare("UPDATE usuarios SET apelido_normalizado = NULL WHERE id = 'a'").run(), /obrigatório/);
  });

  test('sufixarRepetidos não reutiliza sufixos já distribuídos', () => {
    const resultado = sufixarRepetidos([
      { id: '1', apelido: 'Bia' },
      { id: '2', apelido: 'bia' },
      { id: '3', apelido: 'BIA' },
    ]);
    assert.deepEqual(
      resultado.map((r) => r.apelido),
      ['Bia', 'bia-2', 'BIA-3'],
    );
  });
});

describe('contas com apelido único e senha', () => {
  let api;
  before(async () => {
    api = await subir();
  });
  after(() => api.fechar());

  test('criar exige senha válida e devolve temSenha; o banco guarda só o hash scrypt', async () => {
    const { chamar, db } = api;
    assert.equal((await chamar('POST', '/usuarios', { apelido: 'Carlos' })).status, 422);
    assert.equal((await chamar('POST', '/usuarios', { apelido: 'Carlos', senha: 'curta' })).status, 422);
    const igual = await chamar('POST', '/usuarios', { apelido: 'Carlos Silva', senha: ' carlos silva ' });
    assert.equal(igual.status, 422);
    assert.match(igual.corpo.detalhes[0], /igual ao apelido/);
    assert.equal((await chamar('POST', '/usuarios', { apelido: 'Carlos', senha: 'x'.repeat(129) })).status, 422);

    const criada = await chamar('POST', '/usuarios', { apelido: 'Carlos', senha: SENHA });
    assert.equal(criada.status, 201);
    assert.equal(criada.corpo.temSenha, true);
    assert.match(criada.corpo.token, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(Object.keys(criada.corpo).sort(), [
      'apelido',
      'conquistas',
      'criadoEm',
      'id',
      'nivel',
      'sincronizadoEm',
      'temSenha',
      'token',
      'xp',
    ]);

    const { senha_hash: hash } = db.prepare('SELECT senha_hash FROM usuarios WHERE id = ?').get(criada.corpo.id);
    assert.match(hash, /^scrypt\$32768\$8\$1\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{86}==$/);
  });

  test('senha conta caracteres (code points), não unidades UTF-16', async () => {
    const emoji = '🍎'.repeat(128); // 256 unidades UTF-16, 128 caracteres
    assert.equal((await api.chamar('POST', '/usuarios', { apelido: 'Emoji', senha: emoji })).status, 201);
    assert.equal((await api.chamar('POST', '/usuarios', { apelido: 'Emoji 2', senha: `${emoji}🍎` })).status, 422);
  });

  test('apelido em uso responde 409, inclusive com maiúsculas, espaços e formas compatíveis', async () => {
    const { chamar } = api;
    assert.equal((await chamar('POST', '/usuarios', { apelido: 'Bruno', senha: SENHA })).status, 201);
    for (const apelido of ['bruno', '  BRUNO  ', 'Ｂｒｕｎｏ']) {
      const { status, corpo } = await chamar('POST', '/usuarios', { apelido, senha: SENHA });
      assert.equal(status, 409, apelido);
      assert.equal(corpo.erro, 'apelido já está em uso');
    }
  });

  test('criações simultâneas com o mesmo apelido: só uma passa (o índice decide)', async () => {
    const respostas = await Promise.all(
      ['Duda', 'duda', 'DUDA', ' Duda', 'dUdA'].map((apelido) => api.chamar('POST', '/usuarios', { apelido, senha: SENHA })),
    );
    assert.deepEqual(respostas.map((r) => r.status).sort(), [201, 409, 409, 409, 409]);
  });

  test('login: certo cria nova sessão; errado, inexistente e sem senha respondem igual', async () => {
    const { chamar, db } = api;
    const criada = (await chamar('POST', '/usuarios', { apelido: 'Elisa', senha: SENHA })).corpo;

    const login = await chamar('POST', '/sessoes', { apelido: '  ELISA ', senha: SENHA });
    assert.equal(login.status, 200);
    assert.equal(login.corpo.id, criada.id);
    assert.equal(login.corpo.apelido, 'Elisa');
    assert.equal(login.corpo.temSenha, true);
    assert.notEqual(login.corpo.token, criada.token);

    // Os dois aparelhos funcionam ao mesmo tempo.
    for (const token of [criada.token, login.corpo.token]) {
      assert.equal((await chamar('GET', `/usuarios/${criada.id}`, undefined, token)).status, 200);
    }
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM sessoes WHERE usuario_id = ?').get(criada.id).total, 2);

    db.prepare('INSERT INTO usuarios (id, apelido, apelido_normalizado) VALUES (?, ?, ?)').run(
      '22222222-2222-4222-8222-222222222222',
      'Sem Senha',
      'sem senha',
    );
    const falhas = await Promise.all([
      chamar('POST', '/sessoes', { apelido: 'Elisa', senha: 'senha errada mesmo' }),
      chamar('POST', '/sessoes', { apelido: 'Ninguém Tem', senha: SENHA }),
      chamar('POST', '/sessoes', { apelido: 'Sem Senha', senha: SENHA }),
    ]);
    for (const falha of falhas) {
      assert.equal(falha.status, 401);
      assert.deepEqual(falha.corpo, { erro: 'apelido ou senha incorretos' });
    }
    assert.equal((await chamar('POST', '/sessoes', { apelido: 'Elisa' })).status, 422);
  });

  test('a senha é comparada depois de NFKC (mesma senha em outro teclado)', async () => {
    const { chamar } = api;
    assert.equal((await chamar('POST', '/usuarios', { apelido: 'Fábio', senha: 'ｓｅｎｈａ１２３４' })).status, 201);
    assert.equal((await chamar('POST', '/sessoes', { apelido: 'fábio', senha: 'senha1234' })).status, 200);
  });

  test('logout apaga só a sessão daquele token', async () => {
    const { chamar } = api;
    const criada = (await chamar('POST', '/usuarios', { apelido: 'Gabi', senha: SENHA })).corpo;
    const outra = (await chamar('POST', '/sessoes', { apelido: 'Gabi', senha: SENHA })).corpo.token;

    const saida = await chamar('DELETE', '/sessoes/atual', undefined, criada.token);
    assert.equal(saida.status, 204);
    assert.equal(saida.corpo, null);
    assert.equal((await chamar('GET', `/usuarios/${criada.id}`, undefined, criada.token)).status, 401);
    assert.equal((await chamar('GET', `/usuarios/${criada.id}`, undefined, outra)).status, 200);
    assert.equal((await chamar('DELETE', '/sessoes/atual', undefined, criada.token)).status, 401);
    assert.equal((await chamar('DELETE', '/sessoes/atual')).status, 401);
  });

  test('trocar a senha exige a atual e desconecta os outros aparelhos', async () => {
    const { chamar } = api;
    const criada = (await chamar('POST', '/usuarios', { apelido: 'Heitor', senha: SENHA })).corpo;
    const outra = (await chamar('POST', '/sessoes', { apelido: 'Heitor', senha: SENHA })).corpo.token;
    const caminho = `/usuarios/${criada.id}/senha`;
    const nova = 'outra senha comprida';

    assert.equal((await chamar('PUT', caminho, { novaSenha: nova })).status, 401, 'sem token');
    assert.equal((await chamar('PUT', caminho, { novaSenha: nova }, criada.token)).status, 401, 'sem senha atual');
    const errada = await chamar('PUT', caminho, { senhaAtual: 'não é essa não', novaSenha: nova }, criada.token);
    assert.deepEqual([errada.status, errada.corpo.erro], [401, 'apelido ou senha incorretos']);
    assert.equal((await chamar('PUT', caminho, { senhaAtual: SENHA, novaSenha: 'curta' }, criada.token)).status, 422);
    assert.equal((await chamar('PUT', caminho, { senhaAtual: SENHA, novaSenha: 'HEITOR' }, criada.token)).status, 422);

    const troca = await chamar('PUT', caminho, { senhaAtual: SENHA, novaSenha: nova }, criada.token);
    assert.equal(troca.status, 200);
    assert.equal(troca.corpo.temSenha, true);
    assert.equal(troca.corpo.token, undefined);

    assert.equal((await chamar('GET', `/usuarios/${criada.id}`, undefined, criada.token)).status, 200, 'atual continua');
    assert.equal((await chamar('GET', `/usuarios/${criada.id}`, undefined, outra)).status, 401, 'outra caiu');
    assert.equal((await chamar('POST', '/sessoes', { apelido: 'Heitor', senha: SENHA })).status, 401);
    assert.equal((await chamar('POST', '/sessoes', { apelido: 'Heitor', senha: nova })).status, 200);
  });

  test('conta antiga (só token) define a senha sem senha atual e passa a entrar por login', async () => {
    const { chamar, db } = api;
    const id = '33333333-3333-4333-8333-333333333333';
    const token = gerarToken();
    db.prepare('INSERT INTO usuarios (id, apelido, apelido_normalizado) VALUES (?, ?, ?)').run(id, 'Iara', 'iara');
    db.prepare('INSERT INTO sessoes (token_hash, usuario_id) VALUES (?, ?)').run(hashToken(token), id);

    const antes = await chamar('GET', `/usuarios/${id}`, undefined, token);
    assert.equal(antes.corpo.temSenha, false);
    const perfilAntes = await chamar('GET', `/usuarios/${id}/perfil`, undefined, token);
    assert.equal(perfilAntes.corpo.temSenha, false);

    const definida = await chamar('PUT', `/usuarios/${id}/senha`, { novaSenha: SENHA }, token);
    assert.equal(definida.status, 200);
    assert.equal(definida.corpo.temSenha, true);
    assert.equal((await chamar('GET', `/usuarios/${id}/perfil`, undefined, token)).corpo.temSenha, true);
    assert.equal((await chamar('POST', '/sessoes', { apelido: 'IARA', senha: SENHA })).status, 200);
    // Agora a senha atual passa a ser exigida.
    assert.equal((await chamar('PUT', `/usuarios/${id}/senha`, { novaSenha: 'mais uma senha' }, token)).status, 401);
  });

  test('trocar o apelido: 409 se for de outra conta; o antigo fica livre', async () => {
    const { chamar } = api;
    const joao = (await chamar('POST', '/usuarios', { apelido: 'João', senha: SENHA })).corpo;
    await chamar('POST', '/usuarios', { apelido: 'Kátia', senha: SENHA });
    const caminho = `/usuarios/${joao.id}/apelido`;

    assert.equal((await chamar('PUT', caminho, { apelido: 'Outro' })).status, 401);
    const emUso = await chamar('PUT', caminho, { apelido: ' KÁTIA ' }, joao.token);
    assert.deepEqual([emUso.status, emUso.corpo.erro], [409, 'apelido já está em uso']);
    assert.equal((await chamar('PUT', caminho, { apelido: 'x' }, joao.token)).status, 422);

    // Mudar só maiúsculas do próprio apelido é permitido.
    assert.equal((await chamar('PUT', caminho, { apelido: 'JOÃO' }, joao.token)).corpo.apelido, 'JOÃO');
    const trocado = await chamar('PUT', caminho, { apelido: '  Joãozinho ' }, joao.token);
    assert.equal(trocado.status, 200);
    assert.equal(trocado.corpo.apelido, 'Joãozinho');
    assert.equal(trocado.corpo.temSenha, true);

    assert.equal((await chamar('POST', '/sessoes', { apelido: 'joãozinho', senha: SENHA })).status, 200);
    assert.equal((await chamar('POST', '/sessoes', { apelido: 'joão', senha: SENHA })).status, 401);
    assert.equal((await chamar('POST', '/usuarios', { apelido: 'João', senha: SENHA })).status, 201);
  });

  test('CORS libera DELETE e o ranking não expõe temSenha', async () => {
    const { chamar } = api;
    const conta = (await chamar('POST', '/usuarios', { apelido: 'Lia', senha: SENHA })).corpo;
    const item = {
      id: '1',
      nome: 'Arroz',
      categoria: 'mercearia',
      quantidade: 1,
      dataValidade: '2026-12-01T03:00:00.000Z',
      local: 'despensa',
      status: 'ativo',
      criadoEm: '2026-11-01T12:00:00.000Z',
    };
    await chamar('PUT', `/usuarios/${conta.id}/itens`, { itens: [item] }, conta.token);
    const ranking = await chamar('GET', '/ranking?limite=100');
    assert.match(ranking.headers.get('access-control-allow-methods'), /DELETE/);
    for (const jogador of ranking.corpo.jogadores) {
      assert.deepEqual(Object.keys(jogador).sort(), ['apelido', 'conquistas', 'nivel', 'posicao', 'voce', 'xp']);
    }
  });

  test('a senha e o hash nunca aparecem em respostas nem no log', () => {
    const tudo = [...api.respostas, ...api.logs].join('\n');
    for (const proibido of [SENHA, 'outra senha comprida', 'senha_hash', 'scrypt$', 'senhaHash']) {
      assert.ok(!tudo.includes(proibido), `vazou: ${proibido}`);
    }
    assert.ok(api.logs.some((linha) => linha.startsWith('POST /api/sessoes →')), 'o log registra as rotas');
  });
});

describe('limite de tentativas de login', () => {
  test('por apelido: 429 depois do limite, sem afetar outros apelidos', async () => {
    const api = await subir({ limiteLoginApelido: { maximo: 2, janelaMs: 60_000 } });
    try {
      await api.chamar('POST', '/usuarios', { apelido: 'Alvo', senha: SENHA });
      await api.chamar('POST', '/usuarios', { apelido: 'Outra', senha: SENHA });
      const tentar = (apelido, senha = 'chute errado aqui') => api.chamar('POST', '/sessoes', { apelido, senha });
      assert.equal((await tentar('Alvo')).status, 401);
      assert.equal((await tentar('ALVO')).status, 401);
      // A partir daqui nem a senha certa entra (o limite vem antes da conferência).
      const bloqueada = await tentar(' alvo ', SENHA);
      assert.equal(bloqueada.status, 429);
      assert.match(bloqueada.corpo.erro, /muitas tentativas/);
      assert.equal((await tentar('Outra', SENHA)).status, 200);
    } finally {
      api.fechar();
    }
  });

  test('por endereço: 429 depois do limite, para qualquer apelido', async () => {
    const api = await subir({ limiteLoginIp: { maximo: 3, janelaMs: 60_000 } });
    try {
      for (const apelido of ['a1', 'a2', 'a3']) {
        assert.equal((await api.chamar('POST', '/sessoes', { apelido, senha: SENHA })).status, 401);
      }
      assert.equal((await api.chamar('POST', '/sessoes', { apelido: 'a4', senha: SENHA })).status, 429);
    } finally {
      api.fechar();
    }
  });

  test('conferir a senha atual na troca também é limitado', async () => {
    const api = await subir({ limiteLoginApelido: { maximo: 2, janelaMs: 60_000 } });
    try {
      const conta = (await api.chamar('POST', '/usuarios', { apelido: 'Mário', senha: SENHA })).corpo;
      const trocar = (senhaAtual) =>
        api.chamar('PUT', `/usuarios/${conta.id}/senha`, { senhaAtual, novaSenha: 'nova senha boa' }, conta.token);
      assert.equal((await trocar('errada errada')).status, 401);
      assert.equal((await trocar('errada de novo')).status, 401);
      assert.equal((await trocar(SENHA)).status, 429);
    } finally {
      api.fechar();
    }
  });
});

describe('senha e apelido (unidades)', () => {
  test('hash scrypt: confere a certa, recusa a errada e hashes inválidos', async () => {
    const hash = await gerarHashSenha(SENHA);
    assert.notEqual(hash, await gerarHashSenha(SENHA), 'sal aleatório');
    assert.equal(await verificarSenha(SENHA, hash), true);
    assert.equal(await verificarSenha(`${SENHA}!`, hash), false);
    assert.equal(await verificarSenha(undefined, hash), false);
    assert.equal(await verificarSenha(SENHA, null), false);
    assert.equal(await verificarSenha(SENHA, 'bcrypt$qualquer'), false);
    // Custo fora da faixa aceita (ex.: banco adulterado para N enorme) conta como inválido.
    assert.equal(await verificarSenha(SENHA, hash.replace('$32768$', '$1073741824$')), false);
    assert.equal(await verificarSenha(SENHA, hash.replace('$32768$', '$30000$')), false);
  });

  test('normalização e validação do apelido', () => {
    assert.equal(normalizarApelido('  Ｂｒｕｎｏ '), 'bruno');
    assert.equal(normalizarApelido('ÉRICA'), 'érica');
    assert.deepEqual(validarApelido('🍎🍎'), []);
    // 16 "e" + acento combinado: 32 caracteres no original, 16 depois do NFKC; vale o maior.
    assert.equal(validarApelido('é'.repeat(16)).length, 1);
    // A ligadura "ﬀ" (1 caractere) vira "ff" (2) no NFKC.
    assert.equal(validarApelido('ﬀ'.repeat(16)).length, 1);
    assert.equal(validarApelido('Ana​').length, 1);
  });

  test('validação da senha', () => {
    assert.deepEqual(validarSenha('12345678', 'Ana'), []);
    assert.equal(validarSenha('1234567', 'Ana').length, 1);
    assert.equal(validarSenha(12345678, 'Ana').length, 1);
    assert.equal(validarSenha('Ana Maria', ' ANA MARIA ').length, 1);
    assert.deepEqual(validarSenha('a'.repeat(128), 'Ana'), []);
  });
});
