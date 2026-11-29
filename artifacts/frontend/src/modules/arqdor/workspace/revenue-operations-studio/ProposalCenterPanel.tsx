import React from "react";
import { proposals } from "./revenueData";
import { revenueStatusClass, revenueStatusLabel } from "./revenueUtils";

export function ProposalCenterPanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Propostas</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Propostas, implantação e bloqueios</h2>

      <div className="mt-5 overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Empresa</th>
              <th className="px-4 py-3">Pacote</th>
              <th className="px-4 py-3">MRR</th>
              <th className="px-4 py-3">Setup</th>
              <th className="px-4 py-3">Prazo</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Bloqueio</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {proposals.map((proposal) => (
              <tr key={proposal.id}>
                <td className="px-4 py-4 font-medium text-foreground">{proposal.company}</td>
                <td className="px-4 py-4 text-muted-foreground">{proposal.packageName}</td>
                <td className="px-4 py-4 text-muted-foreground">{proposal.mrr}</td>
                <td className="px-4 py-4 text-muted-foreground">{proposal.setup}</td>
                <td className="px-4 py-4 text-muted-foreground">{proposal.deadline}</td>
                <td className="px-4 py-4">
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${revenueStatusClass(proposal.status)}`}>
                    {revenueStatusLabel(proposal.status)}
                  </span>
                </td>
                <td className="px-4 py-4 text-muted-foreground">{proposal.blockers}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
