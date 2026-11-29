import type { HTMLAttributes, ReactNode } from "react";

export function ArqCard({
  children,
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  return (
    <div
      {...props}
      className={["rounded-[28px] border border-border bg-card shadow-sm", className].join(" ")}
    >
      {children}
    </div>
  );
}
