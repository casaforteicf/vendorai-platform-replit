import React from "react";
import type { BudgetItem, BudgetViewMode } from "./budgetTypes";
import { money } from "./budgetUtils";

export function BudgetItemsTable({
  items,
  selectedItem,
  viewMode,
  onSelect,
  onDelete,
}: {
  items: BudgetItem[];
  selectedItem?: BudgetItem | null;
  viewMode: BudgetViewMode;
  onSelect: (item: BudgetItem) => void;
  onDelete: (id: string) => void;
}) {
  const visibleItems = viewMode === "client" ? items.filter((item) => item.visibleToClient) : items;

  return (
    <section className="aq-budget-items rounded-[34px] border border-[var(--arq-border)] bg-[var(--arq-card)] p-5 shadow-sm">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--arq-accent)]">Itens</p>
        <h2 className="mt-1 text-xl font-semibold text-[var(--arq-foreground)]">Itens do orçamento</h2>
      </div>

      <div className="mt-5 overflow-x-auto rounded-3xl border border-[var(--arq-border)]">
        <table className="w-full text-left text-sm">
          <thead className="bg-[var(--arq-card-soft)] text-xs uppercase tracking-wide text-[var(--arq-muted)]">
            <tr>
              <th scope="col" className="px-4 py-3">Item</th>
              <th scope="col" className="px-4 py-3">Qtd.</th>
              <th scope="col" className="px-4 py-3">Un.</th>
              <th scope="col" className="px-4 py-3">Material por unidade</th>
              <th scope="col" className="px-4 py-3">Mão de obra por unidade</th>
              <th scope="col" className="px-4 py-3">Total de material</th>
              <th scope="col" className="px-4 py-3">Total de mão de obra</th>
              <th scope="col" className="px-4 py-3">Total</th>
              <th scope="col" className="px-4 py-3">Fornecedor</th>
              <th scope="col" className="px-4 py-3">Ações</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[var(--arq-border)]">
            {visibleItems.map((item) => (
              <tr
                key={item.id}
                className={selectedItem?.id === item.id ? "bg-[var(--arq-card-soft)]" : "bg-[var(--arq-card)]"}
              >
                <td className="px-4 py-4">
                  <button type="button" onClick={() => onSelect(item)} className="text-left">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-[var(--arq-foreground)]">{item.item}</p>
                      {item.specificationOutdated ? (
                        <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-sm font-semibold text-amber-800 dark:text-amber-300">Revisar especificação</span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-[var(--arq-muted)]">{item.description || item.productName || item.materialName || "-"}</p>
                    {item.specificationOutdated ? (
                      <p className="mt-1 text-sm font-medium text-amber-700 dark:text-amber-300">
                        {item.specificationImpact === "removed" ? "Item removido do projeto." : item.specificationImpact === "quantity_changed" ? "Quantidade alterada no projeto." : "Geometria alterada no projeto."}
                        {item.specificationRevision ? ` Revisão ${item.specificationRevision}.` : ""}
                      </p>
                    ) : null}
                  </button>
                </td>
                <td data-label="Quantidade" className="px-4 py-4 text-[var(--arq-muted)]">{item.quantity} {!(Number.isFinite(item.quantity) && item.quantity > 0) && <strong className="text-red-700">Revisar quantidade</strong>}</td>
                <td data-label="Unidade" className="px-4 py-4 text-[var(--arq-muted)]">{item.unit}</td>
                <td data-label="Material por unidade" className="px-4 py-4 text-[var(--arq-muted)]">{money(item.materialValue)}</td>
                <td data-label="Mão de obra por unidade" className="px-4 py-4 text-[var(--arq-muted)]">{money(item.laborValue)}</td>
                <td data-label="Total de material" className="px-4 py-4 text-[var(--arq-muted)]">{money(item.totalMaterial)}</td>
                <td data-label="Total de mão de obra" className="px-4 py-4 text-[var(--arq-muted)]">{money(item.totalLabor)}</td>
                <td data-label="Total do item" className="px-4 py-4 font-semibold text-[var(--arq-foreground)]">{money(item.total)}</td>
                <td data-label="Fornecedor" className="px-4 py-4 text-[var(--arq-muted)]">{item.supplierName || item.manufacturerName || "-"}</td>
                <td className="px-4 py-4">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onSelect(item)}
                      className="rounded-full bg-muted/40 px-3 py-1 text-xs font-semibold text-[var(--arq-foreground)]"
                    >
                      editar
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700"
                    >
                      excluir
                    </button>
                  </div>
                </td>
              </tr>
            ))}

            {!visibleItems.length ? (
              <tr>
                <td colSpan={10} className="px-4 py-12 text-center text-sm text-[var(--arq-muted)]">
                  Nenhum item no orçamento. Importe as especificações ou adicione manualmente.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
