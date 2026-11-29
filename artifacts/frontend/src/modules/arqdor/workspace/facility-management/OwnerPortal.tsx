import React from "react";

export function OwnerPortal() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-8 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Portal do proprietário</p>
      <h2 className="mt-2 text-3xl font-semibold text-foreground">Entrega e pós-obra</h2>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-muted-foreground">
        Portal para o proprietário acessar manual digital, garantias, documentos, chamados, agenda preventiva e histórico de manutenção.
      </p>

      <div className="mt-8 grid gap-4 md:grid-cols-4">
        {["Manual", "Garantias", "Chamados", "Manutenção"].map((item, index) => (
          <div key={item} className={["rounded-3xl p-5", index === 0 ? "bg-muted text-white" : "bg-muted/40 text-foreground"].join(" ")}>
            <p className="text-sm font-semibold">{item}</p>
            <p className={["mt-2 text-xs leading-5", index === 0 ? "text-muted-foreground" : "text-muted-foreground"].join(" ")}>
              Acesso direto pelo proprietário.
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
