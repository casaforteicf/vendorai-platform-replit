import React from "react";
import { mockInventory } from "./migrationData";
import { severityClass, statusClass } from "./migrationUtils";

export function MockInventory() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Mock Inventory</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Arquivos com dados simulados</h2>

      <div className="mt-5 overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Módulo</th>
              <th className="px-4 py-3">Arquivo</th>
              <th className="px-4 py-3">Tipo</th>
              <th className="px-4 py-3">API substituta</th>
              <th className="px-4 py-3">Risco</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {mockInventory.map((mock) => (
              <tr key={mock.id}>
                <td className="px-4 py-4 font-medium text-foreground">{mock.module}</td>
                <td className="px-4 py-4 text-muted-foreground">{mock.file}</td>
                <td className="px-4 py-4 text-muted-foreground">{mock.mockType}</td>
                <td className="px-4 py-4 text-muted-foreground">{mock.replacementApi}</td>
                <td className="px-4 py-4"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${severityClass(mock.risk)}`}>{mock.risk}</span></td>
                <td className="px-4 py-4"><span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(mock.status)}`}>{mock.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
