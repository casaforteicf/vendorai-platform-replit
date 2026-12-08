/**
 * Unidades legíveis para a compra do restaurante.
 *
 * O banco guarda a unidade BASE do insumo (g, ml, un) porque é ela que casa com
 * as fichas e o estoque. Na tela de compras, 1.558.936 g não se lê: vira
 * 1.558,94 kg. A conversão é só de APRESENTAÇÃO — a ordem continua sendo criada
 * na unidade base, que é o que o servidor valida.
 */

function numero(valor: number): string {
  return valor.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

/** g → kg e ml → L quando passa de 1.000; senão mantém a unidade base. */
export function formatarQuantidadeCompra(valor: number | null | undefined, unidade: string | null | undefined): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return "—";
  const base = (unidade ?? "").trim().toLowerCase();
  if (base === "g" && Math.abs(valor) >= 1000) return `${numero(valor / 1000)} kg`;
  if (base === "ml" && Math.abs(valor) >= 1000) return `${numero(valor / 1000)} L`;
  if (base === "kg") return `${numero(valor)} kg`;
  if (base === "l" || base === "litro") return `${numero(valor)} L`;
  return `${numero(valor)} ${unidade ?? ""}`.trim();
}

/**
 * Total de uma lista heterogênea (g + ml + un não se somam).
 * Devolve "x kg · y L · z un", só com as famílias presentes.
 */
export function totaisPorUnidade(itens: Array<{ valor: number; unidade: string | null | undefined }>): string {
  let gramas = 0;
  let mililitros = 0;
  let unidades = 0;
  let temPeso = false;
  let temVolume = false;
  let temUnidade = false;
  for (const item of itens) {
    if (!Number.isFinite(item.valor)) continue;
    const base = (item.unidade ?? "").trim().toLowerCase();
    if (base === "g" || base === "kg") {
      gramas += base === "kg" ? item.valor * 1000 : item.valor;
      temPeso = true;
    } else if (base === "ml" || base === "l" || base === "litro") {
      mililitros += base === "l" || base === "litro" ? item.valor * 1000 : item.valor;
      temVolume = true;
    } else {
      unidades += item.valor;
      temUnidade = true;
    }
  }
  const partes: string[] = [];
  if (temPeso) partes.push(formatarQuantidadeCompra(gramas, "g"));
  if (temVolume) partes.push(formatarQuantidadeCompra(mililitros, "ml"));
  if (temUnidade) partes.push(`${numero(unidades)} un`);
  return partes.length ? partes.join(" · ") : "—";
}
