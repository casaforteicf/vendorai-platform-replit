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
  const { isRightPanelOpen, setRightPanelOpen } = useStudio()
  return <div className="aq-work">
    <div className="aq-head">{header}{leftPanel}</div>
    <div className="aq-body">
      <div className="aq-canvas">{canvas}</div>
      {isRightPanelOpen && <aside className="aq-side">
        <button className="aq-close" type="button" onClick={()=>setRightPanelOpen(false)}>Fechar painel ×</button>
        {rightPanel}
      </aside>}
    </div>
    {bottomPanel}
  </div>
}
