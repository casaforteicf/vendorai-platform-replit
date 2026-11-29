import React from "react";

export function ProbabilityBar({ value }: { value: number }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-muted/40">
      <div className="h-full rounded-full bg-muted" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}
