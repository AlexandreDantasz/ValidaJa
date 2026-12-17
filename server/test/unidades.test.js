import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { chaveDoCliente } from '../src/app.js';
import { extrairToken, gerarToken, hashToken } from '../src/autenticacao.js';
import { abrirBanco, transacao } from '../src/banco.js';
import { criarLimitador } from '../src/limitador.js';
import { validarApelido, validarItem, validarListaItens } from '../src/validacao.js';

describe('autenticação', () => {
  test('gera tokens aleatórios de 256 bits em base64url', () => {
    const a = gerarToken();
    const b = gerarToken();
    assert.match(a, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(a, b);
  });

  test('hash SHA-256 é determinístico e diferente do token', () => {
    const token = gerarToken();
    assert.equal(hashToken(token), hashToken(token));
    assert.match(hashToken(token), /^[0-9a-f]{64}$/);
    assert.notEqual(hashToken(token), hashToken(gerarToken()));
  });

  test('extrai só cabeçalhos Bearer bem formados', () => {
    const token = gerarToken();
    assert.equal(extrairToken(`Bearer ${token}`), token);
    assert.equal(extrairToken(`  bearer ${token}  `), token);
    assert.equal(extrairToken(undefined), null);
    assert.equal(extrairToken(''), null);
    assert.equal(extrairToken(token), null);
    assert.equal(extrairToken(`Basic ${token}`), null);
    assert.equal(extrairToken(`Bearer ${token} sobra`), null);
    assert.equal(extrairToken('Bearer curto'), null);
    assert.equal(extrairToken(`Bearer ${token.slice(0, 42)}*`), null);
  });
});

describe('limitador', () => {
  test('permite até o máximo por janela e reabre na janela seguinte', () => {
    let agora = 0;
    const permitir = criarLimitador({ maximo: 2, janelaMs: 1000, agora: () => agora });
    assert.equal(permitir('ip'), true);
    assert.equal(permitir('ip'), true);
    assert.equal(permitir('ip'), false);
    assert.equal(permitir('outro-ip'), true);
    agora = 1000;
    assert.equal(permitir('ip'), true);
  });

  test('mapa tem tamanho máximo: descarta as chaves mais antigas', () => {
    const permitir = criarLimitador({ maximo: 1, janelaMs: 60_000, maximoChaves: 3, agora: () => 0 });
    for (const ip of ['a', 'b', 'c', 'd']) assert.equal(permitir(ip), true);
    assert.equal(permitir('d'), false); // 'd' ainda está no mapa
    assert.equal(permitir('a'), true); // 'a' foi descartada para caber 'd'
  });

  test('teto global vale mesmo com chaves diferentes', () => {
    let agora = 0;
    const permitir = criarLimitador({ maximo: 10, maximoGlobal: 3, janelaMs: 1000, agora: () => agora });
    assert.deepEqual(['a', 'b', 'c', 'd'].map(permitir), [true, true, true, false]);
    agora = 1000;
    assert.equal(permitir('e'), true);
  });
});

describe('chave do cliente no limitador', () => {
  test('IPv4 (também mapeado em IPv6) fica como está', () => {
    assert.equal(chaveDoCliente('203.0.113.7'), '203.0.113.7');
    assert.equal(chaveDoCliente('::ffff:203.0.113.7'), '203.0.113.7');
    assert.equal(chaveDoCliente(undefined), 'desconhecido');
  });

  test('IPv6 da mesma faixa /64 tem a mesma chave', () => {
    const a = chaveDoCliente('2001:db8:abcd:12::1');
    const b = chaveDoCliente('2001:db8:abcd:12:ffff:eeee:dddd:cccc');
    assert.equal(a, '2001:db8:abcd:12::/64');
    assert.equal(a, b);
    assert.notEqual(a, chaveDoCliente('2001:db8:abcd:13::1'));
    assert.equal(chaveDoCliente('::1'), '0:0:0:0::/64');
  });
});

describe('banco', () => {
  test('aplica as 4 migrações e desfaz a transação com erro', () => {
    const db = abrirBanco(':memory:');
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 4);
    assert.throws(() =>
      transacao(db, () => {
        db.prepare("INSERT INTO usuarios (id, apelido, apelido_normalizado) VALUES ('a', 'Ana', 'ana')").run();
        throw new Error('falha no meio');
      }),
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM usuarios').get().total, 0);
  });
});

describe('validação', () => {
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

  test('apelido', () => {
    assert.deepEqual(validarApelido('Ana'), []);
    assert.equal(validarApelido(undefined).length, 1);
    assert.equal(validarApelido(' a ').length, 1);
    assert.equal(validarApelido('a'.repeat(31)).length, 1);
    assert.equal(validarApelido('Ana\u0000').length, 1);
  });

  test('item válido e inválido', () => {
    assert.deepEqual(validarItem(item, 0), []);
    assert.equal(validarItem(null, 0).length, 1);
    assert.ok(validarItem({ ...item, id: '', local: 'porão', criadoEm: 'ontem' }, 0).length >= 3);
    assert.ok(validarItem({ ...item, status: 'ativo', finalizadoEm: '2026-11-02T00:00:00.000Z' }, 0).length >= 1);
  });

  test('lista de itens', () => {
    assert.deepEqual(validarListaItens([item]), []);
    assert.equal(validarListaItens('nada').length, 1);
    assert.match(validarListaItens([item, item])[0], /repetido/);
  });
});
