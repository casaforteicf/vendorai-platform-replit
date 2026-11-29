import React from "react";
import { launchMetrics } from "./launchData";
import { launchStatusClass, launchStatusLabel } from "./launchUtils";

export function LaunchAnalyticsPanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Analytics</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Métricas de lançamento</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-5">
        {launchMetrics.map((metric) => (
          <article key={metric.id} className="rounded-[28px] border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-semibold text-foreground">{metric.label}</p>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${launchStatusClass(metric.status)}`}>
                {launchStatusLabel(metric.status)}
              </span>
            </div>

            <p className="mt-4 text-3xl font-semibold text-foreground">{metric.value}</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{metric.target}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
