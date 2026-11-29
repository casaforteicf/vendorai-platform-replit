import React from "react";
import { disciplines } from "./documentationData";
import { useDocumentationStudio } from "./DocumentationStudioContext";

type DocumentationHeaderProps = {
  projectTitle?: string;
  onBackToStudio?: () => void;
};

export function DocumentationHeader({ projectTitle = "Projeto", onBackToStudio }: DocumentationHeaderProps) {
  const { discipline, view, setView } = useDocumentationStudio();
  const current = disciplines.find((item) => item.id === discipline);

  return (
    <header className="flex flex-col gap-4 border-b border-border bg-card px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-violet-600">Documentation Studio</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{current?.label || "Documentação"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{projectTitle}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {[
          ["overview", "Visão"],
          ["plantas", "Plantas"],
          ["memorial", "Memorial"],
          ["quantitativos", "Quantitativos"],
          ["impressao", "Impressão"],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setView(key as any)}
            className={[
              "rounded-2xl px-4 py-2 text-sm font-semibold transition",
              view === key ? "bg-muted text-white" : "bg-muted/40 text-muted-foreground hover:bg-violet-50 hover:text-violet-700",
            ].join(" ")}
          >
            {label}
          </button>
        ))}

        <button
          type="button"
          onClick={onBackToStudio}
          className="rounded-2xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:border-violet-200 hover:text-violet-700"
        >
          Voltar ao Studio
        </button>
      </div>
    </header>
  );
}
