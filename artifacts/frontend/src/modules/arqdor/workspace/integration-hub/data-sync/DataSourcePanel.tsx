import React from "react";
import { dataSources } from "./dataSyncData";
import { statusClass } from "./dataSyncUtils";

export function DataSourcePanel() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Data Sources</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Fontes de dados</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {dataSources.map((source) => (
          <article key={source.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-foreground">{source.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{source.module}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(source.status)}`}>{source.status}</span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <Info label="Registros" value={String(source.records)} />
              <Info label="Modo" value={source.mode} />
              <Info label="Sync" value={source.lastSync} />
            </div>

            <p className="mt-4 rounded-2xl bg-muted/40 p-3 text-xs text-muted-foreground">{source.endpoint}</p>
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
