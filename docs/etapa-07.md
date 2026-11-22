# Etapa 7 — Estado global e recursos do dispositivo

> Objetivo desta etapa: organizar o **estado compartilhado** entre as telas e integrar um **recurso nativo** do aparelho. O ValidaJá passa a **agendar notificações locais** que lembram o usuário antes de cada alimento vencer.

## 1. Mecanismo de gerenciamento de estado: React Context + hooks

O app usa a **Context API do React** (nativa, sem biblioteca extra). Cada estado global tem um *provider* em `src/context/` e um hook de acesso (`useItems()`, `useLembretes()`, …). Os providers ficam aninhados no layout raiz, `src/app/_layout.tsx`, por cima de todas as rotas:

```
SQLiteProvider            (conexão com o banco, expo-sqlite)
└─ ItemsProvider          useItems()        itens da despensa
   └─ GamificacaoProvider useGamificacao()  XP, nível, conquistas novas
      └─ ContaProvider    useConta()        conta, sincronização com o back-end
         └─ LembretesProvider useLembretes() lembretes de validade  ◀── novo nesta etapa
            └─ FeedbackProvider useFeedback() avisos (toast) + leitor de tela
               └─ Stack de telas (abas, item, histórico, ranking)
```

**Por que Context e não Redux/Zustand?** São poucos estados, cada um com um dono claro, e o React Compiler (ativado em `app.json`) já evita renderizações desnecessárias. Cada provider memoriza seu valor (`useMemo`/`useCallback`), e as telas leem só o contexto de que precisam. Uma biblioteca externa traria dependência e código a mais sem resolver nenhum problema que o app tenha hoje.

A ordem de aninhamento expressa as dependências: a gamificação e a conta derivam dos itens; os lembretes também leem os itens; o feedback fica por dentro de todos para qualquer tela poder chamá-lo.

## 2. Estados tratados como globais e por quê

| Estado | Onde | Quem usa | Por que é global |
|---|---|---|---|
| **Itens** (`itens` + ações de cadastrar, editar, consumir, descartar, desfazer) | `items-context.tsx` | Início, Detalhes, Novo/Editar, Histórico, Estatísticas, e os contextos de gamificação, conta e lembretes | É o dado central do app. Uma alteração feita em Detalhes precisa aparecer na hora em Início, no Histórico e nas Estatísticas, e disparar backup, XP e reagendamento dos lembretes. Uma cópia por tela ficaria dessincronizada. |
| **Gamificação** (perfil, conquistas novas) | `gamificacao-context.tsx` | Início (resumo do nível), aba Conquistas, contador no ícone da aba | O contador de conquistas novas aparece na barra de abas, fora de qualquer tela; o perfil é calculado uma vez e reaproveitado. |
| **Conta e sincronização** | `conta-context.tsx` | Ajustes (card da conta), Ranking ("você") | A sincronização roda em segundo plano, reagindo a mudanças nos itens feitas em qualquer tela. |
| **Lembretes** (ligado/desligado, antecedência, permissão, quantos estão agendados, erro) — **novo** | `lembretes-context.tsx` | Aba Ajustes; o agendador (efeito do provider); o toque na notificação, que navega até o item | Antes, essa preferência vivia dentro da tela Ajustes (`useState` local) e não fazia nada. Agora ela precisa sobreviver à troca de aba e ser lida pelo agendador, que reage a **qualquer** alteração de itens, inclusive feita em telas que nem sabem que lembretes existem. Também guarda a permissão do sistema, relida quando o app volta ao primeiro plano. |
| **Feedback** (toast) | `feedback-context.tsx` | Todas as telas que alteram dados | O aviso é desenhado por cima da navegação e sobrevive à troca de tela (ex.: salvar e voltar). |

Estados que **não** são globais, de propósito: campos de formulário, filtros do histórico, estado de carregamento da busca por código de barras e do ranking. Esses dados só interessam a uma tela e somem quando ela fecha.

## 3. Recurso nativo: notificações locais

| Item | Detalhe |
|---|---|
| Biblioteca | [`expo-notifications`](https://docs.expo.dev/versions/latest/sdk/notifications/) (SDK 57) |
| Tipo | **Notificações locais agendadas** no próprio aparelho (não é push remoto: não precisa de servidor nem de internet) |
| Código | `src/services/notificacoes.ts` (acesso ao recurso) e `src/context/lembretes-context.tsx` (estado + agendador) |
| Configuração | plugin `expo-notifications` em `app.json` |

### Por que notificações?

O problema do ValidaJá é **esquecer** o alimento até ele estragar. Mostrar os itens urgentes só funciona quando o usuário abre o app; o lembrete precisa chegar **sem que ele abra**. A tela Ajustes já tinha, desde a etapa 2, as opções "Lembretes de validade" e "Antecedência do aviso", que até agora não faziam nada. Nesta etapa elas passam a funcionar. Câmera e localização seriam acessórias; a notificação é a peça que fecha o propósito do app.

## 4. Permissões necessárias

| Plataforma | Permissão | Como é pedida |
|---|---|---|
| **Android 13+** | `android.permission.POST_NOTIFICATIONS` (declarada em `app.json` → `android.permissions`) | Janela do sistema na primeira vez que o usuário **liga** os lembretes |
| Android 12 ou anterior | nenhuma em tempo de execução (concedida na instalação) | — |
| **iOS** | autorização de notificações (alerta, som, badge) | Janela do sistema na primeira vez que o usuário liga os lembretes |
| Web | não suportado | O app explica que os lembretes só funcionam no Android e no iOS |

A permissão **não é pedida ao abrir o app**: só quando o usuário toca em "Lembretes de validade" (ou em "Permitir notificações"), o momento em que o motivo é óbvio, como recomenda o Apple HIG. Não é pedida nenhuma permissão a mais do que o necessário (por exemplo, `SCHEDULE_EXACT_ALARM` foi deixada de fora: um lembrete às 9h não precisa de precisão de segundos).

## 5. Fluxo de utilização

1. **Ao abrir o app**, o `LembretesProvider` lê as preferências salvas (`configuracoes`) e **consulta** a permissão, sem perguntar nada, e configura o canal "Lembretes de validade" no Android.
2. **Ao ligar os lembretes** em Ajustes, o app pede a permissão. Se ela for concedida, a preferência é salva e os lembretes são agendados.
3. **Planejamento** (`planejarLembretes`, função pura): para cada item **ativo** e ainda não vencido, dois lembretes às **9h**:
   - *antecipado*: N dias antes (N = antecedência, de 1 a 14), ex.: "Leite integral vence em 3 dias";
   - *no dia*: "Leite integral vence hoje".
   Só entram datas futuras, ordenadas pela mais próxima, com no máximo **60** (o iOS guarda até 64 por app).
4. **Reagendamento automático**: sempre que os itens, a antecedência, o liga/desliga ou a permissão mudam, o agendador espera 0,6 s (para juntar mudanças seguidas), **cancela tudo e agenda de novo**. Assim, consumir, descartar, editar a validade ou restaurar um backup atualiza os lembretes sem nenhum código extra nessas telas.
5. Em Ajustes aparece "**N lembretes agendados no aparelho**".
6. **Tocar na notificação** abre os **Detalhes do item** (o id do item vai no campo `data` da notificação).
7. Ao **desligar** os lembretes, todos os agendamentos são cancelados.

## 6. Falhas e indisponibilidade

| Situação | O que o app faz |
|---|---|
| Usuário **nega** a permissão | O switch continua desligado; aparece o aviso "Permissão de notificações negada" com a ação **Abrir ajustes**, que leva à tela de permissões do app no sistema (`Linking.openSettings`). |
| Permissão **revogada depois** nos ajustes do sistema | O app relê a permissão sempre que volta ao primeiro plano (`AppState`). Com a preferência ligada e a permissão negada, Ajustes mostra um card explicando o bloqueio, com o botão **Abrir ajustes do sistema**; os agendamentos são cancelados. |
| Permissão **ainda não perguntada** com a preferência ligada (o padrão numa instalação nova) | Card "Permita as notificações para receber os lembretes" com o botão **Permitir notificações**. |
| **Navegador** (versão web) ou plataforma sem suporte | `notificacoesSuportadas()` devolve falso: nenhuma chamada nativa é feita, e Ajustes explica que os lembretes só funcionam no Android e no iOS. |
| Erro do módulo nativo ao **consultar** a permissão | Tratado como "indisponível" (`try/catch` em `obterPermissao`). |
| Erro ao **agendar** | O app continua funcionando; Ajustes mostra "Não foi possível agendar os lembretes neste aparelho", e a próxima mudança tenta de novo. |
| Item **já vencido** ou data do lembrete já passou | Não agenda (o item já aparece como vencido na tela Início). |
| Mais itens do que o limite do sistema | Agenda os 60 lembretes mais próximos; os demais entram nos próximos reagendamentos. |

Em nenhum desses casos o cadastro, a lista ou o backup deixam de funcionar: o recurso nativo é um complemento.

## 7. Execução e teste

```bash
npm install
npm start          # abra no Expo Go (Android/iOS) ou num emulador
```

> Notificações **locais** funcionam no Expo Go. (No Android, o Expo Go mostra um aviso sobre notificações *push remotas*, que este app não usa.) Para testar fora do Expo Go: `npx expo run:android`.

### Roteiro de teste

1. **Pedir permissão no momento certo**: abra o app; nenhuma janela de permissão aparece. Vá em **Ajustes**: o card "Permita as notificações…" aparece. Toque em **Permitir notificações** (ou desligue e ligue **Lembretes de validade**): o sistema pede a permissão. Aceite.
2. **Agendamento**: Ajustes mostra "N lembretes agendados no aparelho". Mude a antecedência para 1 dia: o número é recalculado.
3. **Ver uma notificação chegar**: cadastre um item com validade **amanhã** e antecedência de 1 dia. Para não esperar até as 9h, adiante o relógio do aparelho para 9h00 do dia seguinte (ou aguarde): chega "*Nome* vence amanhã". Toque nela: o app abre os **Detalhes do item**.
4. **Estado global**: na tela de Detalhes, marque o item como consumido e volte a Ajustes: o número de lembretes agendados caiu, sem nenhuma ação em Ajustes. **Desfazer** traz o lembrete de volta.
5. **Permissão negada**: nos ajustes do sistema, bloqueie as notificações do Expo Go/ValidaJá e volte ao app: Ajustes mostra o aviso de bloqueio com o botão **Abrir ajustes do sistema**.
6. **Recusa na primeira vez** (reinstale ou limpe os dados): ao ligar os lembretes, toque em "Não permitir": o switch continua desligado e aparece o aviso com a ação **Abrir ajustes**.
7. **Plataforma sem suporte**: `npm run web`: Ajustes informa que os lembretes funcionam só no Android e no iOS, e o resto do app funciona normalmente.

### Verificação feita nesta etapa

O app passa em `npx tsc --noEmit` e `npx expo export -p web` (o módulo de notificações carrega no navegador sem chamar APIs nativas). A lógica de planejamento é uma função pura (`planejarLembretes`), coberta por testes automatizados na etapa 8.
