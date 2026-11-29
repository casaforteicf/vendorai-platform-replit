import React from "react";
import { useBudget } from "./BudgetContext";
import { calculateItemTotal, formatCurrency } from "./budgetData";
import { useBudgetEngine } from "./useBudgetEngine";

const statusLabel: Record<string, string> = {
  estimado: "Estimado",
  a_revisar: "A revisar",
  aprovado: "Aprovado",
  orcado: "Orçado",
};

export function BudgetItemsTable() {
  const { items, discipline } = useBudget();
  const { visibleItems } = useBudgetEngine(items, discipline);

  return (
    <div className="overflow-hidden rounded-[28px] border border-border bg-card shadow-sm">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="px-4 py-3">Item</th>
            <th className="px-4 py-3">Un.</th>
            <th className="px-4 py-3">Qtd.</th>
            <th className="px-4 py-3">Custo</th>
            <th className="px-4 py-3">Margem</th>
            <th className="px-4 py-3">Total</th>
            <th className="px-4 py-3">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {visibleItems.map((item) => (
            <tr key={item.id}>
              <td className="px-4 py-4">
                <p className="font-medium text-foreground">{item.title}</p>
                {item.description ? <p className="mt-1 text-xs text-muted-foreground">{item.description}</p> : null}
              </td>
              <td className="px-4 py-4 text-muted-foreground">{item.unit}</td>
              <td className="px-4 py-4 text-muted-foreground">{item.quantity}</td>
              <td className="px-4 py-4 text-muted-foreground">{formatCurrency(item.unitCost)}</td>
              <td className="px-4 py-4 text-muted-foreground">{item.marginPercent}%</td>
              <td className="px-4 py-4 font-semibold text-foreground">{formatCurrency(calculateItemTotal(item))}</td>
              <td className="px-4 py-4 text-muted-foreground">{statusLabel[item.status] || item.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
