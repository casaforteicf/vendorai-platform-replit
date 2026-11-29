import React from "react";
import { healthChecks } from "./copilotData";
import { statusClass } from "./copilotUtils";

export function HealthMonitor() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Health Monitor</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Saúde dos serviços e integrações</h2>

      <div className="mt-5 overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Serviço</th>
              <th className="px-4 py-3">Módulo</th>
              <th className="px-4 py-3">Latência</th>
              <th className="px-4 py-3">Uptime</th>
              <th className="px-4 py-3">Último check</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {healthChecks.map((check) => (
              <tr key={check.id}>
                <td className="px-4 py-4 font-medium text-foreground">{check.service}</td>
                <td className="px-4 py-4 text-muted-foreground">{check.module}</td>
                <td className="px-4 py-4 text-muted-foreground">{check.latency}</td>
                <td className="px-4 py-4 text-muted-foreground">{check.uptime}</td>
                <td className="px-4 py-4 text-muted-foreground">{check.lastCheck}</td>
                <td className="px-4 py-4">
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(check.status)}`}>{check.status}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
