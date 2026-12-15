import {RoomView} from './StudioDrawing'
import React,{useState} from "react";
import {buildRectangularRoom,fromPreProjectRoom,type InteriorEnvironment,type LinkedRoom} from "./interior-environment";
type Room=LinkedRoom;
export function InteriorStartPanel({projectId,rooms,onStart,onImport}:{
  projectId:string|null;rooms:Room[];onStart:(environment:InteriorEnvironment)=>void;onImport:()=>void;
}){
  const [tab,setTab]=useState<"preproject"|"new-room"|"import">(rooms.length?"preproject":"new-room");
  const [room,setRoom]=useState(rooms[0]?.id??"");
  const [name,setName]=useState("Novo ambiente");
  const [dimensions, setDimensions] = useState(["4","3","2.7","0.14"]);
  const [w,d,h,t] = dimensions.map(Number);
  const [error,setError]=useState("");
  const selected=rooms.find(r=>r.id===room);
  const manual=tab==="preproject" && !!selected && !selected.walls?.length &&
    ![selected.widthM,selected.depthM,selected.heightM,selected.thicknessM].every(n=>typeof n==="number" && Number.isFinite(n) && n>0);
  const [measurements,measure]=useState(["","","",""]);
  function start(){
    try{
      if(tab==="preproject"){

        if(!selected||!projectId)throw Error("Selecione um ambiente vinculado ao Pré-Projeto.");
        const [widthM,depthM,heightM,thicknessM]=measurements.map(Number);
        onStart(fromPreProjectRoom(projectId,manual?{...selected,widthM,depthM,heightM,thicknessM}:selected));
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
    {preview?<><RoomView room={preview} items={[]}/><p>{w.toLocaleString("pt-BR")} × {d.toLocaleString("pt-BR")} m · {(w*d).toLocaleString("pt-BR",{maximumFractionDigits:2})} m² · Pé-direito {h.toLocaleString("pt-BR")} m</p></>:<p>Confira as medidas do ambiente.</p>}
  </div>}
  <section className="aq-form bg-card text-foreground" aria-label="Iniciar projeto de interiores">
    <h2 className="text-xl font-semibold">Configurar ambiente</h2>

    <div className="mt-4 aq-tabs" style={{gridTemplateColumns:"repeat(2,minmax(0,1fr))"}}>{([
      ["preproject","Pré-Projeto"],["new-room","Novo ambiente"]
    ] as const).map(([key,label])=><button type="button" key={key} aria-pressed={tab===key} onClick={()=>{setTab(key);setError("")}} className={`rounded-xl px-3 py-2 text-xs font-semibold ${tab===key?"bg-emerald-800 text-white":"bg-muted/40"}`}>{label}</button>)}</div>
    {tab==="preproject"&&<div className="mt-4 space-y-2">
      <label htmlFor="interior-room" className="text-xs font-medium">Ambiente do projeto</label>
      <select id="interior-room" className="w-full rounded-lg border p-2 text-sm" value={room} onChange={e=>{setRoom(e.target.value);measure(["","","",""]);setError("")}}>
        <option value="">Selecione</option>{rooms.map(r=><option key={r.id} value={r.id}>{r.nome||r.name||r.titulo||r.id}</option>)}
      </select>
      {rooms.length===0&&<p className="text-xs text-amber-700 dark:text-amber-300">Nenhum ambiente disponível. Use Novo ambiente ou importe um arquivo.</p>}
      {manual ? <>
        <p>Sem geometria completa. Para uma sala retangular, informe as medidas em metros. O vínculo com o pré-projeto será mantido.</p>
        <div className="grid grid-cols-2 gap-3">{["Largura","Profundidade","Pé-direito","Espessura da parede"].map((label,i)=>
          <label key={label}>{label} (m)<input className="mt-1 w-full rounded-lg border p-2" type="number" min="0.01" step="any" value={measurements[i]} onChange={e=>measure(measurements.map((v,j)=>j===i?e.target.value:v))}/></label>)}</div>
      </> : selected && <p>{selected.walls?.length ? "Usar paredes do ambiente selecionado." : "Criar sala retangular com as medidas do ambiente."}</p>}
    </div>}
    {tab==="new-room"&&<div className="mt-4 space-y-3">
      <label className="block text-xs">Nome do ambiente<input className="mt-1 w-full rounded-lg border p-2 text-sm" value={name} onChange={e=>setName(e.target.value)}/></label>
      <div className="grid grid-cols-2 gap-3">{["Largura (m)","Profundidade (m)","Pé-direito (m)","Parede (m)"].map((label,i)=>
        <label key={label}>{label}
          <input type="number" inputMode="decimal" min="0.01" step="0.01"
            className="w-full rounded-lg border" value={dimensions[i]}
            onChange={e=>{
              const value = e.currentTarget.value;
              setDimensions(previous => previous.map((v,j)=>i===j?value:v));
              setError("");
            }}/>
        </label>)}</div>
      <p className="text-xs text-muted-foreground">Quatro paredes, sem aberturas.</p>
    </div>}
    {tab==="import"&&<p className="mt-4 text-sm text-muted-foreground">Abre o painel de importação CAD disponível no Studio. Outros conversores continuam em desenvolvimento.</p>}
    {error&&<p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
    <button type="button" onClick={start} className="mt-5 w-full rounded-xl bg-emerald-800 px-4 py-3 text-sm font-semibold text-white">{tab==="import"?"Abrir importação":"Começar interiores"}</button>
  </section></div>;
}

