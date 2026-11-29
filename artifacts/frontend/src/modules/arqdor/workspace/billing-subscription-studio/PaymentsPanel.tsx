import React from "react";
import { payments } from "./billingData";
import { billingStatusClass, billingStatusLabel } from "./billingUtils";

export function PaymentsPanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Pagamentos</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Confirmações, métodos e pendências</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {payments.map((payment) => (
          <article key={payment.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-foreground">{payment.company}</p>
                <p className="mt-1 text-sm text-muted-foreground">{payment.method} • {payment.date}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${billingStatusClass(payment.status)}`}>
                {billingStatusLabel(payment.status)}
              </span>
            </div>

            <p className="mt-5 text-3xl font-semibold text-foreground">{payment.amount}</p>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">{payment.notes}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
