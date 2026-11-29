import React from "react";
import { aiActions } from "./aiEnterpriseData";
import { actionStatusClass, priorityClass } from "./aiEnterpriseUtils";

export function AIActionQueue() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Fila de ações</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Ações sugeridas pela IA</h2>

      <div className="mt-5 space-y-3">
        {aiActions.map((action) => (
          <article key={action.id} className="rounded-[28px] border border-border bg-card p-5 shadow-sm">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
              <div>
                <p className="text-base font-semibold text-foreground">{action.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{action.module} • {action.owner}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${priorityClass(action.priority)}`}>
                  {action.priority}
                </span>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${actionStatusClass(action.status)}`}>
                  {action.status}
                </span>
              </div>
            </div>

            <p className="mt-4 text-sm leading-6 text-muted-foreground">{action.description}</p>
            <p className="mt-3 text-sm font-semibold text-violet-700">{action.impact}</p>

            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="rounded-2xl bg-muted px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700">
                Aprovar
              </button>
              <button type="button" className="rounded-2xl bg-muted/40 px-4 py-2 text-xs font-semibold text-foreground hover:bg-violet-50 hover:text-violet-700">
                Ajustar
              </button>
              <button type="button" className="rounded-2xl bg-muted/40 px-4 py-2 text-xs font-semibold text-foreground hover:bg-rose-50 hover:text-rose-700">
                Ignorar
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
