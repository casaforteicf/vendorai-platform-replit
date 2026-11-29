import React from "react";
import { integrationEvents } from "./integrationData";
import { eventClass } from "./integrationUtils";

export function IntegrationTimeline() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Timeline de integração</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Eventos do fluxo</h2>

      <div className="mt-5 space-y-4">
        {integrationEvents.map((event, index) => (
          <div key={event.id} className="flex gap-4">
            <div className="flex flex-col items-center">
              <span className="h-3 w-3 rounded-full bg-violet-600" />
              {index < integrationEvents.length - 1 ? <span className="mt-2 h-full min-h-[52px] w-px bg-muted/60" /> : null}
            </div>

            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-foreground">{event.title}</p>
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${eventClass(event.type)}`}>{event.type}</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{event.description}</p>
              <p className="mt-1 text-xs text-muted-foreground">{event.module} • {event.timestamp}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
