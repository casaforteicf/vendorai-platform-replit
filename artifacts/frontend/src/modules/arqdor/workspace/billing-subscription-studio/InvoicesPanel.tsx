import React from "react";
import { invoices } from "./billingData";
import { invoiceStatusClass, invoiceStatusLabel } from "./billingUtils";

export function InvoicesPanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Faturas</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Emissão, vencimento e status</h2>

      <div className="mt-5 overflow-hidden rounded-3xl border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Número</th>
              <th className="px-4 py-3">Empresa</th>
              <th className="px-4 py-3">Valor</th>
              <th className="px-4 py-3">Vencimento</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Descrição</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {invoices.map((invoice) => (
              <tr key={invoice.id}>
                <td className="px-4 py-4 font-medium text-foreground">{invoice.number}</td>
                <td className="px-4 py-4 text-muted-foreground">{invoice.company}</td>
                <td className="px-4 py-4 text-muted-foreground">{invoice.amount}</td>
                <td className="px-4 py-4 text-muted-foreground">{invoice.dueDate}</td>
                <td className="px-4 py-4">
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${invoiceStatusClass(invoice.status)}`}>
                    {invoiceStatusLabel(invoice.status)}
                  </span>
                </td>
                <td className="px-4 py-4 text-muted-foreground">{invoice.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
