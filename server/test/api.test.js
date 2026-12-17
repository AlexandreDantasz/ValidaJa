import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { after, before, describe, test } from 'node:test';

import { criarApp } from '../src/app.js';
import { abrirBanco } from '../src/banco.js';

let servidor;
let db;
let base;

before(async () => {
  db = abrirBanco(':memory:');
  servidor = criarApp(db, { registrar: () => {}, limiteContas: { maximo: 1000, janelaMs: 60_000 } });
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${servidor.address().port}/api`;
});

after(() => servidor.close());

async function chamar(metodo, caminho, corpo, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const resposta = await fetch(base + caminho, {
    method: metodo,
    headers,
    body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
  const texto = await resposta.text();
  return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null, headers: resposta.headers };
}

const SENHA = 'senha de teste longa';

/** Cria uma conta e devolve { id, token }. */
async function criarConta(apelido) {
  const { status, corpo } = await chamar('POST', '/usuarios', { apelido, senha: SENHA });
  assert.equal(status, 201);
  return { id: corpo.id, token: corpo.token };
}

const itemValido = (sobrescrever = {}) => ({
  id: '1',
  nome: 'Leite integral',
  categoria: 'laticinios',
  quantidade: 2,
  dataValidade: '2026-11-10T03:00:00.000Z',
  local: 'geladeira',
  status: 'ativo',
  criadoEm: '2026-11-01T12:00:00.000Z',
  ...sobrescrever,
});

describe('API do ValidaJá', () => {
  test('GET /saude responde ok com cabeçalhos de segurança', async () => {
    const { status, corpo, headers } = await chamar('GET', '/saude');
    assert.equal(status, 200);
    assert.equal(corpo.status, 'ok');
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.match(headers.get('access-control-allow-headers'), /Authorization/);
  });

  test('OPTIONS (preflight do CORS) responde 204', async () => {
    const resposta = await fetch(`${base}/usuarios`, { method: 'OPTIONS' });
    assert.equal(resposta.status, 204);
  });

  test('cria conta, envia e recupera o backup', async () => {
    const criada = await chamar('POST', '/usuarios', { apelido: '  Ana  ', senha: SENHA });
    assert.equal(criada.status, 201);
    assert.equal(criada.corpo.apelido, 'Ana');
    assert.match(criada.corpo.token, /^[A-Za-z0-9_-]{43}$/);
    const { id, token } = criada.corpo;

    const itens = [
      itemValido(),
      itemValido({ id: '2', nome: 'Banana', status: 'consumido', finalizadoEm: '2026-11-05T10:00:00.000Z' }),
    ];
    const envio = await chamar('PUT', `/usuarios/${id}/itens`, { itens }, token);
    assert.equal(envio.status, 200);
    assert.equal(envio.corpo.totalItens, 2);
    assert.ok(envio.corpo.usuario.sincronizadoEm);
    assert.equal(envio.corpo.usuario.token, undefined, 'o token só é devolvido na criação');

    const backup = await chamar('GET', `/usuarios/${id}/itens`, undefined, token);
    assert.equal(backup.status, 200);
    assert.deepEqual(
      backup.corpo.itens.sort((a, b) => a.id.localeCompare(b.id)),
      itens,
    );

    const conta = await chamar('GET', `/usuarios/${id}`, undefined, token);
    assert.equal(conta.status, 200);
    assert.equal(conta.corpo.apelido, 'Ana');

    // Um novo envio substitui o anterior (não acumula).
    await chamar('PUT', `/usuarios/${id}/itens`, { itens: [itemValido({ id: '9' })] }, token);
    const depois = await chamar('GET', `/usuarios/${id}/itens`, undefined, token);
    assert.deepEqual(depois.corpo.itens.map((i) => i.id), ['9']);
  });

  test('o banco guarda só o hash do token, nunca o token', async () => {
    const { id, token } = await criarConta('Hash');
    const linha = db.prepare('SELECT token_hash FROM sessoes WHERE usuario_id = ?').get(id);
    assert.match(linha.token_hash, /^[0-9a-f]{64}$/);
    assert.notEqual(linha.token_hash, token);
    const busca = db.prepare('SELECT COUNT(*) AS total FROM sessoes WHERE token_hash = ?').get(token);
    assert.equal(busca.total, 0);
  });

  test('rotas da conta exigem o token do dono (401)', async () => {
    const ana = await criarConta('Dona');
    const intrusa = await criarConta('Intrusa');
    await chamar('PUT', `/usuarios/${ana.id}/itens`, { itens: [itemValido()] }, ana.token);

    const rotas = [
      ['GET', `/usuarios/${ana.id}`],
      ['GET', `/usuarios/${ana.id}/itens`],
      ['GET', `/usuarios/${ana.id}/perfil`],
      ['PUT', `/usuarios/${ana.id}/itens`, { itens: [] }],
    ];
    for (const [metodo, caminho, corpo] of rotas) {
      // Sem token, com token de outra conta e com token inventado.
      assert.equal((await chamar(metodo, caminho, corpo)).status, 401, `${metodo} ${caminho} sem token`);
      assert.equal((await chamar(metodo, caminho, corpo, intrusa.token)).status, 401, `${metodo} ${caminho} outra conta`);
      assert.equal((await chamar(metodo, caminho, corpo, 'x'.repeat(43))).status, 401, `${metodo} ${caminho} token falso`);
    }

    // O backup da Ana continua intacto depois das tentativas.
    const backup = await chamar('GET', `/usuarios/${ana.id}/itens`, undefined, ana.token);
    assert.equal(backup.corpo.itens.length, 1);
  });

  test('cabeçalho Authorization malformado é recusado', async () => {
    const { id, token } = await criarConta('Formato');
    for (const cabecalho of [token, `Basic ${token}`, `Bearer ${token} extra`, 'Bearer', `Bearer ${token}=`]) {
      const resposta = await fetch(`${base}/usuarios/${id}`, { headers: { Authorization: cabecalho } });
      assert.equal(resposta.status, 401, cabecalho);
    }
    const certo = await fetch(`${base}/usuarios/${id}`, { headers: { Authorization: `bearer   ${token}` } });
    assert.equal(certo.status, 200);
  });

  test('conta inexistente e conta existente sem token respondem igual (não revela contas)', async () => {
    const { id } = await criarConta('Existe');
    const inexistente = await chamar('GET', '/usuarios/00000000-0000-0000-0000-000000000000/itens');
    const existente = await chamar('GET', `/usuarios/${id}/itens`);
    assert.equal(inexistente.status, 401);
    assert.deepEqual(inexistente.corpo, existente.corpo);
  });

  test('contas antigas, sem token (antes da migração 3), não acessam o backup', async () => {
    const idAntigo = '11111111-1111-4111-8111-111111111111';
    db.prepare('INSERT INTO usuarios (id, apelido, apelido_normalizado) VALUES (?, ?, ?)').run(
      idAntigo,
      'Antiga',
      'antiga',
    );
    assert.equal((await chamar('GET', `/usuarios/${idAntigo}/itens`)).status, 401);
  });

  test('recusa dados inválidos sem apagar o backup anterior', async () => {
    const { id, token } = await criarConta('Bia');
    await chamar('PUT', `/usuarios/${id}/itens`, { itens: [itemValido()] }, token);

    const invalidos = [
      itemValido({ quantidade: 0 }),
      itemValido({ categoria: 'bebidas' }),
      itemValido({ status: 'consumido' }), // sem finalizadoEm
      itemValido({ nome: '   ' }),
    ];
    for (const item of invalidos) {
      const { status, corpo } = await chamar('PUT', `/usuarios/${id}/itens`, { itens: [item] }, token);
      assert.equal(status, 422);
      assert.ok(corpo.detalhes.length > 0);
    }

    const ids = (await chamar('PUT', `/usuarios/${id}/itens`, { itens: [itemValido(), itemValido()] }, token))
      .corpo.detalhes;
    assert.match(ids[0], /repetido/);

    const backup = await chamar('GET', `/usuarios/${id}/itens`, undefined, token);
    assert.equal(backup.corpo.itens.length, 1);
  });

  test('erros de rota, conta e JSON', async () => {
    assert.equal((await chamar('POST', '/usuarios', { apelido: 'x' })).status, 422);
    assert.equal((await chamar('POST', '/usuarios', '{quebrado')).status, 400);
    assert.equal((await chamar('GET', '/usuarios/nao-existe')).status, 401);
    assert.equal((await chamar('DELETE', '/saude')).status, 405);
    assert.equal((await chamar('GET', '/nada')).status, 404);
  });

  test('corpo acima de 2 MB é recusado com 413', async () => {
    const { id, token } = await criarConta('Grande');
    const enorme = JSON.stringify({ itens: [itemValido({ nome: 'x'.repeat(3 * 1024 * 1024) })] });
    const { status } = await chamar('PUT', `/usuarios/${id}/itens`, enorme, token);
    assert.equal(status, 413);
  });

  test('calcula a pontuação no servidor e monta o ranking sem expor ids', async () => {
    const carla = await criarConta('Carla');
    const davi = await criarConta('Davi');
    await criarConta('Sem backup'); // contas que nunca sincronizaram não entram no ranking

    // Carla: 1 item ativo (2 XP). Davi: 1 consumido no prazo (2 + 15 = 17 XP).
    await chamar('PUT', `/usuarios/${carla.id}/itens`, { itens: [itemValido()] }, carla.token);
    const envio = await chamar(
      'PUT',
      `/usuarios/${davi.id}/itens`,
      { itens: [itemValido({ status: 'consumido', finalizadoEm: '2026-11-09T10:00:00.000Z' })] },
      davi.token,
    );
    assert.equal(envio.corpo.usuario.xp, 17);
    assert.equal(envio.corpo.posicao, 1);

    const { corpo } = await chamar('GET', '/ranking?limite=100', undefined, davi.token);
    const apelidos = corpo.jogadores.map((j) => j.apelido);
    assert.ok(apelidos.indexOf('Davi') < apelidos.indexOf('Carla'));
    assert.ok(!apelidos.includes('Sem backup'));
    for (const jogador of corpo.jogadores) {
      assert.equal(jogador.id, undefined, 'o ranking não pode expor o id das contas');
    }
    assert.deepEqual(
      corpo.jogadores.filter((j) => j.voce).map((j) => j.apelido),
      ['Davi'],
    );

    const anonimo = await chamar('GET', '/ranking?limite=0');
    assert.ok(anonimo.corpo.jogadores.every((j) => j.voce === false));

    const perfil = await chamar('GET', `/usuarios/${davi.id}/perfil`, undefined, davi.token);
    assert.equal(perfil.status, 200);
    assert.equal(perfil.corpo.xp, 17);
    assert.equal(perfil.corpo.nivel, 1);
    assert.equal(perfil.corpo.conquistas.find((c) => c.id === 'primeiro-consumo').desbloqueada, true);
  });

  test('texto malicioso é salvo como texto comum (consultas parametrizadas)', async () => {
    const { id, token } = await criarConta("x'); DROP TABLE usuarios;--");
    const nome = "'); DROP TABLE itens; --";
    await chamar('PUT', `/usuarios/${id}/itens`, { itens: [itemValido({ nome })] }, token);
    const backup = await chamar('GET', `/usuarios/${id}/itens`, undefined, token);
    assert.equal(backup.corpo.itens[0].nome, nome);
  });
});

describe('entradas malformadas (regressão do red team)', () => {
  /** Envia uma requisição HTTP crua (sem passar pelo fetch, que normalizaria a URL). */
  function requisicaoCrua(linha) {
    return new Promise((resolve, reject) => {
      const { port } = servidor.address();
      const socket = connect(port, '127.0.0.1', () => socket.end(`${linha}\r\nHost: x\r\nConnection: close\r\n\r\n`));
      let dados = '';
      socket.on('data', (parte) => (dados += parte));
      socket.on('end', () => resolve(dados));
      socket.on('error', reject);
    });
  }

  test('URL absoluta inválida responde 400 e o servidor continua de pé', async () => {
    for (const linha of ['GET http://[/ HTTP/1.1', 'GET http://%zz/ HTTP/1.1', 'GET http://x:99999/api/saude HTTP/1.1']) {
      const resposta = await requisicaoCrua(linha);
      assert.match(resposta, /^HTTP\/1\.1 400/, linha);
    }
    assert.equal((await chamar('GET', '/saude')).status, 200);
  });

  test('percent-encoding malformado no caminho responde 400 (não 500)', async () => {
    const resposta = await fetch(`${base}/usuarios/%E0%A4%A`);
    assert.equal(resposta.status, 400);
  });

  test('quantidade infinita, datas não ISO e datas futuras são recusadas', async () => {
    const { id, token } = await criarConta('Validação');
    const corpoInfinito = JSON.stringify({ itens: [itemValido()] }).replace('"quantidade":2', '"quantidade":1e400');
    assert.equal((await chamar('PUT', `/usuarios/${id}/itens`, corpoInfinito, token)).status, 422);

    const futuro = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    for (const item of [
      itemValido({ dataValidade: '1' }),
      itemValido({ criadoEm: '1' }),
      itemValido({ quantidade: 1_000_001 }),
      itemValido({ status: 'consumido', finalizadoEm: futuro }),
      itemValido({ criadoEm: futuro }),
    ]) {
      assert.equal((await chamar('PUT', `/usuarios/${id}/itens`, { itens: [item] }, token)).status, 422);
    }
    // Validade no futuro é normal (é a data de vencimento).
    const valido = itemValido({ dataValidade: futuro });
    assert.equal((await chamar('PUT', `/usuarios/${id}/itens`, { itens: [valido] }, token)).status, 200);
  });

  test('apelido com caracteres invisíveis é recusado', async () => {
    assert.equal((await chamar('POST', '/usuarios', { apelido: 'Da\u200Bvi' })).status, 422);
    assert.equal((await chamar('POST', '/usuarios', { apelido: '\u202EivaD' })).status, 422);
  });
});

describe('limite de criação de contas', () => {
  test('atrás de proxy confiável, limita pelo IP de X-Forwarded-For', async () => {
    const limitado = criarApp(abrirBanco(':memory:'), {
      registrar: () => {},
      confiarProxy: true,
      limiteContas: { maximo: 1, janelaMs: 60_000 },
    });
    await new Promise((resolve) => limitado.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${limitado.address().port}/api/usuarios`;
    try {
      const criar = (ip) =>
        fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `9.9.9.9, ${ip}` },
          body: JSON.stringify({ apelido: `Rob ${ip}`, senha: SENHA }),
        });
      assert.equal((await criar('1.1.1.1')).status, 201);
      assert.equal((await criar('1.1.1.1')).status, 429);
      assert.equal((await criar('2.2.2.2')).status, 201); // outro cliente não é afetado
    } finally {
      limitado.close();
    }
  });

  test('responde 429 depois do limite por endereço', async () => {
    const limitado = criarApp(abrirBanco(':memory:'), {
      registrar: () => {},
      limiteContas: { maximo: 2, janelaMs: 60_000 },
    });
    await new Promise((resolve) => limitado.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${limitado.address().port}/api/usuarios`;
    try {
      let numero = 0;
      const criar = () =>
        fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ apelido: `Rob ${(numero += 1)}`, senha: SENHA }),
        });
      assert.equal((await criar()).status, 201);
      assert.equal((await criar()).status, 201);
      assert.equal((await criar()).status, 429);
    } finally {
      limitado.close();
    }
  });
});
