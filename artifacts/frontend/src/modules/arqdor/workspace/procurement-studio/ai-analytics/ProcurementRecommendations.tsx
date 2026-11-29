import React from "react";
import { aiRecommendations } from "./procurementAnalyticsData";

export function ProcurementRecommendations() {
  return (
    <section className="rounded-[34px] border border-violet-100 bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">AI Procurement</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Recomendações</h2>

      <div className="mt-5 space-y-3">
        {aiRecommendations.map((item) => (
          <div key={item.title} className="rounded-3xl bg-muted/40 p-4">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-semibold text-foreground">{item.title}</p>
              <span className="rounded-full bg-card px-2.5 py-1 text-[11px] font-semibold text-violet-700">{item.impact}</span>
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">{item.description}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
