import React from "react";
import { useStudio } from "./StudioContext";

type WorkspaceLayoutProps = {
  header: React.ReactNode;
  leftPanel: React.ReactNode;
  canvas: React.ReactNode;
  rightPanel: React.ReactNode;
  bottomPanel: React.ReactNode;
};

export function WorkspaceLayout({
  header,
  leftPanel,
  canvas,
  rightPanel,
  bottomPanel,
}: WorkspaceLayoutProps) {
  const { isRightPanelOpen } = useStudio();

  return (
    <div className="flex h-full min-h-[720px] flex-col overflow-hidden rounded-[28px] border border-border bg-card shadow-sm">
      {header}

      <div className="grid min-h-0 flex-1 grid-cols-[76px_1fr] bg-background">
        <aside className="border-r border-border bg-card">{leftPanel}</aside>

        <main
          className={[
            "grid min-w-0 grid-rows-[1fr_auto]",
            isRightPanelOpen ? "grid-cols-1 lg:grid-cols-[1fr_340px]" : "grid-cols-[1fr_0px]",
          ].join(" ")}
        >
          <section className="min-w-0 overflow-auto p-4">{canvas}</section>

          <aside className="overflow-auto border-l border-border bg-card transition-all">
            {isRightPanelOpen ? rightPanel : null}
          </aside>

          <section className="col-span-full border-t border-border bg-card">
            {bottomPanel}
          </section>
        </main>
      </div>
    </div>
  );
}

