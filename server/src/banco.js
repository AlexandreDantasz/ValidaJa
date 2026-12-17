import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { normalizarApelido } from './validacao.js';

/**
 * Banco do servidor (SQLite, pelo módulo nativo `node:sqlite`). Guarda as
 * contas e uma cópia (backup) dos itens de cada conta. A estrutura das
 * colunas de `itens` é a mesma do banco local do app, com as mesmas regras
 * (CHECK), para que um backup nunca contenha dados que o app recusaria.
 */
const MIGRACOES = [
  // Versão 1: contas e backup dos itens.
  `
  CREATE TABLE usuarios (
    id        TEXT PRIMARY KEY NOT NULL,
    apelido   TEXT NOT NULL CHECK (length(trim(apelido)) BETWEEN 2 AND 30),
    criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    sincronizado_em TEXT
  );

  CREATE TABLE itens (
    usuario_id    TEXT    NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    id_local      TEXT    NOT NULL,
    nome          TEXT    NOT NULL CHECK (length(trim(nome)) > 0),
    categoria     TEXT    NOT NULL CHECK (categoria IN
                    ('laticinios', 'carnes', 'hortifruti', 'mercearia', 'congelados', 'outros')),
    quantidade    REAL    NOT NULL CHECK (quantidade > 0),
    data_validade TEXT    NOT NULL,
    local         TEXT    NOT NULL CHECK (local IN ('geladeira', 'freezer', 'despensa')),
    status        TEXT    NOT NULL CHECK (status IN ('ativo', 'consumido', 'descartado')),
    criado_em     TEXT    NOT NULL,
    finalizado_em TEXT,
    CHECK ((status = 'ativo') = (finalizado_em IS NULL)),
    PRIMARY KEY (usuario_id, id_local)
  );
  `,
  // Versão 2: pontuação de cada conta, recalculada a cada backup, para o ranking.
  `
  ALTER TABLE usuarios ADD COLUMN xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0);
  ALTER TABLE usuarios ADD COLUMN nivel INTEGER NOT NULL DEFAULT 1 CHECK (nivel >= 1);
  ALTER TABLE usuarios ADD COLUMN conquistas INTEGER NOT NULL DEFAULT 0 CHECK (conquistas >= 0);
  CREATE INDEX idx_usuarios_xp ON usuarios (xp DESC);
  `,
  // Versão 3: token de acesso. Guarda só o hash SHA-256 do token (nunca o token em si);
  // contas antigas ficam com NULL e não conseguem mais acessar o backup (precisam ser recriadas).
  `
  ALTER TABLE usuarios ADD COLUMN token_hash TEXT;
  CREATE UNIQUE INDEX idx_usuarios_token_hash ON usuarios (token_hash) WHERE token_hash IS NOT NULL;
  `,
  // Versão 4: apelido único, senha e várias sessões por conta. Tem um passo em JS
  // (normalização NFKC + minúsculas, que o SQLite não sabe fazer fora do ASCII).
  migrarApelidoUnicoESessoes,
];

/** Versão do banco depois de todas as migrações. */
export const VERSAO_BANCO = MIGRACOES.length;

/**
 * Migração 4.
 * - `apelido_normalizado` (ver `normalizarApelido`) com índice UNIQUE: é ele que
 *   garante a unicidade, inclusive entre duas requisições simultâneas. Gatilhos
 *   recusam NULL (o UNIQUE do SQLite aceitaria vários NULL).
 * - Apelidos repetidos que já existiam: a conta mais antiga (criado_em, depois id)
 *   fica com o apelido; as outras recebem "-2", "-3"... (ver `sufixarRepetidos`).
 * - `senha_hash` (NULL = conta antiga, ainda sem senha).
 * - `sessoes`: um token por aparelho. Os tokens que já existiam viram sessões,
 *   então ninguém é desconectado. A coluna `usuarios.token_hash` fica no banco
 *   sem uso (o servidor não lê nem grava mais); pode ser removida numa migração
 *   futura. Voltar ao código anterior NÃO é direto: os gatilhos recusam o INSERT
 *   antigo e as sessões novas só existem em `sessoes`. O jeito seguro de reverter
 *   é restaurar a cópia do banco feita antes do deploy (docs/etapa-09.md, seção 8).
 */
function migrarApelidoUnicoESessoes(db) {
  db.exec(`
    ALTER TABLE usuarios ADD COLUMN apelido_normalizado TEXT;
    ALTER TABLE usuarios ADD COLUMN senha_hash TEXT;
  `);

  const atualizar = db.prepare('UPDATE usuarios SET apelido = ?, apelido_normalizado = ? WHERE id = ?');
  for (const { id, apelido, normalizado } of sufixarRepetidos(
    db.prepare('SELECT id, apelido FROM usuarios ORDER BY criado_em, id').all(),
  )) {
    atualizar.run(apelido, normalizado, id);
  }

  db.exec(`
    CREATE UNIQUE INDEX idx_usuarios_apelido_normalizado ON usuarios (apelido_normalizado);

    CREATE TRIGGER usuarios_apelido_normalizado_insert
    BEFORE INSERT ON usuarios WHEN NEW.apelido_normalizado IS NULL
    BEGIN SELECT RAISE(ABORT, 'apelido_normalizado é obrigatório'); END;

    CREATE TRIGGER usuarios_apelido_normalizado_update
    BEFORE UPDATE OF apelido, apelido_normalizado ON usuarios WHEN NEW.apelido_normalizado IS NULL
    BEGIN SELECT RAISE(ABORT, 'apelido_normalizado é obrigatório'); END;

    CREATE TABLE sessoes (
      token_hash TEXT PRIMARY KEY NOT NULL,
      usuario_id TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
      criado_em  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX idx_sessoes_usuario ON sessoes (usuario_id);

    INSERT INTO sessoes (token_hash, usuario_id, criado_em)
    SELECT token_hash, id, criado_em FROM usuarios WHERE token_hash IS NOT NULL;
  `);
}

const TAMANHO_MAX_APELIDO = 30;

/**
 * Recebe as contas em ordem (mais antiga primeiro) e devolve o apelido de cada
 * uma sem repetições. A primeira de cada apelido normalizado fica com ele; as
 * outras recebem o menor sufixo "-N" livre, cortando o início do apelido para
 * caber em 30 caracteres. "Livre" considera também os apelidos originais de
 * todas as contas (um "Ana" repetido nunca vira "Ana-2" se já existe uma "ana-2").
 */
export function sufixarRepetidos(contas) {
  const originais = new Set(contas.map(({ apelido }) => normalizarApelido(apelido)));
  const usados = new Set();
  return contas.map(({ id, apelido }) => {
    const base = apelido.trim();
    let resultado = { id, apelido: base, normalizado: normalizarApelido(base) };
    for (let numero = 2; usados.has(resultado.normalizado); numero += 1) {
      const sufixo = `-${numero}`;
      const cortado = [...base].slice(0, TAMANHO_MAX_APELIDO - sufixo.length).join('').trimEnd();
      const candidato = cortado + sufixo;
      const normalizado = normalizarApelido(candidato);
      if (!originais.has(normalizado)) resultado = { id, apelido: candidato, normalizado };
    }
    usados.add(resultado.normalizado);
    return resultado;
  });
}

export function abrirBanco(caminho) {
  if (caminho !== ':memory:') mkdirSync(dirname(caminho), { recursive: true });
  const db = new DatabaseSync(caminho);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA journal_mode = WAL');
  migrar(db);
  return db;
}

/**
 * Aplica as migrações pendentes, cada uma na sua transação. Uma migração é um
 * SQL ou uma função que recebe o banco (para passos que precisam de JS).
 * `ateVersao` existe para os testes montarem um banco antigo.
 */
export function migrar(db, ateVersao = VERSAO_BANCO) {
  let versao = db.prepare('PRAGMA user_version').get().user_version;
  while (versao < ateVersao) {
    const migracao = MIGRACOES[versao];
    transacao(db, () => {
      if (typeof migracao === 'function') migracao(db);
      else db.exec(migracao);
      db.exec(`PRAGMA user_version = ${versao + 1}`);
    });
    versao += 1;
  }
}

/** Executa `fn` numa transação: ou tudo é gravado, ou nada. */
export function transacao(db, fn) {
  db.exec('BEGIN');
  try {
    const resultado = fn();
    db.exec('COMMIT');
    return resultado;
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}
