import React, {useEffect,useState} from "react";
import {useAuth} from "@/contexts/AuthContext";
import {localDrawing,draftKey} from "../design-studio/localDrawing";
import {readDrawing} from "../design-studio/StudioDrawing";
import {drawingLines,type DrawingLine} from "./drawingLines";
import type {Budget} from "./budgetTypes";

type Props={projectId:string;budget:Budget|null;materials:{id:string;name:string}[];busy:boolean;reload:()=>Promise<unknown>};
export function DrawingImport(props:Props){
  const {user}=useAuth();
  const scope=draftKey(user?.tenantId,user?.id,props.projectId);
  if(!scope || (props.budget && (props.budget.projectId!==props.projectId ||
    (props.budget.tenantId && props.budget.tenantId!==user?.tenantId)))) return null;
  return <Preview key={JSON.stringify([scope,props.budget?.id])} {...props} scope={scope}/>;
}

function Preview({projectId,budget,materials,busy,reload,scope}:Props & {scope:string}){
  const [source,setSource]=useState<{roomId:string;revision:number;rows:DrawingLine[];name:string}>();
  const [chosen,choose]=useState<string[]>([]);
  const [names,assign]=useState<Record<string,string>>({});
  const [status,report]=useState("");
  const [posting,post]=useState(false);
  useEffect(()=>{
    let live=true;
    localDrawing(scope).then(saved=>{
      if(!saved||!live)return;
      const draft=readDrawing(saved.raw,projectId);
      if(!draft.interior)return;
      const rows=drawingLines(draft,projectId);
      setSource({roomId:draft.interior.roomId,name:draft.interior.name,revision:saved.revision,rows});
    }).catch(()=>{if(live) report("Não foi possível ler o desenho local. Confira a modelagem.")});
    return ()=>{live=false};
  },[scope,projectId]);
  if(!source)return status?<p role="status">{status}</p>:null;
  const locked=busy||posting||budget?.status!=="draft";
  const send=async()=>{
    if(locked||!budget||!chosen.length)return;
    post(true);report("");
    try{
      const current=await localDrawing(scope);
      if(current?.revision!==source.revision){report("O desenho mudou. Reabra o orçamento antes de continuar.");return;}
      const token=localStorage.getItem("vendorai_token");
      if(!token){report("Entre novamente para importar.");return;}
      const lines=source.rows.filter(l=>chosen.includes(l.key)).map(l=>({...l,materialName:names[l.key]?.trim()||null}));
      const response=await fetch("/api/arch/orcamento/"+encodeURIComponent(budget.id)+"/interiores",{
        method:"POST",headers:{"X-Arq-Scope":scope,"Content-Type":"application/json",Authorization:"Bearer "+token},
        signal:AbortSignal.timeout(30000),body:JSON.stringify({projectId,roomId:source.roomId,lines})
      });
      const result=await response.json().catch(()=>null);
      if(!response.ok||!Number.isInteger(result?.added)){
        report(result?.error||"Importação indisponível. Confira o orçamento antes de repetir.");return;
      }
      choose([]);
      report(result.added+" item(ns) adicionado(s). "+result.skipped+" já importado(s), inclusive excluídos. Revise medidas e preços manualmente.");
      await reload();
    }catch{report("Sem confirmação do servidor. Atualize o orçamento antes de repetir.")}
    finally{post(false)}
  };
  return <details className="rounded-2xl border border-emerald-700/30 p-4 print:hidden">
    <summary className="cursor-pointer text-lg font-semibold">Importar do desenho · {source.name} ({source.rows.length})</summary>
    <p className="my-3">Confira as medidas brutas. Os itens entram sem preço, ocultos do cliente. A repetição preserva as linhas anteriores. Confira possíveis sobreposições com especificações e geometria.</p>
    {!budget?<p>Crie o orçamento para importar.</p>:budget.status!=="draft"?<p>Disponível somente em rascunho.</p>:null}
    <datalist id="arq-material-options">{materials.map(m=><option key={m.id} value={m.name}/>)}</datalist>
    <div className="max-h-96 overflow-auto">{source.rows.map(line=><div key={line.key} className="flex flex-wrap items-center gap-3 border-b py-3">
      <label className="min-w-0 flex-1 basis-64"><input type="checkbox" checked={chosen.includes(line.key)} disabled={locked}
        onChange={e=>choose(e.target.checked?[...chosen,line.key]:chosen.filter(k=>k!==line.key))}/> <strong>{line.item} · {line.quantity.toLocaleString("pt-BR")} {line.unit}</strong>
        <span className="block text-sm">{line.description}</span></label>
      <input type="text" list="arq-material-options" maxLength={180} disabled={locked} className="w-full rounded-lg border bg-transparent p-2 sm:w-64"
        aria-label={"Material de "+line.item} placeholder="Material ou acabamento" value={names[line.key]??""}
        onChange={e=>assign({...names,[line.key]:e.target.value})}/>
    </div>)}</div>
    <button type="button" className="mt-3 rounded-lg bg-emerald-800 px-4 py-3 font-semibold text-white disabled:opacity-50"
      disabled={locked||!chosen.length||chosen.length>250} onClick={send}>{posting?"Importando…":"Importar selecionados ("+chosen.length+")"}</button>
    {chosen.length>250&&<p>Selecione até 250 itens por vez.</p>}<p role="status">{status}</p>
  </details>;
}
