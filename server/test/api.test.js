import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { criarApp } from '../src/app.js';
import { abrirBanco } from '../src/banco.js';

let servidor;
let base;

before(async () => {
  servidor = criarApp(abrirBanco(':memory:'));
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${servidor.address().port}/api`;
});

after(() => servidor.close());

async function chamar(metodo, caminho, corpo) {
  const resposta = await fetch(base + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
  const texto = await resposta.text();
  return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null };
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
  test('GET /saude responde ok', async () => {
    const { status, corpo } = await chamar('GET', '/saude');
    assert.equal(status, 200);
    assert.equal(corpo.status, 'ok');
  });

  test('cria conta, envia e recupera o backup', async () => {
    const criada = await chamar('POST', '/usuarios', { apelido: '  Ana  ' });
    assert.equal(criada.status, 201);
    assert.equal(criada.corpo.apelido, 'Ana');
    const id = criada.corpo.id;

    const itens = [
      itemValido(),
      itemValido({ id: '2', nome: 'Banana', status: 'consumido', finalizadoEm: '2026-11-05T10:00:00.000Z' }),
    ];
    const envio = await chamar('PUT', `/usuarios/${id}/itens`, { itens });
    assert.equal(envio.status, 200);
    assert.equal(envio.corpo.totalItens, 2);
    assert.ok(envio.corpo.usuario.sincronizadoEm);

    const backup = await chamar('GET', `/usuarios/${id}/itens`);
    assert.equal(backup.status, 200);
    assert.deepEqual(
      backup.corpo.itens.sort((a, b) => a.id.localeCompare(b.id)),
      itens,
    );

    // Um novo envio substitui o anterior (não acumula).
    await chamar('PUT', `/usuarios/${id}/itens`, { itens: [itemValido({ id: '9' })] });
    const depois = await chamar('GET', `/usuarios/${id}/itens`);
    assert.deepEqual(depois.corpo.itens.map((i) => i.id), ['9']);
  });

  test('recusa dados inválidos sem apagar o backup anterior', async () => {
    const { corpo: usuario } = await chamar('POST', '/usuarios', { apelido: 'Bia' });
    await chamar('PUT', `/usuarios/${usuario.id}/itens`, { itens: [itemValido()] });

    const invalidos = [
      itemValido({ quantidade: 0 }),
      itemValido({ categoria: 'bebidas' }),
      itemValido({ status: 'consumido' }), // sem finalizadoEm
      itemValido({ nome: '   ' }),
    ];
    for (const item of invalidos) {
      const { status, corpo } = await chamar('PUT', `/usuarios/${usuario.id}/itens`, { itens: [item] });
      assert.equal(status, 422);
      assert.ok(corpo.detalhes.length > 0);
    }

    const ids = (await chamar('PUT', `/usuarios/${usuario.id}/itens`, { itens: [itemValido(), itemValido()] }))
      .corpo.detalhes;
    assert.match(ids[0], /repetido/);

    const backup = await chamar('GET', `/usuarios/${usuario.id}/itens`);
    assert.equal(backup.corpo.itens.length, 1);
  });

  test('erros de rota, conta e JSON', async () => {
    assert.equal((await chamar('POST', '/usuarios', { apelido: 'x' })).status, 422);
    assert.equal((await chamar('POST', '/usuarios', '{quebrado')).status, 400);
    assert.equal((await chamar('GET', '/usuarios/nao-existe')).status, 404);
    assert.equal((await chamar('GET', '/usuarios/00000000-0000-0000-0000-000000000000/itens')).status, 404);
    assert.equal((await chamar('DELETE', '/saude')).status, 405);
    assert.equal((await chamar('GET', '/nada')).status, 404);
  });

  test('texto malicioso é salvo como texto comum (consultas parametrizadas)', async () => {
    const { corpo: usuario } = await chamar('POST', '/usuarios', { apelido: "x'); DROP TABLE usuarios;--" });
    const nome = "'); DROP TABLE itens; --";
    await chamar('PUT', `/usuarios/${usuario.id}/itens`, { itens: [itemValido({ nome })] });
    const backup = await chamar('GET', `/usuarios/${usuario.id}/itens`);
    assert.equal(backup.corpo.itens[0].nome, nome);
  });
});
