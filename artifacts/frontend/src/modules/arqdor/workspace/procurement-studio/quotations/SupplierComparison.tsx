import React from "react";
import type { Quotation, QuoteCriteria } from "./quotationTypes";
import { currency, quoteScore } from "./quotationUtils";

export function SupplierComparison({ quotes, criteria }: { quotes: Quotation[]; criteria: QuoteCriteria }) {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Mapa comparativo</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Fornecedor × preço × prazo</h2>

      <div className="mt-5 overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Fornecedor</th>
              <th className="px-4 py-3">Preço</th>
              <th className="px-4 py-3">Prazo</th>
              <th className="px-4 py-3">Score</th>
              <th className="px-4 py-3">Ranking</th>
              <th className="px-4 py-3">Condição</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {quotes.map((quote) => (
              <tr key={quote.id}>
                <td className="px-4 py-4 font-medium text-foreground">{quote.supplier}</td>
                <td className="px-4 py-4 text-muted-foreground">{currency(quote.price)}</td>
                <td className="px-4 py-4 text-muted-foreground">{quote.leadTimeDays} dias</td>
                <td className="px-4 py-4 text-muted-foreground">{quote.score}%</td>
                <td className="px-4 py-4 font-semibold text-foreground">{quoteScore(quote, criteria)}%</td>
                <td className="px-4 py-4 text-muted-foreground">{quote.paymentTerms}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
