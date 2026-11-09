# Etapa 5 — Back-end próprio

> Objetivo desta etapa: criar um **back-end próprio** para o ValidaJá e integrá-lo ao app. Nesta etapa o app também ficou **gamificado** (XP, níveis, sequência de dias, conquistas e ranking).

## 1. Visão geral

```
┌──────────────── App (Expo) ────────────────┐            ┌────────── server/ (Node.js) ──────────┐
│ Telas ─▶ useItems() ─▶ SQLite local        │            │ node:http  ─ rotas REST /api/...      │
│            │                                │  HTTP/JSON │ node:sqlite ─ validaja-server.db      │
│            └▶ useConta() ─▶ services/api.ts ├───────────▶│ src/utils/gamificacao.ts (mesmas      │
│ useGamificacao() ─▶ utils/gamificacao.ts    │            │   regras de XP do app)                │
└─────────────────────────────────────────────┘            └───────────────────────────────────────┘
```

- O app **continua offline-first**: o banco SQLite do aparelho segue como fonte principal dos dados (etapa 4). Sem servidor, tudo funciona, menos backup e ranking.
- Com uma conta criada, cada alteração nos itens é enviada ao servidor **em segundo plano** (1,5 s depois da última mudança, juntando várias alterações num envio só).
- O servidor guarda o **backup** dos itens, **recalcula a pontuação** a partir deles e monta o **ranking**.

## 2. Tecnologia do back-end

| Item | Escolha | Por quê |
|---|---|---|
| Linguagem | **Node.js ≥ 22.18** (JavaScript, módulos ES) | Mesma linguagem do app; roda em qualquer computador com Node. |
| HTTP | **`node:http`** (nativo) | API pequena; um roteador de ~20 linhas (método + expressão regular) evita dependências. |
| Banco | **`node:sqlite`** (nativo) | SQL real, mesmo dialeto do banco do app. Arquivo `server/data/validaja-server.db`, criado na primeira execução. |
| Testes | **`node:test`** (nativo) | `npm test` sobe o servidor numa porta livre, com banco em memória. |

O back-end **não tem nenhuma dependência npm**: não é preciso nem rodar `npm install` dentro de `server/`.

## 3. Modelo de dados do servidor

```
usuarios                                       itens  (backup; PK = usuario_id + id_local)
├─ id              TEXT PK (UUID)              ├─ usuario_id   TEXT  FK → usuarios.id  ON DELETE CASCADE
├─ apelido         TEXT  CHECK 2..30 chars     ├─ id_local     TEXT  (id do item no aparelho)
├─ criado_em       TEXT                        ├─ nome, categoria, quantidade, data_validade,
├─ sincronizado_em TEXT NULL                   │  local, status, criado_em, finalizado_em
├─ xp              INTEGER  CHECK >= 0  ◀─ v2  │  (mesmos CHECK do banco do app)
├─ nivel           INTEGER  CHECK >= 1  ◀─ v2
└─ conquistas      INTEGER  CHECK >= 0  ◀─ v2  índice: idx_usuarios_xp (xp DESC)
```

As migrações seguem o mesmo esquema da etapa 4 (`PRAGMA user_version`, cada uma numa transação). A versão 2 acrescenta a pontuação, mostrando a evolução do schema sem perder dados.

## 4. API REST

Base: `http://<computador>:3333/api`. Corpo e respostas em JSON; erros no formato `{ "erro": "...", "detalhes": [...] }`.

| Método | Rota | O que faz | Respostas |
|---|---|---|---|
| GET | `/saude` | Verifica se o servidor está no ar | 200 |
| POST | `/usuarios` | Cria conta anônima. Corpo: `{ "apelido": "Ana" }` | 201, 422 |
| GET | `/usuarios/:id` | Dados da conta (apelido, XP, nível, última sincronização) | 200, 404 |
| GET | `/usuarios/:id/itens` | Baixa o backup dos itens | 200, 404 |
| PUT | `/usuarios/:id/itens` | Substitui o backup. Corpo: `{ "itens": [Item, ...] }`. Recalcula XP/nível/conquistas e devolve a posição no ranking | 200, 404, 413, 422 |
| GET | `/usuarios/:id/perfil` | Perfil completo de gamificação calculado a partir do backup | 200, 404 |
| GET | `/ranking?limite=20` | Contas por XP (1 a 100; empates dividem a posição) | 200 |

Exemplo:

```bash
curl -X POST http://localhost:3333/api/usuarios -H "Content-Type: application/json" -d "{\"apelido\":\"Ana\"}"
# {"id":"5678f0db-...","apelido":"Ana","xp":0,"nivel":1,...}
```

### Decisões e segurança

- **Conta sem senha.** O id é um UUID aleatório (122 bits), que funciona como chave secreta da conta; ele aparece em Ajustes para o usuário anotar. Para um app de despensa doméstica, sem dados sensíveis, isso evita a fricção de cadastro. Num produto real, entraria autenticação (ver seção 8).
- **O servidor não confia na pontuação do app.** O app envia só os itens; XP, nível e conquistas são recalculados no servidor.
- **Uma única fonte das regras.** O servidor importa o mesmo `src/utils/gamificacao.ts` do app (o Node ≥ 22.18 executa TypeScript removendo os tipos). Esse arquivo só tem `import type`, por isso funciona nos dois lados.
- **Validação em duas camadas**: o código valida cada campo (lista com até 20 erros na resposta 422) e o schema tem os mesmos `CHECK` do app.
- **PUT numa transação**: apaga o backup antigo e grava o novo; se algo falhar, nada muda.
- **Consultas parametrizadas** (prepared statements) em todo o servidor, limite de **2 MB** por requisição, ids validados como UUID, **CORS** liberado para a versão web.

## 5. Gamificação

As regras ficam em `src/utils/gamificacao.ts` e são **derivadas dos itens**: o mesmo histórico sempre gera o mesmo perfil, e "Desfazer" uma ação também desfaz os pontos dela.

| Ação | XP |
|---|---|
| Cadastrar um item | +2 |
| Consumir antes de vencer (ou no dia) | +15 |
| Consumir depois de vencer | +5 |
| Descartar | −5 |

- **Níveis**: o nível *n* exige 25·(n−1)² XP (0, 25, 100, 225, 400…), com os nomes Semente, Broto, Muda, Horta, Pomar e Floresta.
- **Sequência**: dias seguidos com pelo menos um item consumido (contando até hoje ou ontem), com recorde.
- **10 conquistas** com barra de progresso: Primeira compra, Nada se perde, Despensa girando (10 consumidos), Salvo pelo gongo (consumir no dia do vencimento), Três dias seguidos, Semana perfeita, Desperdício zero (5 consumidos sem descarte), Cardápio variado (4 categorias), Tudo sob controle (5 itens e nenhum vencido) e Pomar (nível 5).

Na interface:

- nova aba **Conquistas** com nível, barra de XP, sequência, conquistas (desbloqueadas primeiro) e tabela de pontos;
- **contador no ícone da aba** com as conquistas novas ainda não vistas (as vistas ficam em `configuracoes`);
- **resumo do nível** no topo da tela Início, que leva à aba Conquistas;
- os avisos mostram o XP da ação: *"Leite" consumido · +15 XP*;
- tela **Ranking** (vinda do servidor), com pódio, destaque para "você" e "puxar para atualizar".

Acessibilidade: estado das conquistas por ícone + texto (não só cor), rótulos completos ("Conquista Nada se perde: … bloqueada, progresso 0 de 1") e barra de XP descrita em texto.

## 6. Integração no app

| Arquivo | Responsabilidade |
|---|---|
| `src/services/api.ts` | Cliente HTTP: descobre o endereço do servidor, tempo limite de 8 s, erros tratados (`ErroApi`) |
| `src/context/conta-context.tsx` | Conta, sincronização automática, restauração do backup e desconexão |
| `src/context/gamificacao-context.tsx` | Perfil calculado a partir dos itens e conquistas novas |
| `src/components/conta-card.tsx` | Card "Conta e ranking" em Ajustes |
| `src/app/ranking.tsx` | Tela de ranking (GET `/api/ranking`) |
| `src/app/(tabs)/conquistas.tsx` | Aba Conquistas |
| `src/database/itens-repository.ts` | `substituirItens`: grava o backup baixado no SQLite local, numa transação |

**Endereço do servidor.** Em ordem: a variável `EXPO_PUBLIC_API_URL`; o IP do computador que roda o Metro (o mesmo que o Expo Go já usa), porta 3333; no navegador, o host da página; nos emuladores, `localhost` ou `10.0.2.2`. O endereço usado aparece em Ajustes.

**Falhas de rede** não travam o app: o status vira "Servidor indisponível", a mensagem aparece em Ajustes e o próximo envio tenta de novo.

## 7. Execução e teste

Em dois terminais:

```bash
# terminal 1 — back-end
cd server
npm start          # API em http://localhost:3333/api/saude
npm test           # testes automatizados da API

# terminal 2 — app
npm start
```

> Celular com Expo Go: computador e celular na **mesma rede Wi-Fi**. Se o Windows perguntar, permita o Node no firewall (redes privadas).

### Roteiro de teste

1. **Gamificação offline** (sem servidor): a tela Início mostra o nível. Consuma um item que ainda não venceu: o aviso mostra *+15 XP*, a barra avança e a aba Conquistas ganha um contador. Toque em **Desfazer**: os pontos voltam.
2. **Criar conta**: em Ajustes → *Conta e ranking*, digite um apelido e toque em **Criar conta**. O status passa para *Backup em dia* e mostra a posição no ranking.
3. **Sincronização automática**: cadastre um item; em ~2 s, o horário do "Último envio" muda. Confira em `http://localhost:3333/api/usuarios/<código>/itens`.
4. **Ranking**: Conquistas → **Ver ranking**. Crie outra conta (em outro navegador/aparelho) e compare.
5. **Restaurar backup**: em Ajustes, **Restaurar dados de exemplo** (apaga os itens locais); depois **Restaurar backup do servidor**: os itens voltam.
6. **Servidor fora do ar**: pare o servidor (Ctrl+C) e cadastre um item: o app continua funcionando e Ajustes mostra *Servidor indisponível*. Ligue de novo e toque em **Sincronizar agora**.
7. **Validação**: `curl -X PUT .../itens -d "{\"itens\":[{\"id\":\"1\",\"quantidade\":0}]}"` devolve 422 com a lista de erros, e o backup anterior é mantido.

### Verificação automatizada feita nesta etapa

`server/test/api.test.js` (6 testes, `npm test`): criação de conta e ida/volta do backup idêntica; um novo PUT substitui o anterior; dados inválidos (quantidade 0, categoria inexistente, consumido sem data, nome vazio, id repetido) recusados sem apagar o backup; 400/404/405 para JSON quebrado, conta e rota inexistentes; XP calculado no servidor e ordem do ranking; texto com SQL malicioso salvo como texto comum. O app passa em `npx tsc --noEmit` e `npx expo export -p web`.

## 8. Limitações e próximos passos

- **Sem autenticação**: quem tiver o código da conta acessa o backup. Próximo passo: login (e-mail/senha com hash, ou OAuth) e token JWT.
- **Backup completo a cada envio** (não incremental). Para centenas de itens é rápido; para volumes maiores, enviar só as alterações.
- **Conflito entre aparelhos**: o último envio vence. Uma sincronização de verdade compararia datas de alteração por item.
- **Servidor local**: para uso fora da rede de casa, publicar o `server/` (Render, Railway, Fly.io…) e apontar `EXPO_PUBLIC_API_URL` para ele.
