import React from "react";
import { governanceRules } from "./aiEnterpriseData";
import { governanceModeClass } from "./aiEnterpriseUtils";

export function AIGovernancePanel() {
  const riskClass = {
    baixo: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    medio: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
    alto: "bg-rose-50 text-rose-700",
  } as const;

  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Governança</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Regras de segurança, autonomia e aprovação</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {governanceRules.map((rule) => (
          <article key={rule.id} className="rounded-[28px] border border-border bg-card p-5 shadow-sm">
            <div className="flex flex-wrap gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${governanceModeClass(rule.mode)}`}>{rule.mode}</span>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${riskClass[rule.risk]}`}>risco {rule.risk}</span>
            </div>

            <p className="mt-4 text-base font-semibold text-foreground">{rule.title}</p>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{rule.description}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
