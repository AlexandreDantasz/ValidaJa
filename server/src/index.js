import { fileURLToPath } from 'node:url';

import { criarApp } from './app.js';
import { abrirBanco } from './banco.js';

const PORTA = Number(process.env.PORT ?? 3333);
const CAMINHO_BANCO =
  process.env.DB_PATH ?? fileURLToPath(new URL('../data/validaja-server.db', import.meta.url));

const db = abrirBanco(CAMINHO_BANCO);
const servidor = criarApp(db);

// 0.0.0.0: aceita conexões da rede local, para o celular com o Expo Go alcançar o servidor.
servidor.listen(PORTA, '0.0.0.0', () => {
  console.log(`API do ValidaJá rodando em http://localhost:${PORTA}/api/saude`);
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
