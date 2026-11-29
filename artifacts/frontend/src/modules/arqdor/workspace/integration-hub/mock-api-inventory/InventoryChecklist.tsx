import React from "react";
import { checklist } from "./mockApiInventoryData";

export function InventoryChecklist() {
  return (
    <section className="rounded-[34px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Checklist</p>
      <h2 className="mt-1 text-xl font-semibold text-foreground">Checklist antes da migração real</h2>

      <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {checklist.map((item) => (
          <label key={item.id} className="flex items-center gap-3 rounded-2xl bg-muted/40 px-4 py-3 text-sm text-foreground">
            <input type="checkbox" defaultChecked={item.checked} className="h-4 w-4 rounded border-border" />
            <span>
              <span className="font-semibold">{item.title}</span>
              <span className="ml-2 text-xs text-muted-foreground">{item.category} • {item.owner}</span>
            </span>
          </label>
        ))}
      </div>
    </section>
  );
}
