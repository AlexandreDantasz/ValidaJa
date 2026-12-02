# ValidaJá

Aplicativo mobile para controlar a validade dos alimentos guardados em casa (geladeira, freezer e despensa) e reduzir o desperdício doméstico, avisando o usuário antes que os itens vençam.

Projeto desenvolvido de forma progressiva para a disciplina de desenvolvimento mobile. Cada etapa é documentada separadamente em `docs/` e marcada no Git com uma tag (`etapa-01` … `etapa-08`). A versão atual é a [tag `etapa-08`](https://github.com/AlexandreDantasz/ValidaJa/tree/etapa-08).

- [`docs/proposta.md`](docs/proposta.md) — Etapa 1: problema, público-alvo, funcionalidades, telas planejadas, fluxo de navegação e arquitetura.
- [`docs/etapa-02.md`](docs/etapa-02.md) — Etapa 2: implementação do protótipo de interface (telas, componentes, entrada de dados, responsividade).
- [`docs/etapa-03.md`](docs/etapa-03.md) — Etapa 3: navegação completa, UX (Lei de Fitts, feedback visual) e acessibilidade (leitores de tela, contraste, alvos de toque).
- [`docs/etapa-04.md`](docs/etapa-04.md) — Etapa 4: persistência com banco de dados SQL (SQLite), migrações e seed de dados de exemplo.
- [`docs/etapa-05.md`](docs/etapa-05.md) — Etapa 5: back-end próprio (API REST em Node.js + SQLite), backup na nuvem, ranking e gamificação (XP, níveis, conquistas).
- [`docs/etapa-06.md`](docs/etapa-06.md) — Etapa 6: integração com API externa (Open Food Facts) para preencher o cadastro pelo código de barras.
- [`docs/etapa-07.md`](docs/etapa-07.md) — Etapa 7: estado global (React Context) e recurso nativo: lembretes de validade por notificações locais.
- [`docs/etapa-08.md`](docs/etapa-08.md) — Etapa 8: segurança (token de acesso, HTTPS, segredos fora do código), testes automatizados (cobertura de 98%), lint e CI.

## Tecnologias

- [React Native](https://reactnative.dev/) + [Expo](https://expo.dev/) (SDK 57)
- [Expo Router](https://docs.expo.dev/router/introduction/) para navegação
- TypeScript
- [`expo-sqlite`](https://docs.expo.dev/versions/latest/sdk/sqlite/) para o banco de dados SQL local (SQLite)
- Back-end próprio em [Node.js](https://nodejs.org/) (`node:http` + `node:sqlite`, sem dependências), na pasta `server/`
- [Open Food Facts](https://world.openfoodfacts.org) (API externa, gratuita, só GET) para buscar produtos pelo código de barras
- [`expo-notifications`](https://docs.expo.dev/versions/latest/sdk/notifications/) para os lembretes de validade (notificações locais)
- [`expo-secure-store`](https://docs.expo.dev/versions/latest/sdk/securestore/) para guardar o token da conta (Keystore/Keychain)
- Jest + [`jest-expo`](https://docs.expo.dev/develop/unit-testing/) + [Testing Library](https://callstack.github.io/react-native-testing-library/), `node:test` no servidor, ESLint e GitHub Actions
- [`@expo/vector-icons`](https://docs.expo.dev/guides/icons/) (Material Icons) para os ícones

## Como rodar

Pré-requisitos: [Node.js](https://nodejs.org/) e o app [Expo Go](https://expo.dev/go) no celular (ou um emulador Android/iOS configurado).

```bash
npm install
npm start
```

Para usar backup e ranking, rode também o back-end, num segundo terminal (Node.js 22.18 ou mais recente):

```bash
cd server
npm start   # API em http://localhost:3333/api
```

Depois, escaneie o QR code exibido no terminal com o Expo Go (Android) ou a câmera (iOS), ou pressione `a`/`i`/`w` para abrir no emulador Android, simulador iOS ou navegador, respectivamente.

Roteiros de teste:

- navegação, feedback visual e acessibilidade (TalkBack/VoiceOver): seção 7 de [`docs/etapa-03.md`](docs/etapa-03.md);
- persistência no banco de dados: seção 8 de [`docs/etapa-04.md`](docs/etapa-04.md);
- back-end, sincronização, ranking e gamificação: seção 7 de [`docs/etapa-05.md`](docs/etapa-05.md);
- busca por código de barras (API externa): seção 3 de [`docs/etapa-06.md`](docs/etapa-06.md);
- lembretes de validade (notificações) e estado global: seção 7 de [`docs/etapa-07.md`](docs/etapa-07.md);
- segurança, testes e ferramentas de qualidade: seção 8 de [`docs/etapa-08.md`](docs/etapa-08.md).

## Testes e qualidade

```bash
npm test                    # 113 testes do app (unitários e de componentes)
npm run test:coverage       # cobertura (98% das instruções; falha abaixo de 70%)
npm run lint                # ESLint (app + servidor)
npm run typecheck           # TypeScript estrito
npm --prefix server test    # 30 testes da API
npm run verificar           # tudo acima, como na CI (.github/workflows/qualidade.yml)
```

Testes, resultados, lint e organização do código: [`docs/etapa-08.md`](docs/etapa-08.md).

## Segurança

- **Token de acesso**: ao criar a conta, o servidor gera um token aleatório de 256 bits e guarda só o hash SHA-256; o app guarda o token no `expo-secure-store` e o envia em `Authorization: Bearer`. Sem o token do dono, as rotas da conta respondem `401`. O ranking não expõe ids.
- **HTTPS**: o Open Food Facts é sempre HTTPS; o app só aceita HTTP para o servidor em modo de desenvolvimento e na rede local, e recusa qualquer outro HTTP antes de enviar dados. O servidor sobe em HTTPS com `TLS_CERT_FILE`/`TLS_KEY_FILE`.
- **Sem segredos no repositório**: configuração em `.env` (modelos `.env.example` e `server/.env.example`), que não é versionado.

Detalhes: [`docs/etapa-08.md`](docs/etapa-08.md).

## Banco de dados

Os dados ficam num **banco SQLite local** (`validaja.db`), gerenciado pelo [`expo-sqlite`](https://docs.expo.dev/versions/latest/sdk/sqlite/). O app funciona offline e não precisa de servidor.

| Tabela | Conteúdo |
|---|---|
| `itens` | Alimentos cadastrados: nome, categoria, quantidade, validade, local, status (`ativo`, `consumido`, `descartado`) e datas de criação e finalização. Tem restrições `CHECK` que recusam dados inválidos e um índice por status e validade. |
| `configuracoes` | Preferências do usuário (lembretes ligados e antecedência do aviso), em pares chave/valor. |

- **Seed:** na primeira abertura, o banco é criado e populado com **15 itens de exemplo** (10 ativos em todas as faixas de urgência, 3 consumidos e 2 descartados). As datas são relativas ao dia da instalação, então os exemplos nunca ficam todos vencidos.
- **Migrações:** o banco guarda a própria versão (`PRAGMA user_version`) e, a cada abertura, aplica só as alterações que faltam. A seed roda uma única vez e não apaga os dados do usuário.
- **Restaurar os dados de exemplo:** em **Ajustes → Restaurar dados de exemplo**. Para recomeçar do zero, desinstale o app ou limpe os dados do Expo Go; no navegador, use *DevTools → Application → Clear site data*.
- **Segurança:** todas as consultas são parametrizadas (proteção contra SQL injection), e as operações com vários passos rodam em transação.

Modelo de dados, decisões de projeto e testes realizados: [`docs/etapa-04.md`](docs/etapa-04.md).

## Back-end

A pasta `server/` tem a API REST própria do ValidaJá. O app funciona offline; com uma conta (criada em **Ajustes** só com um apelido), os itens são enviados ao servidor em segundo plano, como backup, e a pontuação entra no **ranking**.

| Rota | Uso |
|---|---|
| `POST /api/usuarios` | cria a conta e devolve o token de acesso (uma única vez) |
| `GET/PUT /api/usuarios/:id/itens` | baixa / envia o backup dos itens (exige `Authorization: Bearer`) |
| `GET /api/usuarios/:id/perfil` | XP, nível e conquistas calculados no servidor |
| `GET /api/ranking` | classificação por XP |

O endereço do servidor é descoberto sozinho (o mesmo IP do Metro, porta 3333) ou definido em `EXPO_PUBLIC_API_URL`. Detalhes: [`docs/etapa-05.md`](docs/etapa-05.md).

## API externa

Na tela **Novo item**, o usuário pode digitar o código de barras da embalagem e tocar em **Buscar produto**. O app consulta o [Open Food Facts](https://world.openfoodfacts.org) (`GET /api/v2/product/{codigo}.json`, gratuita e sem chave) e preenche nome e categoria, com a foto do produto. A validade continua sendo escolhida pelo usuário. Detalhes: [`docs/etapa-06.md`](docs/etapa-06.md).

## Lembretes de validade (notificações)

Com os lembretes ligados em **Ajustes**, o app agenda **notificações locais** às 9h: uma N dias antes do vencimento (N de 1 a 14, configurável) e outra no dia. Os lembretes são refeitos sozinhos sempre que um item é cadastrado, editado, consumido ou descartado, e tocar na notificação abre o item. A permissão só é pedida quando o usuário liga os lembretes; se ela for negada, o app explica e leva aos ajustes do sistema. O estado dos lembretes é global (`LembretesProvider`), como os itens, a gamificação, a conta e o feedback. Detalhes: [`docs/etapa-07.md`](docs/etapa-07.md).

## Gamificação

Cadastrar (+2 XP), consumir antes de vencer (+15) ou depois (+5) e descartar (−5) mudam a pontuação. O usuário sobe de nível (Semente → Broto → Muda → Horta → Pomar → Floresta), mantém uma sequência de dias consumindo itens e desbloqueia 10 conquistas, vistas na aba **Conquistas**, que também leva ao ranking.

## Estrutura do projeto

```
src/
├── app/                      # telas e rotas (expo-router, roteamento por arquivo)
│   ├── _layout.tsx            # Stack raiz + providers (banco SQLite, itens, gamificação, conta, lembretes e feedback)
│   ├── (tabs)/                # abas inferiores
│   │   ├── _layout.tsx        # barra de abas: Início, Estatísticas, Conquistas, Ajustes
│   │   ├── index.tsx          # Início
│   │   ├── explore.tsx        # Estatísticas
│   │   ├── conquistas.tsx     # nível, XP, conquistas
│   │   └── configuracoes.tsx  # Ajustes (lembretes, permissão de notificações, conta e restauração da seed)
│   ├── item/novo.tsx          # cadastro de item (modal)
│   ├── item/[id].tsx          # detalhes do item
│   ├── item/editar/[id].tsx   # edição de item (modal)
│   ├── historico.tsx          # itens consumidos/descartados
│   └── ranking.tsx            # ranking (vem do back-end)
├── components/                # componentes de UI reutilizáveis (botões, cards, toast...)
├── constants/                 # tema (cores acessíveis, espaçamento, alvo mínimo), categorias, urgência
├── context/                   # estado global: itens, gamificação, conta/sincronização, lembretes e feedback visual
├── database/                  # SQLite: todo o SQL do app
│   ├── schema.ts              # tabelas, índice e migrações
│   ├── seed.ts                # dados de exemplo
│   ├── itens-repository.ts    # consultas da tabela itens
│   └── configuracoes-repository.ts  # preferências do usuário
├── hooks/                     # hooks reutilizáveis
├── services/                  # back-end (api.ts), token seguro (credenciais.ts), Open Food Facts, notificações
├── test-utils/                # fábricas de dados e banco falso para os testes
├── types/                     # tipos e modelos de dados
└── utils/                     # validade/urgência, datas, confirmação, regras de gamificação
server/                        # back-end (API REST)
├── src/index.js               # inicia o servidor (porta 3333)
├── src/app.js                 # rotas e cabeçalhos de segurança
├── src/autenticacao.js        # token de acesso (geração, hash, Bearer)
├── src/limitador.js           # limite de criação de contas
├── src/banco.js               # SQLite do servidor e migrações
├── src/validacao.js           # validação dos dados recebidos
└── test/                      # testes automatizados (node:test)
```

`metro.config.js`, na raiz, habilita o SQLite na versão web (arquivos `.wasm` e cabeçalhos COOP/COEP).

## Telas implementadas

Navegação por **abas inferiores** (Início, Estatísticas, Conquistas, Ajustes) com telas de tarefa empilhadas por cima.

1. **Início** (aba): resumo do nível e itens ativos ordenados por proximidade da validade, com resumo de quantos precisam de atenção e botão **Novo item** na base da tela.
2. **Estatísticas** (aba): itens consumidos, descartados e vencidos, e percentual de desperdício evitado. Dá acesso ao Histórico.
3. **Conquistas** (aba): nível, barra de XP, sequência de dias, conquistas e tabela de pontos.
4. **Ajustes** (aba): lembretes de validade (notificações), antecedência do aviso e permissão, conta no back-end (backup e ranking) e restauração dos dados de exemplo.
5. **Novo item** (modal): formulário de cadastro com validação por campo e busca do produto pelo código de barras (Open Food Facts).
6. **Detalhes do item**: informações completas e as ações editar, marcar como consumido e descartar (com confirmação).
7. **Editar item** (modal): o mesmo formulário do cadastro, pré-preenchido.
8. **Histórico**: itens finalizados, com filtro e opção de restaurar.
9. **Ranking**: classificação das contas por XP, vinda do servidor.

Tudo o que o usuário cadastra, edita, consome, descarta ou restaura é salvo no banco e continua lá ao reabrir o app. Toda ação que altera dados mostra um aviso na base da tela, que também é anunciado pelo leitor de tela. Consumir, descartar e restaurar podem ser desfeitos pelo próprio aviso.
