import { readFileSync } from 'node:fs';
import { createServer as criarServidorHttp } from 'node:http';
import { createServer as criarServidorHttps } from 'node:https';
import { fileURLToPath } from 'node:url';

import { criarManipulador } from './app.js';
import { prepararHashFalso } from './autenticacao.js';
import { abrirBanco } from './banco.js';

/**
 * Configuração só por variáveis de ambiente (nada sensível no código):
 *   PORT           porta (padrão 3333)
 *   DB_PATH        caminho do banco SQLite
 *   TLS_CERT_FILE  certificado (PEM) e
 *   TLS_KEY_FILE   chave privada (PEM): com os dois, o servidor sobe em HTTPS.
 *   TRUST_PROXY=1  atrás de proxy reverso HTTPS: usa X-Forwarded-For e envia HSTS.
 * Veja server/.env.example. Em produção, o HTTPS também pode ficar num proxy
 * (Render, Railway, Nginx...), que termina o TLS na frente deste processo.
 */
const PORTA = Number(process.env.PORT ?? 3333);
const CAMINHO_BANCO =
  process.env.DB_PATH ?? fileURLToPath(new URL('../data/validaja-server.db', import.meta.url));
const TLS_CERT_FILE = process.env.TLS_CERT_FILE;
const TLS_KEY_FILE = process.env.TLS_KEY_FILE;
const usarHttps = Boolean(TLS_CERT_FILE && TLS_KEY_FILE);

const db = abrirBanco(CAMINHO_BANCO);
// TRUST_PROXY=1: o servidor está atrás de um proxy reverso com HTTPS (ex.: Caddy na VPS).
const atrasDeProxy = process.env.TRUST_PROXY === '1';
// Hash de mentira do login calculado já na subida (o primeiro login não demora o dobro).
prepararHashFalso().catch((erro) => console.error(erro));
const manipulador = criarManipulador(db, { https: usarHttps || atrasDeProxy, confiarProxy: atrasDeProxy });
const servidor = usarHttps
  ? criarServidorHttps({ cert: readFileSync(TLS_CERT_FILE), key: readFileSync(TLS_KEY_FILE) }, manipulador)
  : criarServidorHttp(manipulador);

// Tempos limite curtos contra conexões lentas de propósito (slowloris).
servidor.headersTimeout = 10_000;
servidor.requestTimeout = 30_000;

// 0.0.0.0: aceita conexões da rede local, para o celular com o Expo Go alcançar o servidor.
servidor.listen(PORTA, '0.0.0.0', () => {
  const protocolo = usarHttps ? 'https' : 'http';
  console.log(`API do ValidaJá rodando em ${protocolo}://localhost:${PORTA}/api/saude`);
  if (!usarHttps) console.log('Aviso: HTTP sem TLS, use só em desenvolvimento na rede local.');
  console.log(`Banco: ${CAMINHO_BANCO}`);
});

function encerrar() {
  servidor.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
