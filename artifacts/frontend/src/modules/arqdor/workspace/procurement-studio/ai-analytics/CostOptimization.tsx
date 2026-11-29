import React from "react";
import { costOptimizations } from "./procurementAnalyticsData";
import { currency } from "./procurementAnalyticsUtils";

export function CostOptimization() {
  const saving = costOptimizations.reduce((sum, item) => sum + item.saving, 0);

  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Otimização</p>
          <h2 className="mt-1 text-xl font-semibold text-foreground">Economias identificadas</h2>
        </div>
        <div className="rounded-2xl bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">{currency(saving)}</div>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-3">
        {costOptimizations.map((item) => (
          <article key={item.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <p className="text-base font-semibold text-foreground">{item.title}</p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Info label="Atual" value={currency(item.currentCost)} />
              <Info label="Otimizado" value={currency(item.optimizedCost)} />
              <Info label="Economia" value={currency(item.saving)} />
            </div>
            <button type="button" className="mt-5 rounded-2xl bg-muted px-4 py-3 text-sm font-semibold text-white hover:bg-violet-700">{item.action}</button>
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
