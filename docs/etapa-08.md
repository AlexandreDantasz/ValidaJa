# Etapa 8 — Segurança, testes e qualidade de código

> Objetivo desta etapa: deixar o ValidaJá mais confiável e seguro. A conta passou a ter **token de acesso** (antes o id público dava acesso ao backup de qualquer pessoa), a comunicação passou a **exigir HTTPS** fora do desenvolvimento, o app ganhou **113 testes automatizados (98% de cobertura)**, o servidor **30 testes (99%)**, e o projeto ganhou **ESLint**, **checagem de tipos** e **CI**.

## 1. Informações sensíveis e como são protegidas

| Informação | Onde fica | Proteção |
|---|---|---|
| **Token de acesso da conta** | App: `expo-secure-store` (Keystore no Android, Keychain no iOS). Servidor: só o **hash SHA-256** (`usuarios.token_hash`) | Nunca vai para o SQLite do app, para logs nem para o repositório. Quem lê o banco do servidor não consegue usar os tokens. Detalhes na seção 3. |
| Itens da despensa e apelido | SQLite do aparelho; backup no servidor | Backup só pode ser lido e alterado com o token do dono (`401` para todos os outros casos). |
| Endereço do servidor | `EXPO_PUBLIC_API_URL` num arquivo `.env` (não versionado); modelo em `.env.example` | É configuração pública, não segredo. O modelo avisa que variáveis `EXPO_PUBLIC_*` vão embutidas no app e nunca podem conter segredos. |
| Porta, banco e certificado TLS do servidor | Variáveis de ambiente (`server/.env`, modelo em `server/.env.example`) | Nada disso fica no código. `.env`, `server/.env`, `server/certs/`, `*.pem` e `*.key` estão no `.gitignore`. |
| Open Food Facts | — | API pública, **sem chave**: não há credencial para proteger. |

**Sem hardcode:** não há senha, chave ou token no código nem no histórico do Git. Busca de conferência: `git grep -nIiE "(api[_-]?key|secret|password|senha|token)\s*[:=]\s*['\"][A-Za-z0-9]"` não encontra nada.

## 2. Comunicação segura (HTTPS)

| Serviço | Estratégia |
|---|---|
| Open Food Facts | Sempre `https://world.openfoodfacts.org` (fixo no código). |
| Back-end próprio, **no app** | `urlPermitida()` em `src/services/api.ts` é verificada **antes de cada requisição**. HTTPS é sempre aceito. HTTP só é aceito em **modo de desenvolvimento** (`__DEV__`) **e** para um endereço da rede local (localhost, emulador, 10.x, 192.168.x, 172.16–31.x). Num build de produção, ou para um host público, a requisição é bloqueada com "Conexão insegura bloqueada" **sem enviar nenhum dado**. URLs com `\` ou `@` são recusadas (parsers diferentes leem esses endereços de jeitos diferentes). |
| Back-end próprio, **no servidor** | Com `TLS_CERT_FILE` e `TLS_KEY_FILE` definidos, o servidor sobe em **HTTPS** (`node:https`) e envia **HSTS**. Em hospedagem (Render, Railway, Fly.io…), o TLS normalmente fica no proxy da plataforma, que encaminha para o Node. Sem certificado, o servidor avisa no console: "HTTP sem TLS, use só em desenvolvimento". |

O HTTP de desenvolvimento continua existindo porque o servidor roda no computador do aluno, na mesma rede Wi-Fi do celular com o Expo Go, onde não há certificado válido. A regra garante que esse atalho não vaze para a produção.

### Outras defesas do servidor

- Cabeçalhos em toda resposta: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`; CORS liberando o cabeçalho `Authorization` (sem cookies, então `*` não expõe sessão).
- **Limite de criação de contas**: 10 por minuto por endereço (IPv6 agrupado por /64) e 100 por minuto no total → `429`.
- Corpo da requisição limitado a 2 MB (`413`). Tempos limite contra conexões lentas de propósito (cabeçalhos 10 s, requisição 30 s).
- URL ou *percent-encoding* malformados → `400` (antes, uma URL malformada derrubava o processo; ver seção 4).
- Validação estrita: datas só em ISO 8601, datas de cadastro e consumo não podem estar no futuro, quantidade finita até 100 000, apelido sem caracteres invisíveis (zero-width, bidi), que permitiriam imitar outro jogador.
- Consultas parametrizadas em todo o SQL (app e servidor). O log registra só método, caminho e status, nunca cabeçalhos ou corpo.

## 3. Tokens e credenciais

**Problema encontrado.** Na etapa 5, o id (UUID) da conta era a única "senha", e a rota pública `GET /api/ranking` devolvia esse id de todas as contas. Qualquer pessoa podia ler ou **apagar o backup de qualquer jogador** (IDOR).

**Solução:**

```
App                                      Servidor
POST /api/usuarios {apelido} ─────────▶  gera token = 32 bytes aleatórios (base64url)
                                         grava sha256(token) em usuarios.token_hash
◀──────────── 201 { id, apelido, token } (o token só aparece nesta resposta)
SecureStore.setItemAsync(token)
config.conta = { id, apelido }   (sem token)

PUT /api/usuarios/:id/itens
Authorization: Bearer <token>  ───────▶  busca a conta por sha256(token)
                                         conta existe E conta.id === :id ? segue : 401
```

| Decisão | Por quê |
|---|---|
| Token gerado no servidor, 256 bits | Impossível de adivinhar; não depende de uma senha escolhida por pessoa. |
| Banco guarda só SHA-256 | Um vazamento do banco não entrega tokens utilizáveis. Para um valor aleatório de 256 bits, um hash rápido basta; senhas de pessoas exigiriam bcrypt/argon2. |
| `401` igual para conta inexistente, token ausente, inválido ou de outra conta | Não revela quais contas existem. |
| Ranking sem `id`; a própria linha vem com `voce: true` só para quem manda o token | O ranking continua público sem expor credenciais. |
| App: `expo-secure-store` com `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` | Cifrado pelo sistema e nunca copiado para outro aparelho por backup. |
| O token fica encapsulado em `conta-context.tsx` | Nenhuma tela tem acesso a ele (o ranking é buscado por `buscarRanking()` do contexto). |
| Ordem ao criar a conta: primeiro o token, depois a conta | Uma falha no meio nunca deixa uma "conta sem token". |
| Desconectar apaga o token do aparelho | Ajustes avisa que, depois disso, não dá para reconectar àquela conta. |

**Contas antigas** (criadas antes desta etapa) não têm token: o servidor as recusa, e o app mostra "Conta sem acesso… Desconecte e crie uma nova". **Na web**, que não tem armazenamento seguro equivalente, o token fica no `localStorage` (limitação documentada; o app é mobile).

### Revisão de segurança (red team)

A autenticação nova foi atacada por uma revisão adversarial antes da entrega. Bypass de dono, enumeração de contas e vazamento do token **não** foram encontrados. O que foi encontrado e **corrigido**:

| Gravidade | Achado | Correção | Teste de regressão |
|---|---|---|---|
| Crítico | `GET http://[/ HTTP/1.1` derrubava o servidor (URL lida fora do `try`) | Leitura da URL dentro do `try` → `400` | `api.test.js`: requisição crua via `net`, servidor continua respondendo |
| Médio | Limite de contas contornável por IPv6 e mapa sem teto | Agrupamento /64, teto global, mapa com tamanho máximo | `unidades.test.js` |
| Baixo | `%E0%A4%A` no caminho gerava `500` | `400` | `api.test.js` |
| Baixo | `quantidade: 1e400` (Infinity) e datas como `"1"` aceitas | Validação estrita | `api.test.js` |
| Baixo | `http://evil.com\@10.0.0.1` passava como rede local no app | Recusa de `\` e `@` | `api.test.ts` |
| Baixo | Slowloris e apelidos com caracteres invisíveis | Tempos limite e `\p{C}` recusado | `api.test.js` |

**Riscos aceitos e documentados:** o servidor não tem como verificar se um histórico de itens é verdadeiro, então o ranking é "de honra" (datas futuras são recusadas, mas uma pessoa pode inventar consumos passados); não há troca nem revogação de token (resolvido na [etapa 9](etapa-09.md): senha, várias sessões e logout); o limitador fica em memória, numa única instância.

## 4. Testes automatizados

### App: Jest + jest-expo + Testing Library (unitários e de componentes)

| Grupo | Arquivo de teste | O que verifica |
|---|---|---|
| Regras | `src/utils/__tests__/validade.test.ts`, `gamificacao.test.ts`, `confirmar.test.ts` | Dias até vencer, urgência, textos de prazo; XP, níveis, sequência, as 10 conquistas; confirmação nativa e web |
| Serviços | `src/services/__tests__/api.test.ts` | Bearer no cabeçalho, regra HTTPS/HTTP (inclusive endereços disfarçados), bloqueio antes de enviar, 401/422/500/sem rede, endereço do servidor |
| | `credenciais.test.ts` | SecureStore com a opção certa; falha de leitura → `null`; `localStorage` na web |
| | `notificacoes.test.ts` | Planejamento dos lembretes (datas, 9h, vencidos, limite de 60, ordem); permissão concedida, negada, não perguntada, erro; agendamento e cancelamento; web sem chamadas nativas |
| | `open-food-facts.test.ts` | Formatos de código, mapeamento de categorias, URL HTTPS, 404/`status: 0`/erro/sem rede |
| Banco | `src/database/__tests__/repositorios.test.ts` | Conversão das linhas, parâmetros (sem SQL concatenado), transações, seed, migrações |
| Estado global | `src/context/__tests__/lembretes-context.test.tsx` | Agenda só com permissão; ligar pede permissão; antecedência 1–14; falha vira erro; relê ao voltar ao app; toque na notificação abre o item |
| | `conta-context.test.tsx` | Token salvo antes da conta; sincronização automática; erro de rede x 401; conta antiga sem token; restaurar; ranking com token; desconectar apaga o token |
| | `itens-gamificacao-feedback.test.tsx` | CRUD relendo o banco; perfil derivado e conquistas vistas; toast com anúncio, Desfazer e fechamento automático |
| Componentes | `src/components/__tests__/componentes-basicos.test.tsx` | Botão (papel, rótulo, desabilitado), campo, opções, atalhos de data, cartões, nível, conquistas |
| | `formularios.test.tsx` | Busca por código (inválido, encontrado, não encontrado, sem rede); validação do formulário; preenchimento pela busca |
| | `conta-card.test.tsx` | Criar conta, sincronizar, restaurar, desconectar com confirmação, erros; o id da conta não aparece na tela |

Os testes de componentes consultam por **papel e rótulo acessível** (`getByRole('button', { name })`, `getByLabelText`), como o leitor de tela faz, verificando também a acessibilidade da etapa 3.

### Servidor: `node:test` (30 testes)

| Arquivo | O que verifica |
|---|---|
| `server/test/api.test.js` | Fluxo completo com token; banco guarda só o hash; 401 sem token, com token de outra conta e com token falso em todas as rotas da conta; `Authorization` malformado; 401 uniforme (sem enumeração); contas antigas sem token; validação; 413; ranking sem ids e com `voce`; SQL injection salvo como texto; URL crua malformada (regressão do derrubamento); 429 do limitador |
| `server/test/unidades.test.js` | Geração e hash do token, leitura do `Bearer`, limitador (janela, teto global, tamanho do mapa), chave IPv6 /64, migrações e rollback, validação |

### Escopo da cobertura (meta: 70%)

A meta de 70% é **imposta pela configuração**: o comando falha abaixo dela (`coverageThreshold` em `jest.config.js`; `--test-coverage-lines/branches/functions=70` no servidor). Entram toda a lógica, os contextos, os serviços, o banco e os componentes de `src/`. Ficam de fora, de forma declarada: as telas de rota (`src/app/**`), verificadas pelos roteiros manuais das etapas 3 a 7; a animação da splash e os arquivos só para web (`*.web.tsx`); e tipos e utilitários de teste.

## 5. Resultado da execução

```
$ npm run test:coverage
Test Suites: 14 passed, 14 total
Tests:       113 passed, 113 total
--------------------------|---------|----------|---------|---------|
File                      | % Stmts | % Branch | % Funcs | % Lines |
--------------------------|---------|----------|---------|---------|
All files                 |    98.2 |    88.43 |   96.69 |   99.56 |
 components               |  (todos com 100% de linhas)                 |
 context/conta-context    |   94.38 |    89.28 |   88.88 |   97.56 |
 context/lembretes-context|   94.31 |    83.33 |   86.95 |     100 |
 database/*               |     100 |   50–100 |     100 |     100 |
 services/api.ts          |   94.33 |    84.84 |   92.85 |   97.72 |
 services/notificacoes.ts |     100 |      100 |     100 |     100 |
 utils/gamificacao.ts     |     100 |     90.9 |     100 |     100 |
--------------------------|---------|----------|---------|---------|

$ npm --prefix server run test:coverage
ℹ tests 30   ℹ pass 30   ℹ fail 0
ℹ file            | line % | branch % | funcs %
ℹ app.js          |  98.18 |    92.59 |  100.00
ℹ autenticacao.js | 100.00 |   100.00 |  100.00
ℹ banco.js        | 100.00 |    87.50 |  100.00
ℹ limitador.js    | 100.00 |   100.00 |  100.00
ℹ validacao.js    | 100.00 |    96.30 |  100.00
ℹ all files       |  98.90 |    94.61 |  100.00

$ npm run lint        → sem erros nem avisos
$ npm run typecheck   → sem erros
```

O relatório completo por arquivo aparece no terminal e em `coverage/lcov-report/index.html` (gerado, não versionado).

## 6. Lint e análise estática

| Ferramenta | Configuração | O que pega |
|---|---|---|
| **ESLint 9** + `eslint-config-expo` | `eslint.config.js` | Regras de React, **React Hooks / React Compiler** (ordem dos hooks, setState em efeito, ref lido na renderização), imports duplicados ou inexistentes, TypeScript. Extras do projeto: `eqeqeq`, `no-eval`, `no-implied-eval`, `no-console` no app. O servidor (`server/`) também é analisado, com globais do Node. |
| **TypeScript** estrito | `tsconfig.json` (`strict: true`) | Tipos em todo o app, inclusive nos testes. |
| **CI** (GitHub Actions) | `.github/workflows/qualidade.yml` | Lint, tipos e as duas suítes com cobertura mínima a cada push. |

Problemas que o lint encontrou e que foram corrigidos: `useTheme()` chamado depois de um `return` (regra dos hooks), ref lido durante a renderização no `Toast` (trocado por `useState`), `setState` síncrono dentro de efeito no hook de tema web (trocado por `useSyncExternalStore`) e na tela de Ranking (busca separada da gravação do estado), e desestruturação de `process.env`.

## 7. Organização e separação de responsabilidades

```
src/app/         telas (rotas): só apresentação e orquestração
src/components/  componentes visuais reutilizáveis
src/context/     estado global (um provider por assunto)
src/services/    acesso ao mundo externo: api.ts (back-end), credenciais.ts (SecureStore),
                 notificacoes.ts (recurso nativo), open-food-facts.ts (API externa)
src/database/    todo o SQL do app (repositórios + migrações)
src/utils/       regras puras (validade, gamificação), testáveis sem React
server/src/      app.js (rotas) · autenticacao.js · limitador.js · validacao.js · banco.js · index.js (configuração/TLS)
```

Melhorias desta etapa:

- **Autenticação e limite de requisições** saíram das rotas para módulos próprios (`server/src/autenticacao.js`, `limitador.js`); `app.js` exporta `criarManipulador`, e `index.js` só decide entre HTTP e HTTPS a partir do ambiente.
- **Credenciais** num serviço próprio (`services/credenciais.ts`); o contexto da conta é o único que conhece o token.
- **Preferência de lembretes** saiu da tela Ajustes para o `LembretesProvider` (etapa 7), e o **planejamento dos lembretes** é uma função pura, separada do acesso nativo.
- O ranking deixou de chamar a API direto: usa `buscarRanking()` do contexto.
- Testes ficam junto do código que testam (`__tests__/` em cada pasta), e as fábricas de dados ficam em `src/test-utils/`.
- Nomes por funcionalidade, em português, como no restante do projeto (`planejarLembretes`, `exigirDono`, `urlPermitida`).

## 8. Como executar os testes e as ferramentas de qualidade

```bash
npm install

npm test                         # testes do app (Jest)
npm run test:coverage            # com relatório de cobertura (falha abaixo de 70%)
npm run lint                     # ESLint (app + servidor)
npm run typecheck                # TypeScript
npm --prefix server test         # testes do servidor (node:test, Node ≥ 22.18)
npm --prefix server run test:coverage

npm run verificar                # tudo acima em sequência (o mesmo que a CI roda)
```

### Testar o fluxo seguro manualmente

1. `cd server && npm start` e, em outro terminal, `npm start` (app no Expo Go).
2. Em **Ajustes**, crie uma conta: o card mostra "A chave de acesso desta conta fica guardada de forma segura só neste aparelho" (o código da conta não aparece mais).
3. Abra `http://localhost:3333/api/ranking`: não há `id` nas linhas.
4. Tente ler um backup sem token: `curl -i http://localhost:3333/api/usuarios/<qualquer-id>/itens` → `401`.
5. HTTPS obrigatório: crie `.env` com `EXPO_PUBLIC_API_URL=http://exemplo.com/api`, reinicie o Metro e toque em **Sincronizar agora** → "Conexão insegura bloqueada". Apague o `.env` depois.
6. HTTPS no servidor (opcional): gere um certificado de teste (`openssl req -x509 -newkey rsa:2048 -nodes -keyout server/certs/key.pem -out server/certs/cert.pem -days 7 -subj "/CN=localhost"`), defina `TLS_CERT_FILE` e `TLS_KEY_FILE` em `server/.env` e rode `npm start`: a API sobe em `https://` com HSTS.
