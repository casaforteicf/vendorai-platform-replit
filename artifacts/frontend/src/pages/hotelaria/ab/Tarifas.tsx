import {useState,useEffect} from "react";
import {abFetch,hojeISO,formatarMoeda} from "@/lib/ab/http";
import type {AbAuth} from "@/lib/ab/client";

type Rate={date:string;categoryId:string;ratePlanId:string;revision:number;locked:boolean;
 minRateCents:number;baseRateCents:number;maxRateCents:number;incrementalCostCents:number|null;channelFeeFraction:number|null};
type Month={rates:Rate[];days:{date:string;booked:number|null;forecast:number|null}[]};
const fields=["minRateCents","baseRateCents","maxRateCents","incrementalCostCents","channelFeeFraction"] as const;
const labels=["Mínimo R$","Diária R$","Máximo R$","Custo provisório R$","Taxas %"];
const button="rounded-md border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
export default function Tarifas({auth,version}:{auth:AbAuth;version:number}){
 const [open,toggle]=useState(false);
 const [month,setMonth]=useState(hojeISO().slice(0,7));
 const [cat,category]=useState("Apartamento");
 const [plan,setPlan]=useState("All Inclusive");
 const [data,load]=useState<Month>();
 const [selected,select]=useState<string[]>([]);
 const [reload,refresh]=useState(0);
 const [msg,notify]=useState("");
 const [saving,busy]=useState(false);
 const [target,goal]=useState(80);
 useEffect(()=>{
  if(!open)return;
  let live=true;
  load(undefined);select([]);notify("Carregando…");
  abFetch<Month>(auth,"/rms?month="+month).then(m=>{if(live){load(m);notify("")}}).catch(e=>{if(live)notify(e.message)});
  return ()=>{live=false};
 },[auth,version,month,open,reload]);
 const first=new Date(month+"-01T00:00Z");
 const count=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
 const dates=Array.from({length:count},(_,i)=>month+"-"+String(i+1).padStart(2,"0"));
 const rate=(date:string)=>data?.rates.find(r=>r.date===date&&r.categoryId===cat&&r.ratePlanId===plan.trim());
 const row=rate(selected[0]??"");
 const day=data?.days.find(d=>d.date===selected[0]);
 const gap=day?.booked!=null&&day.booked<=92&&day.date>=hojeISO()?Math.ceil(target*92/100-(day.forecast??day.booked)):0;
 const [variation,setVariation]=useState(5);
 const estimate=day?.forecast;
 const floor=row&&row.channelFeeFraction!=null&&row.incrementalCostCents!=null?Math.ceil(row.incrementalCostCents/(1-row.channelFeeFraction)):null;
 const locked=selected.some(d=>rate(d)?.locked);
 async function save(rows:unknown[]){
  busy(true);notify("Salvando…");
  try{await abFetch(auth,"/rms",{method:"PUT",body:JSON.stringify(rows)});refresh(v=>v+1)}
  catch(e){notify((e as Error).message)}finally{busy(false)}
 }
 function brief(path:string){
  if(!day||gap<=0)return;
  sessionStorage.setItem("rms:"+auth.tenantId,JSON.stringify({date:day.date,gap}));
  window.open(path+"?rms=1","_blank");
 }
 return <section className="rounded-xl border p-3 text-sm">
 <button type="button" className={button} onClick={()=>toggle(!open)} disabled={saving} aria-expanded={open}>Calendário tarifário · {open?"Recolher":"Abrir"}</button>
 {open&&<fieldset disabled={saving} className="mt-3 space-y-3 min-w-0">
 <p>Ocupação geral do A&amp;B · 92 UH · Tarifas internas por casal · HITS em consulta manual</p>
 <div className="flex flex-wrap items-end gap-2">
 <input type="month" aria-label="Mês" className={button} value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value)}}/>
 <select aria-label="Categoria" className={button} value={cat} onChange={e=>{category(e.target.value);select([])}}><option>Apartamento</option><option>Geodo</option></select>
 <label>Plano <input className={button} value={plan} maxLength={60} onChange={e=>{setPlan(e.target.value);select([])}}/></label>
 <label>Meta % <input className="w-16 border rounded p-2" type="number" min="1" max="100" value={target} onChange={e=>goal(Math.min(100,Math.max(1,+e.target.value)))}/></label>
 <button className={button} onClick={()=>refresh(v=>v+1)}>Atualizar</button></div>
 <p role="status">{msg}</p>
 {data&&<>
 <div className="overflow-x-auto"><div className="grid grid-cols-7 gap-1 min-w-[650px]">
 {["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"].map(d=><b key={d} className="text-center">{d}</b>)}
 {dates.map((d,i)=>{
 const r=rate(d),n=data.days.find(v=>v.date===d)?.booked;
 return <button key={d} type="button" aria-pressed={selected.includes(d)} style={{gridColumnStart:i===0?first.getUTCDay()+1:undefined}}
 className={"text-left rounded-md border p-2 text-xs "+(selected.includes(d)?"bg-sky-800 text-white":n!=null&&n<92*target/100?"bg-amber-500/10":"")}
 onClick={()=>select(old=>old.includes(d)?old.filter(x=>x!==d):[...old,d])}>
 <b>{i+1} {r?.locked?"· Travada":""}</b><br/>{n==null?"Sem UH":n>92?"Revisar UH":n+" / 92"}<br/>
 {r?formatarMoeda(r.baseRateCents/100):"Definir"}</button>})}</div></div>
 <div className="flex flex-wrap gap-2"><button className={button} onClick={()=>select(dates.filter(d=>d>=hojeISO()&&!rate(d)?.locked))}>Selecionar dias livres para edição</button>
 <button className={button} onClick={()=>select([])}>Limpar seleção</button></div>
 {selected.length>0&&<><p>{selected.length} data(s) · Referência {selected[0]} · {day?.forecast==null?"Sem previsão validável":"Projeção linear de "+day.forecast.toFixed(1)+" UH"}</p>
 {selected.length===1&&<button type="button" className={button} onClick={async()=>{
   try{const r=await abFetch<{preview:null|{date:string;booked:number}}>(auth,"/rms/hits?date="+selected[0]);
   notify(r.preview?"HITS · "+r.preview.date+" · "+r.preview.booked+" UH. A&B preservado.":"Credenciais HITS pendentes.")}
   catch(e){notify((e as Error).message)}
 }}>Conferir no HITS</button>}
 {locked?selected.length===1&&row?<button className={button} onClick={()=>save([{...row,locked:false}])}>Desbloquear diária</button>:<p>Retire as datas bloqueadas da seleção.</p>:
 <form key={selected.join()} className="flex flex-wrap gap-3 items-end" onSubmit={e=>{
 e.preventDefault();const form=new FormData(e.currentTarget);
 const values=Object.fromEntries(fields.map(k=>[k,form.get(k)===""?null:k==="channelFeeFraction"?Number(form.get(k))/100:Math.round(Number(form.get(k))*100)]));
 if(selected.length>1&&!confirm("Aplicar os mesmos valores e substituir os parâmetros das "+selected.length+" datas?"))return;
 void save(selected.map(date=>({...values,date,revision:rate(date)?.revision??0,categoryId:cat,ratePlanId:plan.trim(),costSource:values.incrementalCostCents===null?"missing":"provisional",locked:form.has("lock")})))
 }}>
 {fields.map((k,i)=><label key={k}>{labels[i]}<input type="number" className="block border p-2 rounded w-32" required={i<3} name={k} step=".01" min={i===4?0:.01} max={i===4?99:1000000} defaultValue={row?.[k]==null?"":Number((Number(row[k])*(i===4?100:.01)).toFixed(2))}/></label>)}
 <label><input type="checkbox" name="lock"/> Bloquear</label>
 <button className={button} disabled={!plan.trim()}>Salvar tarifas internas</button></form>}
 {row&&<p>{row.incrementalCostCents==null||row.channelFeeFraction==null?"Custo ou taxa pendente":"Contribuição provisória por UH "+formatarMoeda((row.baseRateCents*(1-row.channelFeeFraction)-row.incrementalCostCents)/100)}</p>}
 {row&&!locked&&selected.length===1&&floor!==null&&estimate!=null&&estimate<92&&day?.booked!=null&&day.booked<92&&<div className="flex flex-wrap items-center gap-2">
 <label>Simulação pela meta geral · ajuste % <input type="number" min="0" max="20" className="border rounded p-1 w-16" value={variation} onChange={e=>setVariation(Math.max(0,Math.min(20,+e.target.value)))}/></label>
 {floor>row.maxRateCents?"Piso acima do máximo":formatarMoeda(Math.max(floor,row.minRateCents,Math.min(row.maxRateCents,Math.round(row.baseRateCents*(1+Math.sign(estimate-92*target/100)*variation/100))))/100)} · Sem publicação
 </div>}
 {gap>0&&selected.length===1&&<div className="flex flex-wrap gap-2 items-center">Faltam {gap} UH para a meta geral
 <button className={button} onClick={()=>brief("/marketing/plano-de-midia")}>Preparar plano de mídia</button>
 <button className={button} onClick={()=>brief("/vendi/operacoes")}>Preparar missão Vendi</button></div>}</>}
 </>}</fieldset>}</section>
}
