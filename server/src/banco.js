import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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
];

export function abrirBanco(caminho) {
  if (caminho !== ':memory:') mkdirSync(dirname(caminho), { recursive: true });
  const db = new DatabaseSync(caminho);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA journal_mode = WAL');
  migrar(db);
  return db;
}

function migrar(db) {
  let versao = db.prepare('PRAGMA user_version').get().user_version;
  while (versao < MIGRACOES.length) {
    transacao(db, () => {
      db.exec(MIGRACOES[versao]);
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
