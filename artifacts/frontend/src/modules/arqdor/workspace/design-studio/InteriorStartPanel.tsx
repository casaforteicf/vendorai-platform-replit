import {RoomView} from './StudioDrawing'
import React,{useState} from "react";
import {buildRectangularRoom,fromPreProjectRoom,type InteriorEnvironment} from "./interior-environment";
type Room={id:string;nome?:string;name?:string;titulo?:string};
export function InteriorStartPanel({projectId,rooms,onStart,onImport}:{
  projectId:string|null;rooms:Room[];onStart:(environment:InteriorEnvironment)=>void;onImport:()=>void;
}){
  const [tab,setTab]=useState<"preproject"|"new-room"|"import">(rooms.length?"preproject":"new-room");
  const [room,setRoom]=useState(rooms[0]?.id??"");
  const [name,setName]=useState("Novo ambiente");
  const [w,setW]=useState(4),[d,setD]=useState(3),[h,setH]=useState(2.7),[t,setT]=useState(0.14);
  const [error,setError]=useState("");
  function start(){
    try{
      if(tab==="preproject"){
        const selected=rooms.find(r=>r.id===room);
        if(!selected||!projectId)throw Error("Selecione um ambiente vinculado ao Pré-Projeto.");
        onStart(fromPreProjectRoom(projectId,selected));
      }else if(tab==="new-room")onStart(buildRectangularRoom({name,widthM:w,depthM:d,heightM:h,thicknessM:t,projectId}));
      else onImport();
      setError("");
    }catch(e){setError(e instanceof Error?e.message:String(e));}
  }
  let preview:InteriorEnvironment|null=null
  if(tab==="new-room"){
    try{preview=buildRectangularRoom({name:name.trim()||"Ambiente",widthM:w,depthM:d,heightM:h,thicknessM:t,projectId})}
    catch{preview=null}
  }
  return <div className={tab==="new-room"?"aq-split":"aq-center"}>
  {tab==="new-room"&&<div className="aq-preview">
    {preview?<><RoomView room={preview} items={[]}/><p>{w} × {d} m · {(w*d).toLocaleString("pt-BR",{maximumFractionDigits:2})} m² · Pé-direito {h} m</p></>:<p>Confira as medidas do ambiente.</p>}
  </div>}
  <section className="aq-form bg-card text-foreground" aria-label="Iniciar projeto de interiores">
    <h2 className="text-xl font-semibold">Configurar ambiente</h2>
    <p className="mt-2 text-sm text-muted-foreground">Defina as medidas ou use um ambiente do pré-projeto.</p>
    <div className="mt-4 aq-tabs" style={{gridTemplateColumns:"repeat(2,minmax(0,1fr))"}}>{([
      ["preproject","Pré-Projeto"],["new-room","Novo ambiente"]
    ] as const).map(([key,label])=><button type="button" key={key} onClick={()=>setTab(key)} className={`rounded-xl px-3 py-2 text-xs font-semibold ${tab===key?"bg-emerald-800 text-white":"bg-muted/40"}`}>{label}</button>)}</div>
    {tab==="preproject"&&<div className="mt-4 space-y-2">
      <label htmlFor="interior-room" className="text-xs font-medium">Ambiente do projeto</label>
      <select id="interior-room" className="w-full rounded-lg border p-2 text-sm" value={room} onChange={e=>setRoom(e.target.value)}>
        <option value="">Selecione</option>{rooms.map(r=><option key={r.id} value={r.id}>{r.nome||r.name||r.titulo||r.id}</option>)}
      </select>
      {rooms.length===0&&<p className="text-xs text-amber-700 dark:text-amber-300">Nenhum ambiente disponível. Use Novo ambiente ou importe um arquivo.</p>}
      <p className="text-xs text-muted-foreground">O vínculo ao ambiente é criado como rascunho. A geometria de paredes precisa ser conectada ao modelo arquitetônico do projeto.</p>
    </div>}
    {tab==="new-room"&&<div className="mt-4 space-y-3">
      <label className="block text-xs">Nome do ambiente<input className="mt-1 w-full rounded-lg border p-2 text-sm" value={name} onChange={e=>setName(e.target.value)}/></label>
      <div className="grid grid-cols-2 gap-3">{([
        ["Largura (m)",w,setW],["Profundidade (m)",d,setD],["Pé-direito (m)",h,setH],["Parede (m)",t,setT]
      ] as const).map(([label,value,setter])=><label key={label} className="text-xs">{label}<input type="number" min="0.01" step="0.01" className="mt-1 w-full rounded-lg border p-2 text-sm" value={value} onChange={e=>setter(Number(e.target.value))}/></label>)}</div>
      <p className="text-xs text-muted-foreground">Ambiente retangular com quatro paredes, sem aberturas.</p>
    </div>}
    {tab==="import"&&<p className="mt-4 text-sm text-muted-foreground">Abre o painel de importação CAD disponível no Studio. Outros conversores continuam em desenvolvimento.</p>}
    {error&&<p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
    <button type="button" onClick={start} className="mt-5 w-full rounded-xl bg-emerald-800 px-4 py-3 text-sm font-semibold text-white">{tab==="import"?"Abrir importação":"Começar interiores"}</button>
  </section></div>;
}

