import React from "react";
import { approvals } from "./clientExperienceData";
import { approvalClass, currency, formatDate } from "./clientExperienceUtils";

export function ApprovalCenter() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Aprovações</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Itens aguardando decisão</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {approvals.map((approval) => (
          <article key={approval.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-foreground">{approval.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{approval.type}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${approvalClass(approval.status)}`}>{approval.status}</span>
            </div>

            <p className="mt-4 text-xs leading-5 text-muted-foreground">{approval.note}</p>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <Info label="Enviado" value={formatDate(approval.sentAt)} />
              <Info label="Prazo" value={formatDate(approval.dueAt)} />
              {approval.value ? <Info label="Valor" value={currency(approval.value)} /> : null}
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2">
              <button type="button" className="rounded-2xl bg-muted px-4 py-3 text-xs font-semibold text-white hover:bg-violet-700">Aprovar</button>
              <button type="button" className="rounded-2xl bg-muted/40 px-4 py-3 text-xs font-semibold text-foreground hover:bg-violet-50 hover:text-violet-700">Solicitar ajuste</button>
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
