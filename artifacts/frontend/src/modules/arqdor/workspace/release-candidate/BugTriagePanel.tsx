import React from "react";
import { bugs } from "./releaseData";
import { severityClass } from "./releaseUtils";

export function BugTriagePanel() {
  const statusClass = {
    open: "bg-rose-50 text-rose-700",
    triage: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
    fixed: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    wontfix: "bg-muted/40 text-muted-foreground",
  } as const;

  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Bug Triage</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Riscos e ajustes antes do RC</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {bugs.map((bug) => (
          <article key={bug.id} className="rounded-[28px] border border-border bg-card p-5 shadow-sm">
            <div className="flex flex-wrap gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${severityClass(bug.severity)}`}>
                {bug.severity}
              </span>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass[bug.status]}`}>
                {bug.status}
              </span>
            </div>

            <p className="mt-4 text-base font-semibold text-foreground">{bug.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{bug.module}</p>
            <p className="mt-4 text-sm leading-6 text-muted-foreground">{bug.impact}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
