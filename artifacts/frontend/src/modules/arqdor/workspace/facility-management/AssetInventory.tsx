import React from "react";
import { assets } from "./facilityData";
import { formatDate, statusClass } from "./facilityUtils";

export function AssetInventory() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Inventário</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Ativos entregues</h2>

      <div className="mt-5 overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Ativo</th>
              <th className="px-4 py-3">Categoria</th>
              <th className="px-4 py-3">Local</th>
              <th className="px-4 py-3">Fornecedor</th>
              <th className="px-4 py-3">Instalação</th>
              <th className="px-4 py-3">Próx. manutenção</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {assets.map((asset) => (
              <tr key={asset.id}>
                <td className="px-4 py-4 font-medium text-foreground">{asset.name}</td>
                <td className="px-4 py-4 text-muted-foreground">{asset.category}</td>
                <td className="px-4 py-4 text-muted-foreground">{asset.location}</td>
                <td className="px-4 py-4 text-muted-foreground">{asset.supplier}</td>
                <td className="px-4 py-4 text-muted-foreground">{formatDate(asset.installDate)}</td>
                <td className="px-4 py-4 text-muted-foreground">{formatDate(asset.nextMaintenance)}</td>
                <td className="px-4 py-4"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(asset.status)}`}>{asset.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
