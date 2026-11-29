import React from "react";
import { realtimeEvents } from "./executiveData";
import { eventClass } from "./executiveUtils";

export function RealtimeMonitor() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Realtime</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Monitor em tempo real</h2>

      <div className="mt-5 space-y-3">
        {realtimeEvents.map((event) => (
          <article key={event.id} className="rounded-3xl bg-muted/40 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-foreground">{event.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{event.module} • {event.timestamp}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${eventClass(event.status)}`}>{event.status}</span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
