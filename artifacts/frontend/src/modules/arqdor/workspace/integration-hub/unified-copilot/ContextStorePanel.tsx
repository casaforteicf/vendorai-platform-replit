import React from "react";
import { contextItems } from "./copilotData";

export function ContextStorePanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Context Store</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Contexto global carregado</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-5">
        {contextItems.map((item) => (
          <article key={item.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <p className="text-base font-semibold text-foreground">{item.title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{item.module} • {item.entity}</p>
            <div className="mt-5">
              <div className="mb-1 flex justify-between text-xs">
                <span className="font-medium text-muted-foreground">Confiança</span>
                <span className="text-muted-foreground">{item.confidence}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted/40">
                <div className="h-full rounded-full bg-violet-600" style={{ width: `${item.confidence}%` }} />
              </div>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">{item.lastUpdated}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
