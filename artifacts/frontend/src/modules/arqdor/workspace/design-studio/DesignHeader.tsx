import React from "react";

type DesignHeaderProps = {
  projectTitle?: string;
  environmentName?: string;
  versionLabel?: string;
  onNextStep?: () => void;
};

export function DesignHeader({
  projectTitle = "Projeto",
  environmentName = "Ambiente",
  versionLabel = "Versão atual",
  onNextStep,
}: DesignHeaderProps) {
  return (
    <header className="flex h-16 items-center justify-between border-b border-border bg-card px-5">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="truncate">{projectTitle}</span>
          <span>/</span>
          <span className="truncate font-medium text-foreground">{environmentName}</span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{versionLabel}</p>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          className="rounded-2xl border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition hover:border-violet-200 hover:text-violet-700"
        >
          Comparar
        </button>
        <button
          type="button"
          onClick={onNextStep}
          className="rounded-2xl bg-muted px-4 py-2 text-sm font-semibold text-white transition hover:bg-violet-700"
        >
          ✨ Próxima etapa
        </button>
      </div>
    </header>
  );
}
