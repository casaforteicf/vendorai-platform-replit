import React from "react";
import { inventoryItems } from "./receivingData";
import { currency, inventoryClass } from "./receivingUtils";

export function InventoryPanel() {
  const total = inventoryItems.reduce((sum, item) => sum + item.value, 0);

  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Estoque</p>
          <h2 className="mt-1 text-xl font-semibold text-foreground">Itens recebidos e reservados</h2>
        </div>
        <div className="rounded-2xl bg-muted px-4 py-2 text-sm font-semibold text-white">{currency(total)}</div>
      </div>

      <div className="overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Item</th>
              <th className="px-4 py-3">SKU</th>
              <th className="px-4 py-3">Qtd.</th>
              <th className="px-4 py-3">Local</th>
              <th className="px-4 py-3">Reservado</th>
              <th className="px-4 py-3">Valor</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {inventoryItems.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-4 font-medium text-foreground">{item.name}</td>
                <td className="px-4 py-4 text-muted-foreground">{item.sku}</td>
                <td className="px-4 py-4 text-muted-foreground">{item.quantity} {item.unit}</td>
                <td className="px-4 py-4 text-muted-foreground">{item.location}</td>
                <td className="px-4 py-4 text-muted-foreground">{item.reservedFor}</td>
                <td className="px-4 py-4 text-muted-foreground">{currency(item.value)}</td>
                <td className="px-4 py-4">
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${inventoryClass(item.status)}`}>{item.status}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
