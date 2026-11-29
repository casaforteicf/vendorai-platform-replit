import React from "react";
import { useDocumentationStudio } from "./DocumentationStudioContext";
import { disciplines } from "./documentationData";

export function DisciplineSidebar() {
  const { discipline, setDiscipline, setView, clearSelection } = useDocumentationStudio();

  return (
    <aside className="flex h-full flex-col border-r border-border bg-card p-4">
      <div className="mb-4">
        <p className="text-xs font-medium uppercase tracking-wide text-violet-600">Cadernos</p>
        <h3 className="mt-1 text-lg font-semibold text-foreground">Disciplinas</h3>
      </div>

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {disciplines.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setDiscipline(item.id);
              setView("overview");
              clearSelection();
            }}
            className={[
              "w-full rounded-2xl px-3 py-3 text-left transition",
              discipline === item.id ? "bg-muted text-white" : "text-muted-foreground hover:bg-violet-50 hover:text-violet-700",
            ].join(" ")}
          >
            <p className="text-sm font-semibold">{item.label}</p>
            <p className={["mt-1 line-clamp-2 text-xs", discipline === item.id ? "text-muted-foreground" : "text-muted-foreground"].join(" ")}>
              {item.description}
            </p>
          </button>
        ))}
      </div>
    </aside>
  );
}
