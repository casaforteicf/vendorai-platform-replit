import React, { useMemo, useState } from "react";
import {
  DxfReferenceCanvas,
  isDxfReferencePayload,
} from "./DxfReferenceCanvas";
import { InteriorStartPanel } from "./InteriorStartPanel";
import { CabinetDraftPanel } from "./CabinetDraftPanel";
import { FurniturePlacementPanel } from "./FurniturePlacementPanel";
import { DesignHeader } from "./DesignHeader";
import { StudioProvider, useStudio } from "./StudioContext";
import { WorkspaceLayout } from "./WorkspaceLayout";
import { AIChatPanel } from "./AIChatPanel";
import { DxfReferencePanel } from "./DxfReferencePanel";
import {
  empty,
  RoomView,
  readDrawing,
  maxBytes,
  type Drawing,
} from "./StudioDrawing";

type DesignStudioProps = {
  arqState: any;
  onNavigate?: (module: string) => void;
};

function getProjects(arqState: any): any[] {
  const list =
    arqState?.projects || arqState?.projetos || arqState?.allProjects || [];
  return Array.isArray(list) ? list : [];
}

function getProject(arqState: any) {
  const projects = getProjects(arqState);
  return (
    arqState?.currentProject ||
    arqState?.selectedProject ||
    arqState?.project ||
    projects?.[0] ||
    null
  );
}

function getTitle(project: any) {
  return project?.titulo || project?.title || project?.name || "Projeto";
}

function getEnvironment(project: any) {
  const env = project?.ambientes?.[0];
  return env?.nome || env?.name || env?.titulo || "Ambiente principal";
}

function DesignStudioInner({ arqState, onNavigate }: DesignStudioProps) {
  const project = useMemo(() => getProject(arqState), [arqState]);
  const id = String(project?.id ?? "");
  const { setRightPanelOpen } = useStudio();
  const [draft, set] = useState(() => empty(id));
  const [dirty, mark] = useState(false);
  const [error, report] = useState("");
  const [cad, show] = useState(true);
  const { interior, items, layers, cabinet } = draft;
  const patch = (data: Partial<Drawing>) => {
    set((old) => ({ ...old, ...data }));
    mark(true);
    report("");
  };
  const discard = () =>
    !dirty ||
    window.confirm(
      "O desenho não é salvo no servidor. Já guardou sua cópia e deseja sair?",
    );
  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    const guard = (e: Event) => {
      if (!discard()) e.preventDefault();
    };
    window.addEventListener("arqdor:before-leave", guard);
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("arqdor:before-leave", guard);
    };
  }, [dirty]);
  function download() {
    try {
      const raw = JSON.stringify(draft),
        blob = new Blob([raw], { type: "application/json" });
      if (blob.size > maxBytes)
        throw Error("Arquivo acima de 16 MB. Reduza as referências DXF.");
      readDrawing(raw, id);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "Arqdor-" + (interior?.name || "desenho") + ".json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      report("Confira o arquivo na pasta de downloads antes de sair.");
    } catch (e) {
      report(e instanceof Error ? e.message : "Erro na exportação");
    }
  }
  async function openFile(file: File) {
    try {
      if (file.size > maxBytes) throw Error("Limite de 16 MB.");
      const value = readDrawing(await file.text(), id);
      if (!discard()) return;
      set(value);
      mark(false);
      report("Desenho aberto.");
    } catch (e) {
      report(e instanceof Error ? e.message : "Erro na leitura");
    }
  }
  const openCad = () => {
    show(true);
    setRightPanelOpen(true);
  };
  const btn =
    "rounded-lg bg-emerald-800 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-900";
  return (
    <div className="p-2">
      <div className="flex flex-wrap items-center gap-3 pb-3">
        <button type="button" className={btn} onClick={download}>
          Baixar desenho
        </button>
        <label className={btn + " cursor-pointer"}>
          Abrir desenho
          <input
            type="file"
            className="sr-only"
            accept=".json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void openFile(f);
            }}
          />
        </label>
        <button type="button" className={btn} onClick={openCad}>
          Importar DXF
        </button>
        <button
          type="button"
          className="underline"
          onClick={() => {
            if (discard()) {
              set(empty(id));
              mark(false);
              report("");
            }
          }}
        >
          Novo desenho
        </button>
        <span className="text-sm">
          Baixe o JSON editável antes de sair ou mudar de projeto. Sem
          sincronização automática.
        </span>
      </div>
      {error && (
        <p role="status" className="p-2 font-medium">
          {error}
        </p>
      )}
      <WorkspaceLayout
        header={
          <DesignHeader
            projectTitle={getTitle(project)}
            environmentName={interior?.name || getEnvironment(project)}
            versionLabel="Modelagem de interiores"
            onNextStep={() => {
              onNavigate?.("documentacao");
            }}
          />
        }
        leftPanel={
          <div className="flex flex-col gap-4 p-2">
            <button onClick={openCad}>DXF</button>
            <button
              onClick={() => {
                show(false);
                setRightPanelOpen(true);
              }}
            >
              IA
            </button>
            <button onClick={() => setRightPanelOpen(false)}>
              Fechar painel
            </button>
          </div>
        }
        canvas={
          <div className="grid gap-4">
            {layers.length > 0 && (
              <div className="h-96">
                <DxfReferenceCanvas
                  layers={layers}
                  onRemove={(id) =>
                    patch({ layers: layers.filter((l) => l.id !== id) })
                  }
                  onToggle={(id) =>
                    patch({
                      layers: layers.map((l) =>
                        l.id === id ? { ...l, visible: !l.visible } : l,
                      ),
                    })
                  }
                />
              </div>
            )}
            {interior ? (
              <>
                <RoomView room={interior} items={items} />
                <div className="grid gap-3 xl:grid-cols-2">
                  <FurniturePlacementPanel
                    environment={interior}
                    items={items}
                    change={(items) => patch({ items })}
                  />
                  <CabinetDraftPanel
                    environment={interior}
                    value={cabinet}
                    change={(cabinet) => patch({ cabinet })}
                  />
                </div>
              </>
            ) : (
              <InteriorStartPanel
                projectId={id || null}
                rooms={project?.ambientes ?? []}
                onStart={(interior) => patch({ interior })}
                onImport={openCad}
              />
            )}
          </div>
        }
        rightPanel={
          cad ? (
            <DxfReferencePanel
              onApply={(payload) => {
                if (
                  isDxfReferencePayload(payload) &&
                  payload.reference.entities.length
                )
                  patch({
                    layers: [
                      ...layers,
                      {
                        id: crypto.randomUUID(),
                        fileName: payload.fileName,
                        visible: true,
                        reference: payload.reference,
                      },
                    ],
                  });
              }}
            />
          ) : (
            <AIChatPanel
              projectTitle={getTitle(project)}
              environmentName={interior?.name || getEnvironment(project)}
              onClose={() => setRightPanelOpen(false)}
            />
          )
        }
        bottomPanel={
          <p className="p-2 text-sm">
            {items.length} móveis · {layers.length} referências DXF · Prévia
            para estudo
          </p>
        }
      />
    </div>
  );
}
export default function DesignStudio(props: DesignStudioProps) {
  return (
    <StudioProvider>
      <DesignStudioInner {...props} />
    </StudioProvider>
  );
}
