/**
 * Limitador de requisições em memória (janela fixa por chave, ex.: IP).
 * Protege a criação de contas contra scripts que criem milhares de contas.
 *
 * - `maximo`: requisições por chave em cada janela;
 * - `maximoGlobal`: teto somando todas as chaves (protege mesmo com muitos IPs);
 * - `maximoChaves`: tamanho máximo do mapa; acima disso, descarta as chaves mais antigas.
 *
 * Em produção com várias instâncias ou atrás de um proxy, isso iria para o
 * proxy (ou um Redis), com o IP real lido de um cabeçalho confiável.
 */
export function criarLimitador({
  maximo,
  janelaMs,
  maximoGlobal = Infinity,
  maximoChaves = 10_000,
  agora = () => Date.now(),
}) {
  const janelas = new Map();
  let global = { inicio: -Infinity, total: 0 };

  return function permitir(chave) {
    const instante = agora();
    if (instante - global.inicio >= janelaMs) global = { inicio: instante, total: 0 };
    global.total += 1;
    if (global.total > maximoGlobal) return false;

    const atual = janelas.get(chave);
    if (!atual || instante - atual.inicio >= janelaMs) {
      janelas.delete(chave);
      janelas.set(chave, { inicio: instante, total: 1 });
      // O Map mantém a ordem de inserção: a primeira chave é a mais antiga.
      while (janelas.size > maximoChaves) janelas.delete(janelas.keys().next().value);
      return true;
    }
    atual.total += 1;
    return atual.total <= maximo;
  };
}
