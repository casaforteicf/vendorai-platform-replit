import React from "react";
import { suppliers } from "./productionData";

export function SupplierProductionPanel() {
  const statusClass = {
    apto: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    atencao: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
    bloqueado: "bg-rose-50 text-rose-700",
  } as const;

  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Fornecedores</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Performance de produção</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {suppliers.map((supplier) => (
          <article key={supplier.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-foreground">{supplier.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{supplier.discipline}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass[supplier.status]}`}>
                {supplier.status}
              </span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">Score</p>
                <p className="mt-1 font-semibold text-foreground">{supplier.score}%</p>
              </div>
              <div className="rounded-2xl bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">OPs</p>
                <p className="mt-1 font-semibold text-foreground">{supplier.activeOrders}</p>
              </div>
            </div>

            <div className="mt-4 rounded-2xl bg-muted/40 p-3">
              <p className="text-xs text-muted-foreground">Atraso médio</p>
              <p className="mt-1 font-semibold text-foreground">{supplier.avgDelay}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
