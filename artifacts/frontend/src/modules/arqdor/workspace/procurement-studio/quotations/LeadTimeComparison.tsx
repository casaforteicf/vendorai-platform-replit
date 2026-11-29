import React from "react";
import type { Quotation } from "./quotationTypes";

export function LeadTimeComparison({ quotes }: { quotes: Quotation[] }) {
  const max = Math.max(...quotes.map((quote) => quote.leadTimeDays));

  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Prazos</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Lead time comparado</h2>

      <div className="mt-6 space-y-4">
        {quotes.map((quote) => (
          <div key={quote.id}>
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="font-semibold text-foreground">{quote.supplier}</span>
              <span className="text-muted-foreground">{quote.leadTimeDays} dias</span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-muted/40">
              <div className="h-full rounded-full bg-violet-600" style={{ width: `${(quote.leadTimeDays / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
