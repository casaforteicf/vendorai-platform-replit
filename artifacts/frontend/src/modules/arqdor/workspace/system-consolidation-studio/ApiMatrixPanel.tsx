import React from "react";
import { apiEndpoints } from "./consolidationData";
import { statusClass, statusLabel } from "./consolidationUtils";

export function ApiMatrixPanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">API Matrix</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Endpoints existentes e uso alvo</h2>

      <div className="mt-5 overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Endpoint</th>
              <th className="px-4 py-3">Método</th>
              <th className="px-4 py-3">Módulo</th>
              <th className="px-4 py-3">Uso atual</th>
              <th className="px-4 py-3">Uso alvo</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {apiEndpoints.map((api) => (
              <tr key={api.id}>
                <td className="px-4 py-4 font-mono text-xs text-foreground">{api.endpoint}</td>
                <td className="px-4 py-4 text-muted-foreground">{api.method}</td>
                <td className="px-4 py-4 text-muted-foreground">{api.module}</td>
                <td className="px-4 py-4 text-muted-foreground">{api.currentUsage}</td>
                <td className="px-4 py-4 text-muted-foreground">{api.targetUsage}</td>
                <td className="px-4 py-4">
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(api.status)}`}>
                    {statusLabel(api.status)}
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
