import React from "react";
import type { CommercialFlowStage } from "./commercialFlowHandoff";
import { ReadingToggle } from "./CommercialLayout";

type Props = {
  current: CommercialFlowStage;
  onNavigate?: (module: string) => void;
  projectReady?: boolean;
  specificationReady?: boolean;
  budgetReady?: boolean;
};

const steps = [
  { id: "project", label: "Projeto", module: "projeto" },
  { id: "render", label: "Galeria de renders", module: "real-render-gallery" },
  { id: "specification", label: "Especificações", module: "real-specification" },
  { id: "budget", label: "Orçamento", module: "real-budget" },
];

export function ProjectCommercialFlowBar({ current, onNavigate }: Props) {
  return (
    <nav aria-label="Fluxo comercial do projeto" className="aq-steps rounded-2xl border border-[var(--arq-border)] bg-[var(--arq-card)] p-2 shadow-sm print:hidden">
      {steps.map(step => (
        <button key={step.id} type="button" aria-current={step.id === current ? "step" : undefined}
          disabled={!onNavigate || step.id === current}
          onClick={() => onNavigate?.(step.module)}
          className="bg-[var(--arq-card-soft)] text-[var(--arq-foreground)] hover:ring-1 hover:ring-emerald-500">
          {step.label}
        </button>
      ))}
      <ReadingToggle />
    </nav>
  );
}
