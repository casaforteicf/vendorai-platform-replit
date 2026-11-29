import React from "react";
import { rollbackPlans } from "./migrationData";
import { statusClass } from "./migrationUtils";

export function RollbackCenter() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Rollback Center</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Planos de retorno seguro</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {rollbackPlans.map((plan) => (
          <article key={plan.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-foreground">{plan.module}</p>
                <p className="mt-1 text-sm text-muted-foreground">{plan.owner}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(plan.status)}`}>{plan.status}</span>
            </div>

            <div className="mt-5 grid gap-3">
              <Info label="Gatilho" value={plan.trigger} />
              <Info label="Ação" value={plan.action} />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-muted/40 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-semibold text-foreground">{value}</p>
    </div>
  );
}
