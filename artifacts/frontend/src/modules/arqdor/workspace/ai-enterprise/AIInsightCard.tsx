import React from "react";
import type { AIInsight } from "./aiEnterpriseTypes";

export function AIInsightCard({ insight }: { insight: AIInsight }) {
  const severityClass = {
    low: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    medium: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
    high: "bg-rose-50 text-rose-700",
  } as const;

  return (
    <article className="rounded-[28px] border border-border bg-card p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-base font-semibold text-foreground">{insight.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{insight.module}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${severityClass[insight.severity]}`}>
          {insight.impact}
        </span>
      </div>

      <p className="mt-4 text-sm leading-6 text-muted-foreground">{insight.description}</p>

      <div className="mt-4 rounded-3xl bg-violet-50 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Recomendação</p>
        <p className="mt-1 text-sm leading-6 text-violet-900">{insight.recommendation}</p>
      </div>
    </article>
  );
}
