import React from "react";
import { handoffItems } from "./consolidationData";
import { statusClass, statusLabel } from "./consolidationUtils";

export function HandoffPanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Handoff</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Instruções para Replit, produto, backend, QA e comercial</h2>

      <div className="mt-5 overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Destino</th>
              <th className="px-4 py-3">Título</th>
              <th className="px-4 py-3">Instrução</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {handoffItems.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-4 font-medium text-foreground">{item.destination}</td>
                <td className="px-4 py-4 text-muted-foreground">{item.title}</td>
                <td className="px-4 py-4 text-muted-foreground">{item.instructions}</td>
                <td className="px-4 py-4">
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(item.status)}`}>
                    {statusLabel(item.status)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
