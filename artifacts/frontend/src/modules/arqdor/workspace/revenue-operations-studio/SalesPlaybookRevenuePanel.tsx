import React from "react";
import { playbook } from "./revenueData";

export function SalesPlaybookRevenuePanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Playbook</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Scripts de conversão e expansão</h2>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        {playbook.map((item) => (
          <article key={item.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <p className="text-lg font-semibold text-foreground">{item.title}</p>

            <Block label="Contexto" value={item.context} />
            <Block label="Mensagem" value={item.message} />
            <Block label="Prova" value={item.proof} />
            <Block label="Fechamento" value={item.close} />
          </article>
        ))}
      </div>
    </section>
  );
}

function Block({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-4 rounded-3xl bg-muted/40 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm leading-6 text-foreground">{value}</p>
    </div>
  );
}
