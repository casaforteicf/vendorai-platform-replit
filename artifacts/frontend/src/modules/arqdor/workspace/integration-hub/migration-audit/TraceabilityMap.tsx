import React from "react";
import { traceLinks } from "./migrationData";
import { statusClass } from "./migrationUtils";

export function TraceabilityMap() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Traceability Map</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Rastreabilidade entre entidades</h2>

      <div className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-5">
        {traceLinks.map((trace) => (
          <article key={trace.id} className="rounded-[30px] border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-foreground">{trace.entity}</p>
                <p className="mt-1 text-sm text-muted-foreground">{trace.traceId}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(trace.status)}`}>{trace.status}</span>
            </div>
            <p className="mt-4 text-xs leading-5 text-muted-foreground">{trace.origin} → {trace.destination}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
