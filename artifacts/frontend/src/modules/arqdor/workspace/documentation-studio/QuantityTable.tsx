import React from "react";
import type { DocumentationDiscipline } from "./DocumentationStudioContext";

const rows = [
  { item: "Material principal", unit: "m²", qty: "0,00", confidence: "A validar" },
  { item: "Rodapé / acabamento", unit: "m", qty: "0,00", confidence: "A validar" },
  { item: "Peças / módulos", unit: "un", qty: "0", confidence: "A validar" },
];

export function QuantityTable({ discipline }: { discipline: DocumentationDiscipline }) {
  return (
    <div className="rounded-[32px] border border-border bg-card p-5 shadow-sm">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-violet-600">Quantitativos</p>
          <h3 className="mt-1 text-lg font-semibold text-foreground">{discipline}</h3>
        </div>
        <button type="button" className="rounded-2xl bg-muted px-4 py-2 text-sm font-semibold text-white hover:bg-violet-700">
          Recalcular
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Item</th>
              <th className="px-4 py-3">Unidade</th>
              <th className="px-4 py-3">Quantidade</th>
              <th className="px-4 py-3">Confiança</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.item}>
                <td className="px-4 py-4 font-medium text-foreground">{row.item}</td>
                <td className="px-4 py-4 text-muted-foreground">{row.unit}</td>
                <td className="px-4 py-4 text-muted-foreground">{row.qty}</td>
                <td className="px-4 py-4 text-amber-600 dark:text-amber-300">{row.confidence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
