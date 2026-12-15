import { useAuth } from "@/contexts/AuthContext";
import { activeProject } from "../activeProject";
import { draftKey, localDrawing } from "./localDrawing";
import React, { useState } from "react";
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
  onOpenAssistant?: () => void;
  onNavigate?: (module: string) => void;
};

function getTitle(project: any) {
  return project?.titulo || project?.title || project?.name || "Projeto";
}

function getEnvironment(project: any) {
  const env = project?.ambientes?.[0];
  return env?.nome || env?.name || env?.titulo || "Ambiente principal";
}

function DesignStudioInner({ arqState, onNavigate, onOpenAssistant, scope }: DesignStudioProps & {scope:string}) {
  const project = activeProject(arqState);
  const id = String(project?.id ?? "");
  const { setRightPanelOpen } = useStudio();
  const [draft, set] = useState(() => empty(id));
  const [dirty, mark] = useState(false);
  const [error, report] = useState("");
  const [ready, readyNow] = useState(!scope);
  const [notice, notify] = useState("Sem projeto ativo. Baixe o desenho para guardá-lo.");
  const revision = React.useRef(0);
  const enabled = React.useRef(false);
  const queue = React.useRef(Promise.resolve());
  React.useEffect(() => {
    if (!scope) return;
    let live = true;
    localDrawing(scope).then(saved => {
      if (!live) return;
      if (saved) {
        set(readDrawing(saved.raw, id));
        revision.current = saved.revision;
      }
      enabled.current = true;
      notify(saved ? "Desenho recuperado deste navegador." : "Salvamento automático neste navegador.");
    }).catch(() => {
      if (live) notify("Não foi possível recuperar a cópia local. Baixe o desenho antes de sair.");
    }).finally(() => { if (live) readyNow(true); });
    return () => { live = false; };
  }, [scope,id]);
  React.useEffect(() => {
    if (!ready || !dirty || !enabled.current) return;
    let live = true;
    notify("Salvando neste navegador…");
    queue.current = queue.current.then(async () => {
      const raw = JSON.stringify(draft);
      if (new Blob([raw]).size > maxBytes) throw Error();
      readDrawing(raw,id);
      const saved = await localDrawing(scope,{revision:revision.current,raw});
      if (!saved) throw Error();
      revision.current = saved.revision;
      if (live) {
        mark(false);
        notify("Salvo neste navegador às " + new Date().toLocaleTimeString("pt-BR"));
      }
    }).catch((error) => {
      if (live) notify((error?.message === "Outra aba alterou o desenho." ? error.message : "Falha ao salvar localmente.") + " Baixe sua cópia antes de sair.");
    });
    return () => { live = false; };
  }, [draft,dirty,ready,scope,id]);
  const [available, setAvailable] = useState(false);
  React.useEffect(()=>{
    const token = localStorage.getItem("vendorai_token");
    if (!scope || !token) return;
    let live = true;
    fetch("/api/arq/projects/"+encodeURIComponent(id)+"/interior-drawing",{
      method:"HEAD",cache:"no-store",signal:AbortSignal.timeout(12000),
      headers:{"X-Arq-Scope":scope,Authorization:"Bearer "+token}
    }).then(response=>{
      if (live && response.ok && response.headers.get("X-Arq-Drawing")==="1") setAvailable(true);
    }).catch(()=>{ /* Local editing remains available offline. */ });
    return ()=>{live=false;};
  },[scope,id]);
  const [busy, setBusy] = useState(false);
  const [remote, setRemote] = useState<{revision:number;drawing:Drawing} | null>(null);
  const current = React.useRef(draft);
  current.current = draft;
  async function transfer(write:boolean) {
    if (!scope || busy) return;
    setBusy(true);
    report("");
    try {
      const token = localStorage.getItem("vendorai_token");
      if (!token) throw Error("Entre novamente para acessar o servidor.");
      const raw = JSON.stringify(draft);
      if (write) {
        if (new Blob([raw]).size > maxBytes) throw Error("Reduza as referências DXF antes de enviar.");
        readDrawing(raw,id);
      }
      const response = await fetch("/api/arq/projects/"+encodeURIComponent(id)+"/interior-drawing",{
        method:write?"PUT":"GET", cache:"no-store",
        headers:{"X-Arq-Scope":scope,Authorization:"Bearer "+token,"Content-Type":"application/json"},
        body:write?JSON.stringify({revision:remote?.revision ?? 0,raw}):undefined,
        signal:AbortSignal.timeout(30000)
      });
      if (response.status===503 || response.status===404) throw Error("Cópia remota indisponível para este projeto. Continue com a cópia local.");
      if (response.status===409) throw Error("Já existe outra versão. Baixe sua cópia local antes de abrir a do servidor.");
      if (response.status===413) throw Error("O servidor recusou o tamanho do desenho. Reduza as referências DXF.");
      if (!response.ok) throw Error();
      const result = await response.json();
      if (!Number.isSafeInteger(result.revision) || result.revision<0) throw Error();
      if (!write && result.revision===0) { report("Você ainda não tem uma cópia no servidor para este projeto."); return; }
      if (write && result.revision!==(remote?.revision ?? 0)+1) throw Error();
      const drawing = write ? draft : readDrawing(result.raw,id);
      if (!write && current.current !== draft) throw Error("O desenho mudou durante a consulta. Abra novamente.");
      if (!write && JSON.stringify(drawing)!==raw) {
        if (!window.confirm("Substituir o desenho local pela versão do servidor? Cancele e baixe uma cópia para manter os dois.")) return;
        set(drawing);
        mark(true);
      }
      setRemote({revision:result.revision,drawing:!write && JSON.stringify(drawing)===raw ? draft : drawing});
    } catch (e) {
      report(e instanceof Error && e.message && !e.name.includes("Timeout") && e.constructor===Error ? e.message : "Servidor indisponível. Confira a cópia local e tente novamente.");
    } finally { setBusy(false); }
  }
  const [largeText, setLargeText] = useState(() => {
    try { return localStorage.getItem("arqdor:studio:largeText") === "1"; }
    catch { return false; }
  });
  const [filesOpen,toggleFiles] = useState(false);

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
      if (!window.confirm("Substituir o desenho atual pelo arquivo? Baixe antes uma cópia se quiser manter os dois.")) return;
      set(value);
      mark(true);
      report("Desenho aberto.");
    } catch (e) {
      report(e instanceof Error ? e.message : "Erro na leitura");
    }
  }
  const openCad = () => {

    setRightPanelOpen(true);
  };
  if (!ready) return <p role="status">Recuperando desenho…</p>;
  const btn =
    "rounded-lg bg-emerald-800 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-900";
  return (
    <div className="aq-studio" data-large={largeText}><style>{`.aq-studio{height:100%;min-height:420px;display:flex;flex-direction:column;container-type:inline-size;--aq-size:16px;font:var(--aq-size)/1.5 Inter,system-ui,sans-serif}
.aq-studio .aq-actions,.aq-head,.aq-tools{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.aq-studio .aq-actions{padding:10px 16px;border-bottom:1px solid #90a69e40}
.aq-actions span{margin-left:auto;font-size:15px}
.aq-work,.aq-body,.aq-canvas,.aq-split,.aq-preview{min-width:0;min-height:0;display:flex;flex:1}
.aq-work,.aq-canvas,.aq-preview{flex-direction:column}
.aq-head{padding:0 16px;border-bottom:1px solid #90a69e40}
.aq-studio .aq-head header .truncate {font-size:16px}
.aq-studio .aq-head header .truncate:last-child {font-size:18px;font-weight:700}
.aq-studio .aq-head header button {white-space:nowrap}
.aq-head header{min-width:0;flex:1;padding:0;border:0;height:58px}
.aq-tools button,.aq-close,.aq-actions button,.aq-actions label,.aq-head button{display:inline-flex;align-items:center;justify-content:center;border-radius:8px;min-height:44px;font-size:16px;padding:7px 13px;cursor:pointer}
.aq-tools button,.aq-close,.aq-actions button:not(:nth-child(2)),.aq-actions label{background:transparent;color:inherit;border:1px solid #90a69e80}
.aq-studio button:hover,.aq-actions label:hover{box-shadow:0 0 0 2px #05966955}
.aq-body{position:relative;overflow:hidden}
.aq-canvas,.aq-side,.aq-form{overflow:auto}
.aq-side{width:340px;max-width:100%;border-left:1px solid #90a69e40;background:var(--card,white);padding:12px}
.aq-close{width:100%;margin-bottom:8px}
.aq-start{display:contents}.aq-split{grid-template-rows:minmax(0,1fr);display:grid;grid-template-columns:minmax(0,1fr) clamp(390px,31%,520px);align-items:stretch}
.aq-preview,.aq-center{background-color:#91bca70d;background-image:radial-gradient(#81988e40 1px,transparent 1px);background-size:20px 20px;padding:24px}
.aq-center{margin:auto;width:min(100%,580px)}
.aq-form{padding:clamp(18px,2cqw,32px);border-left:1px solid #90a69e40}
.aq-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;background:#78988c15;padding:4px;border-radius:10px}.aq-form .aq-tabs button{font-size:15px;padding:9px 2px;border-radius:7px}.aq-form input,.aq-form select{min-width:0;font-size:15px}
.aq-studio .aq-form h2{font-size:24px;line-height:1.25}
.aq-studio :is(.aq-form,.aq-preview,.aq-head,.aq-editor,.aq-side) :is(.text-xs,.text-sm,label,p){font-size:15px;line-height:1.5}
.aq-studio :is(.aq-form,.aq-preview,.aq-head,.aq-editor,.aq-side) :is(input:not([type=range]):not([type=checkbox]):not([type=radio]),select,button){font-size:var(--aq-size);line-height:1.4;min-height:42px}
.aq-studio .aq-form :is(input,select){min-width:0;max-width:100%}
.aq-preview{overflow:auto}
.aq-studio .aq-form button{white-space:normal}
@container(max-width:450px){.aq-form .grid-cols-2{grid-template-columns:1fr}.aq-tabs button{padding-inline:4px}}
.aq-preview .aq-view{display:flex;flex:1;flex-wrap:wrap;align-items:center;align-content:space-between;min-height:0;border:none;padding:0}
.aq-preview .aq-view svg{height:calc(100% - 62px);max-height:100%;min-height:190px;padding:3%;align-self:center}
.aq-preview p{margin:0 auto;padding:7px 14px;border-radius:8px;background:#05966915;font-weight:600}
.aq-studio input[type=range]{accent-color:#047857;max-width:32cqw}
.aq-studio .aq-bottom{border-top:1px solid #90a69e40;padding:7px 16px;font-size:15px}
.aq-editor>*{min-width:0}.aq-editor .aq-view svg{height:clamp(270px,44vh,640px)}.aq-editor{padding:16px;display:grid;gap:16px;grid-template-columns:minmax(0,1fr)}
@container(max-width:1190px){.aq-side{position:absolute;right:0;inset-block:0;z-index:4;box-shadow:-6px 0 20px #0002;background:Canvas;color:CanvasText}}
@container(max-width:820px){.aq-split{display:flex;flex-direction:column;flex:auto}.aq-form{order:-1;flex:none;overflow:visible}.aq-preview{min-height:340px;padding:12px}.aq-actions span{margin:0;width:100%}.aq-head header{flex-basis:100%;height:auto;min-height:48px}.aq-head{padding:6px 12px}.aq-studio .aq-actions{padding:8px 12px}.aq-studio .aq-actions>*:not(span),.aq-head button{font-size:15px;padding:5px 8px}.aq-preview .aq-view svg{height:230px}.aq-studio{min-height:550px}}
@container(max-width:530px){.aq-head header{flex-wrap:wrap;gap:8px}.aq-head header>div:first-child{width:100%}.aq-head header>div:last-child{flex:1}.aq-head header button{width:100%}.aq-head .aq-tools{width:100%}.aq-head .aq-tools button{width:100%}.aq-actions>*{flex:1 1 135px}}
.aq-studio .aq-files{display:none}
.aq-studio .aq-form>button{border-radius:8px}
.aq-studio .aq-form input{font-variant-numeric:tabular-nums}
.aq-studio .aq-form input:focus-visible,.aq-studio button:focus-visible,.aq-actions label:focus-within{outline:3px solid #10b981;outline-offset:2px}
@media(max-height:850px){
.aq-studio .aq-form{padding:14px 20px}
.aq-form .mt-4,.aq-form .mt-5{margin-top:9px}
.aq-form .space-y-3>:not([hidden])~:not([hidden]){margin-top:6px}
.aq-form .grid{row-gap:6px}
.aq-studio .aq-form>button{padding-block:8px}
.aq-studio .aq-actions{padding-block:6px}
.aq-studio .aq-form h2{font-size:22px}
}
@container(max-width:820px){
.aq-studio .aq-files{display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:16px;font-weight:600;border:1px solid #90a69e80;border-radius:8px;padding:6px 12px}
.aq-studio .aq-actions:not(.expanded)>:not(.aq-files):not(.aq-reading):not(span){display:none}
.aq-studio .aq-actions span{font-size:14px;flex:1 1 145px}
.aq-studio .aq-actions{max-height:28dvh;overflow:auto}
.aq-studio .aq-head header p{display:none}
.aq-studio .aq-bottom{display:none}
}
@container(max-width:530px){
.aq-studio .aq-head{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:6px 12px}
.aq-studio .aq-head header{display:contents}
.aq-studio .aq-head header>div:first-child{grid-column:1/-1;min-width:0}
.aq-studio .aq-head button{font-size:15px;padding-inline:5px}
.aq-studio .aq-form{padding:14px}
}
@container(min-width:375px) and (max-width:450px){.aq-studio .aq-form .grid-cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}}

.aq-studio[data-large=true]{--aq-size:19px}
.aq-studio .aq-actions .aq-reading{display:inline-flex;white-space:nowrap;font-weight:600}
.aq-studio .aq-reading[aria-pressed=true]{background:#065f46;color:white}
.aq-studio .aq-actions [role=status]{flex:1 1 220px;overflow-wrap:anywhere}
.aq-studio .aq-work{min-height:320px}
.aq-studio :is(.aq-actions,.aq-work) :is(.text-xs,.text-sm,button,label,input:not([type=range]),select,textarea,p,.truncate),
.aq-studio .aq-actions .aq-reading,.aq-studio .aq-head header .truncate{
  font-size:var(--aq-size);line-height:1.4
}
.aq-studio .aq-head header .truncate:last-child{font-size:calc(var(--aq-size) + 2px)}
.aq-studio .aq-form h2{font-size:calc(var(--aq-size) + 8px);letter-spacing:-.025em}
.aq-studio .aq-form label{font-weight:500}
.aq-studio .aq-form .grid label{display:flex;flex-direction:column;justify-content:space-between;gap:4px;min-width:0}
.aq-studio .aq-form :is(input,select){border:1px solid #80958d;min-height:46px;padding:8px 12px}
.aq-studio .aq-form>button{min-height:48px}
.aq-studio .aq-tabs button[aria-pressed=true]{background:#065f46;color:white}
.aq-studio .aq-preview p{text-align:center}
.aq-studio .aq-side,.aq-studio .aq-editor{overflow-wrap:anywhere}
.aq-studio[data-large=true] .aq-head header{height:auto;min-height:60px}
@container(max-width:820px){
  .aq-studio .aq-actions .aq-reading{display:inline-flex}
  .aq-studio .aq-actions [role=status]{flex-basis:100%;margin:0}
}
@container(max-width:390px){
  .aq-studio .aq-form .grid-cols-2{grid-template-columns:1fr}
  .aq-studio .aq-tabs{grid-template-columns:1fr!important}
  .aq-studio .aq-head button{white-space:normal}
  .aq-studio .aq-actions>*{flex:1 1 auto}
}
`}</style><div className={filesOpen?"aq-actions expanded":"aq-actions"}>
        <button type="button" className="aq-files" aria-expanded={filesOpen} onClick={()=>toggleFiles(!filesOpen)}>Arquivos {filesOpen?"−":"+"}</button>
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
          className=""
          onClick={() => {
            if (window.confirm("Substituir o desenho atual por um novo? Baixe antes uma cópia para manter o anterior.")) {
              set(empty(id));
              mark(true);
              report("");
            }
          }}
        >
          Novo desenho
        </button>
        {available && <>
          <button disabled={busy} type="button" onClick={()=>void transfer(true)}>Salvar no servidor</button>
          <button disabled={busy} type="button" onClick={()=>void transfer(false)}>Abrir do servidor</button>
        </>}
        <button type="button" className="aq-reading" aria-pressed={largeText}
          onClick={() => {
            setLargeText(!largeText);
            try { localStorage.setItem("arqdor:studio:largeText", largeText ? "0" : "1"); }
            catch { /* A preferência continua ativa nesta sessão. */ }
          }}>Texto maior</button>
        <span role="status" className="text-sm">
          {notice} {busy ? "Consultando servidor…" : remote ? ("Servidor · versão " + remote.revision + (remote.drawing === draft ? " · em dia" : " · alterações locais")) : available ? "Envio manual e privado." : ""}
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
              onNavigate?.("biblioteca");
            }}
          />
        }
        leftPanel={
          onOpenAssistant ? <div className="aq-tools"><button type="button" onClick={()=>{setRightPanelOpen(false);onOpenAssistant()}}>Abrir Vendi</button></div> : null
        }
        canvas={
          <div className={interior||layers.length?"aq-editor":"aq-start"}>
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
        }
        bottomPanel={
          <p className="aq-bottom">
            {items.length} móveis · {layers.length} referências DXF · Prévia
            para estudo
          </p>
        }
      />
    </div>
  );
}
export default function DesignStudio(props: DesignStudioProps) {
  const {user} = useAuth();
  const project = activeProject(props.arqState);
  const scope = draftKey(user?.tenantId,user?.id,project?.id);
  return (
    <StudioProvider key={JSON.stringify([scope,project?.id])}>
      <DesignStudioInner {...props} scope={scope} />
    </StudioProvider>
  );
}
