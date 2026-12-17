# Etapa 9 — Apelido único, senha e várias sessões

> Objetivo desta etapa: impedir duas contas com o mesmo apelido e permitir **entrar na mesma conta em outro aparelho** (e restaurar o backup lá) com apelido + senha. Antes, a única credencial era o token gerado na criação da conta: perder o aparelho era perder a conta.

## 1. Modelo de dados (migração 4, `server/src/banco.js`)

| Mudança | Detalhe |
|---|---|
| `usuarios.apelido_normalizado` + índice `UNIQUE` | `apelido.normalize('NFKC').trim().toLowerCase()`. Calculado em JS porque o `lower()` do SQLite só trata ASCII. Dois gatilhos recusam `NULL` (o `UNIQUE` do SQLite aceitaria vários `NULL`). O apelido **exibido** continua sendo o original, só sem espaços nas pontas. |
| `usuarios.senha_hash` | `NULL` = conta antiga, ainda sem senha. |
| Tabela `sessoes` (`token_hash` PK, `usuario_id` → `usuarios` `ON DELETE CASCADE`, `criado_em`) | Uma linha por aparelho. A autenticação passou a usar só esta tabela. |
| `usuarios.token_hash` | **Fica no banco, sem uso** (o servidor não lê nem grava). Os valores foram copiados para `sessoes`, então ninguém foi desconectado. Mantida para que voltar o código à versão anterior não derrube as contas; pode ser removida numa migração futura. |

`migrar()` passou a aceitar migrações em JS (uma função que recebe o banco), sempre dentro da mesma transação que atualiza o `PRAGMA user_version`.

**Apelidos repetidos que já existiam:** a conta mais antiga (`criado_em`, desempate por `id`) fica com o apelido; as demais recebem o menor sufixo livre `-2`, `-3`… no apelido exibido e no normalizado, cortando o fim do apelido para caber em 30 caracteres. "Livre" considera também os apelidos originais de todas as contas: se já existe uma `ana-2` de verdade, a segunda `Ana` vira `Ana-3`.

## 2. Senha

| Decisão | Por quê |
|---|---|
| 8 a 128 caracteres (contados em *code points*, depois de NFKC), sem regras de composição | NIST SP 800-63B: tamanho importa mais que "maiúscula + número + símbolo", que leva a senhas previsíveis. |
| Recusa senha igual ao apelido (comparação normalizada) | O apelido é público (aparece no ranking); seria o primeiro chute. |
| `scrypt` **assíncrono**, N = 2^15, r = 8, p = 1, sal de 16 bytes, chave de 64 bytes | Lento e com uso de memória de propósito (32 MB por cálculo), o que encarece ataques com GPU. A versão assíncrona roda no pool de threads e não trava o servidor. Nativo do Node: nenhuma dependência nova. |
| Formato `scrypt$N$r$p$sal$hash` | Autoexplicativo: o custo pode subir no futuro sem invalidar os hashes antigos. Parâmetros fora de faixas razoáveis contam como hash inválido. |
| Comparação com `timingSafeEqual` | Tempo constante. |
| Senha passa por NFKC antes do hash | A mesma senha digitada em teclados diferentes (ex.: largura total) confere. |
| Sem recuperação de senha | Não há e-mail nem telefone (conta anônima). Quem esquece a senha continua usando os aparelhos já conectados e pode definir outra senha a partir deles (confirmando a atual) — ou, sem nenhum aparelho, perde a conta. Decisão do produto. |

A senha e o hash nunca aparecem em resposta, log ou mensagem de erro; a resposta traz só `temSenha: true/false`.

## 3. Rotas novas e alteradas

| Rota | Resposta |
|---|---|
| `POST /api/usuarios {apelido, senha}` | `201 {...conta, token}`. Senha obrigatória. Apelido em uso → `409 {"erro":"apelido já está em uso"}`. |
| `POST /api/sessoes {apelido, senha}` | `200 {...conta, token}` com um token novo. Apelido inexistente, conta sem senha ou senha errada → **sempre** `401 {"erro":"apelido ou senha incorretos"}`; quando não há hash, o servidor calcula um scrypt de mentira para a resposta levar o mesmo tempo. |
| `DELETE /api/sessoes/atual` (Bearer) | `204`. Apaga só a sessão daquele token. |
| `PUT /api/usuarios/:id/senha {senhaAtual?, novaSenha}` (Bearer do dono) | `200 conta`. Se a conta já tem senha, `senhaAtual` é obrigatória e precisa conferir (senão `401` com a mesma mensagem genérica). Ao trocar, **todas as outras sessões** da conta são apagadas; a atual continua. Conta antiga (sem senha) define a primeira senha só com o token. |
| `PUT /api/usuarios/:id/apelido {apelido}` (Bearer do dono) | `200 conta`; `409` se o apelido for de outra conta. Mudar só maiúsculas do próprio apelido é permitido. |
| `GET /api/usuarios/:id` e `/perfil` | Passam a incluir `temSenha`. |
| `GET /api/ranking` | Inalterado (sem ids e sem `temSenha`). |

`conta` = `{id, apelido, criadoEm, sincronizadoEm, xp, nivel, conquistas, temSenha}`. O CORS passou a liberar `DELETE`.

## 4. Concorrência

- **Unicidade pelo banco:** a consulta antes do `INSERT` só evita gastar um scrypt à toa; quem garante é o índice único. A violação (`SQLITE_CONSTRAINT_UNIQUE` no `apelido_normalizado`) vira `409`. Teste: cinco criações simultâneas de "Duda" em grafias diferentes → um `201` e quatro `409`.
- **Login × troca de senha:** o login só cria a sessão se a senha ainda for a que foi conferida (`INSERT … SELECT … WHERE senha_hash = ?`). Sem isso, um login com a senha antiga que estivesse no meio do scrypt criaria uma sessão logo depois da troca, escapando da desconexão dos outros aparelhos.
- **Duas trocas de senha ao mesmo tempo:** a gravação é condicional (`WHERE senha_hash IS <a conferida>`) e, na mesma transação, confere que a sessão de quem pediu ainda existe. A segunda troca recebe `401`.

## 5. Limites de tentativas (`criarLimitador`, em memória)

| Onde | Limite padrão |
|---|---|
| Login, por endereço (IPv6 por /64) | 20 a cada 15 min |
| Login, por apelido normalizado | 5 a cada 15 min |
| Conferir a senha atual na troca, por conta | 5 a cada 15 min |
| Criar conta (inalterado) | 10/min por endereço, 100/min no total |

Excedido → `429`. O limite vem **antes** da conferência da senha (nem a senha certa entra durante o bloqueio).

## 6. Contas existentes

Continuam funcionando com o token que já têm (virou uma sessão) e aparecem com `temSenha: false`. O app pede para definir uma senha no próximo uso (`PUT /api/usuarios/:id/senha` só com `novaSenha`). Enquanto não definem, não conseguem entrar por login em outro aparelho.

## 7. Riscos aceitos

- **Bloqueio de login por terceiros:** como o apelido é público, alguém pode gastar as 5 tentativas de um apelido e impedir o login dele por 15 min. Os aparelhos já conectados não são afetados. É o custo de frear a adivinhação de senha.
- **Sem lista de senhas vazadas/comuns:** o NIST recomenda recusar senhas conhecidas (ex.: "12345678"); fica como melhoria.
- **Limitadores em memória** (somem ao reiniciar; uma instância só), como na etapa 8.
- **Sessões não expiram** e não há "desconectar todos os aparelhos" fora da troca de senha.
- **Mudança de apelido** não confere se a senha ficou igual ao novo apelido (a senha não é conhecida nesse momento).

## 8. Reversão

A migração é aditiva: nenhuma linha é apagada (só os apelidos repetidos são renomeados, e o original não é guardado). **Antes de publicar, copie o arquivo do banco** (`validaja-server.db`, com o servidor parado).

- **Reverter com a cópia** (mais simples): parar o servidor, voltar o código e o arquivo. Perde o que foi gravado depois.
- **Reverter só o código, mantendo os dados:** o código antigo não preenche `apelido_normalizado`, então antes é preciso remover as travas (deixando `user_version` em 4, para o código novo não tentar migrar de novo quando voltar):

  ```sql
  DROP TRIGGER usuarios_apelido_normalizado_insert;
  DROP TRIGGER usuarios_apelido_normalizado_update;
  DROP INDEX idx_usuarios_apelido_normalizado;
  ```

  O código antigo volta a autenticar por `usuarios.token_hash`: só os tokens de antes da migração valem (sessões criadas por login deixam de valer, e logouts feitos depois da migração não valem para os tokens antigos). Para voltar ao código novo depois, é preciso recalcular `apelido_normalizado` das contas criadas nesse intervalo e recriar o índice e os gatilhos.

## 9. Testes (`server/test/contas.test.js`)

Migração com repetidos (inclusive NFKC, empate de data, corte em 30 caracteres e colisão com um `-2` existente) e com tokens antigos; gatilhos e índice no banco; criação com e sem senha, tamanho em code points, senha igual ao apelido; `409` com maiúsculas, espaços e largura total; criação simultânea; login certo, errado, inexistente e sem senha com a mesma resposta; NFKC na senha; várias sessões; logout; troca de senha derrubando as outras sessões; conta antiga definindo a primeira senha; troca de apelido; `429` por apelido, por endereço e na troca de senha; senha e hash nunca em respostas nem no log.

```
$ npm --prefix server run test:coverage
ℹ tests 53   ℹ pass 53   ℹ fail 0
ℹ app.js          |  98.80 |  94.07 | 100.00
ℹ autenticacao.js | 100.00 |  97.30 | 100.00
ℹ banco.js        | 100.00 |  94.12 | 100.00
ℹ all files       |  99.34 |  95.45 | 100.00
```
