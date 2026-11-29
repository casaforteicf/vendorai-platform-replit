import React from "react";
import { contentAssets } from "./launchData";
import { launchStatusClass, launchStatusLabel } from "./launchUtils";

export function ContentPlanPanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Conteúdo</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Assets de lançamento</h2>

      <div className="mt-5 overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Asset</th>
              <th className="px-4 py-3">Canal</th>
              <th className="px-4 py-3">Formato</th>
              <th className="px-4 py-3">Objetivo</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Dono</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {contentAssets.map((asset) => (
              <tr key={asset.id}>
                <td className="px-4 py-4 font-medium text-foreground">{asset.title}</td>
                <td className="px-4 py-4 text-muted-foreground">{asset.channel}</td>
                <td className="px-4 py-4 text-muted-foreground">{asset.format}</td>
                <td className="px-4 py-4 text-muted-foreground">{asset.objective}</td>
                <td className="px-4 py-4">
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${launchStatusClass(asset.status)}`}>
                    {launchStatusLabel(asset.status)}
                  </span>
                </td>
                <td className="px-4 py-4 text-muted-foreground">{asset.owner}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
