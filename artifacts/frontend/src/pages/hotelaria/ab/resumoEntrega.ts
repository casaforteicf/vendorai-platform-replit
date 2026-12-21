import type { OrdemCompraItem } from "@/lib/ab/client";

type Item = Pick<OrdemCompraItem, "quantidade" | "quantidadeRecebida" | "unidade">;
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 6 });

export function resumoEntrega(itens: readonly Item[]) {
  const totais = new Map<Item["unidade"], number>();
  let pendentes = 0;
  for (const item of itens) {
    const saldo = Number(item.quantidade) - Number(item.quantidadeRecebida);
    if (!(saldo > 0)) continue;
    pendentes++;
    totais.set(item.unidade, (totais.get(item.unidade) ?? 0) + saldo);
  }
  const quantidades = Array.from(totais, ([unidade, total]) => numero.format(total) + " " + unidade);
  return { pendentes, quantidades: quantidades.join(" · ") };
}
