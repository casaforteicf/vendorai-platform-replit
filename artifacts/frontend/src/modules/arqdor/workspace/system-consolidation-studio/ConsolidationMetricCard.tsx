import React from "react";

export function ConsolidationMetricCard({ label, value, description }: { label: string; value: string; description: string }) {
  return (
    <div className="rounded-[28px] border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-semibold text-foreground">{value}</p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
    </div>
  );
}
