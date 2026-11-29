import React from "react";

export function ProcurementReports() {
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
      <section className="rounded-[34px] border border-border bg-card p-8 shadow-sm">
        <div className="mx-auto max-w-3xl rounded-3xl border border-border bg-card p-8">
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Relatório executivo</p>
          <h2 className="mt-2 text-3xl font-semibold text-foreground">Procurement Performance</h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Relatório consolidado de compras, economia, riscos, fornecedores, forecast, lead time e automações.
          </p>

          <div className="mt-8 grid grid-cols-2 gap-4">
            <Info label="Economia" value="R$ 18.420" />
            <Info label="Riscos" value="4" />
            <Info label="Fornecedores" value="4" />
            <Info label="Automações" value="4" />
          </div>
        </div>
      </section>

      <aside className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
        <p className="text-sm font-semibold text-foreground">Saídas</p>
        <div className="mt-5 space-y-3">
          {["Gerar PDF", "Enviar ao gestor", "Anexar ao projeto", "Criar reunião"].map((action) => (
            <button key={action} type="button" className="w-full rounded-2xl bg-muted/40 px-4 py-3 text-sm font-semibold text-foreground hover:bg-violet-50 hover:text-violet-700">
              {action}
            </button>
          ))}
        </div>
      </aside>
    </div>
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
