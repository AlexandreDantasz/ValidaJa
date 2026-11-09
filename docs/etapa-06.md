# Etapa 6 — Integração com API externa

> Objetivo desta etapa: consumir uma **API externa** no app. O ValidaJá passa a buscar os dados de um produto pelo **código de barras** no **Open Food Facts**, preenchendo o cadastro automaticamente.

## 1. API escolhida: Open Food Facts

| Item | Detalhe |
|---|---|
| O que é | Base de dados colaborativa e aberta de produtos alimentícios do mundo todo, com milhares de produtos brasileiros |
| Site / documentação | https://world.openfoodfacts.org · https://openfoodfacts.github.io/openfoodfacts-server/api/ |
| Custo | **Gratuita**, sem cadastro e **sem chave de API** |
| Método usado | **Só GET** (leitura) |
| Licença dos dados | Open Database License (ODbL): o app exibe a atribuição "Dados de produtos: Open Food Facts" |
| Boas práticas pedidas pela API | Identificar o app no cabeçalho `User-Agent` e pedir só os campos necessários (`fields=`) |

**Por que ela?** Combina diretamente com o problema do app: cadastrar alimentos rápido. Digitar nome e escolher a categoria de cada item é a parte mais chata do cadastro; o código de barras está em toda embalagem.

### Requisição

```
GET https://world.openfoodfacts.org/api/v2/product/7891000100103.json
    ?fields=code,product_name,product_name_pt,generic_name_pt,brands,quantity,categories_tags,image_front_small_url
```

Resposta (resumida):

```json
{
  "status": 1,
  "product": {
    "product_name_pt": "Leite Condensado Integral moça",
    "brands": "Nestlé, Moça",
    "quantity": "395 g",
    "categories_tags": ["en:dairies", "en:condensed-milks"],
    "image_front_small_url": "https://images.openfoodfacts.org/.../front_pt.34.200.jpg"
  }
}
```

Produto inexistente: `status: 0` (ou HTTP 404).

## 2. Implementação

| Arquivo | Responsabilidade |
|---|---|
| `src/services/open-food-facts.ts` | Cliente da API: monta a URL, tempo limite de 10 s, trata 404/`status: 0`, converte a resposta para `ProdutoEncontrado` e mapeia as categorias |
| `src/components/busca-codigo-barras.tsx` | Campo "Código de barras" + botão **Buscar produto**, estados de carregando / encontrado / não encontrado / erro, prévia com foto |
| `src/components/item-form.tsx` | Nova opção `comBuscaPorCodigo`; ao encontrar, preenche nome, categoria (e o local "Freezer" para congelados) |
| `src/app/item/novo.tsx` | Liga a busca na tela **Novo item** (na edição não aparece) |

### Decisões

- **Mapeamento de categorias.** O Open Food Facts usa centenas de categorias, normalmente em inglês (`en:dairies`), às vezes em português (`pt:bebida`). `categoriaPorTags` converte para as 6 categorias do app com expressões regulares nos dois idiomas, da mais específica (congelados) para a mais geral; o que não casar vira "Outros".
- **Nome em português primeiro**: `product_name_pt`, depois `product_name`, depois `generic_name_pt`. A marca é acrescentada ao nome quando ainda não faz parte dele.
- **A busca só sugere.** Nome, categoria, quantidade, local e validade continuam editáveis; a **data de validade não existe na API** (cada embalagem tem a sua), então o usuário sempre a escolhe.
- **Código validado antes da chamada**: só dígitos, com 8, 12, 13 ou 14 números (EAN-8, UPC-A, EAN-13, GTIN-14). Espaços e traços digitados são removidos.
- **Erros tratados sem travar o cadastro**: sem internet ou tempo esgotado → mensagem em vermelho; produto não encontrado → aviso para preencher manualmente. O formulário funciona normalmente nos dois casos.
- **Sem dependência nova**: `fetch` nativo e `expo-image` (já instalado) para a foto.
- **Acessibilidade**: resultado anunciado ao leitor de tela ("Produto encontrado: …. Nome e categoria preenchidos."), mensagens com `accessibilityLiveRegion`, teclado numérico e "Buscar" pela tecla de envio do teclado.

## 3. Execução e teste

```bash
npm start
```

A busca precisa de internet (não depende do back-end da etapa 5).

### Roteiro de teste

1. Início → **Novo item**. No topo, digite `7891000100103` e toque em **Buscar produto**: aparece "Leite Condensado Integral moça · Nestlé · 395 g · Laticínios" com a foto, e os campos **Nome** e **Categoria** são preenchidos.
2. Escolha a validade e salve: o item entra na lista (e rende +2 XP).
3. Teste `7894900011517` (refrigerante → Mercearia).
4. **Não encontrado**: `7896004000855` → aviso "Produto não encontrado… preencha manualmente".
5. **Código inválido**: `123` → erro no próprio campo, sem chamar a API.
6. **Sem internet**: ative o modo avião e busque → "Sem conexão com o Open Food Facts". O cadastro manual continua funcionando.
7. **Editar item**: a busca não aparece (é só para cadastro).

### Verificação feita nesta etapa

O cliente `open-food-facts.ts` foi executado no Node contra a API real: produto encontrado (dados e categoria corretos), produto inexistente (`null`), código inválido recusado e mapeamento de categorias testado com tags em inglês e português (`en:frozen-foods` → congelados, `en:dairies` → laticínios, `pt:Frango` → carnes, `en:fruits` → hortifruti, `pt:Bebida` → mercearia, desconhecida → outros). O app passa em `npx tsc --noEmit` e `npx expo export -p web`.

## 4. Limitações e próximos passos

- **Leitura pela câmera**: hoje o código é digitado. O próximo passo é usar `expo-camera` (que lê EAN-13) para escanear a embalagem e chamar a mesma função `buscarProdutoPorCodigo`.
- **Base colaborativa**: alguns produtos brasileiros faltam ou têm nome incompleto; o usuário corrige no formulário. O app poderia levar o usuário a contribuir com o produto no site.
- **Sem cache**: buscar o mesmo código duas vezes chama a API de novo. Um cache simples na tabela `configuracoes` (ou uma tabela `produtos`) evitaria isso e permitiria uso offline.
