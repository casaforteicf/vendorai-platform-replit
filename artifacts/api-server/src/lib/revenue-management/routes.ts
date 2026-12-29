import type { IRouter } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";
import { tenantEscritaAb, withTenantTx } from "../ab/escopo.js";
import { usaOcupacaoDoDia } from "../ab/ocupacao-aj.js";
import { readRevenueOccupancy } from "./occupancy.js";
import { forecastPickup } from "./forecast.js";
import { tariffReadiness } from "./calendar.js";

const cents=z.number().int().positive().max(100000000);
const change=z.object({
 date:z.iso.date(),categoryId:z.enum(["Apartamento","Geodo"]),ratePlanId:z.string().trim().min(1).max(60),
 revision:z.number().int().nonnegative(),baseRateCents:cents,minRateCents:cents,maxRateCents:cents,
 incrementalCostCents:cents.nullable(),costSource:z.enum(["missing","provisional"]),
 channelFeeFraction:z.number().min(0).max(.99).nullable(),locked:z.boolean()
});
const path="/tenants/:tenantId/ab/rms";
export function mountRevenue(router:IRouter){
 router.get(path,async(req,res)=>{
  const id=tenantEscritaAb(req);
  if(!id)return res.sendStatus(403);
  const month=String(req.query.month);
  const from=month+"-01";
  if(!z.iso.date().safeParse(from).success || !/^20\d\d-\d\d$/.test(month))return res.sendStatus(400);
  const end=new Date(from);
  end.setUTCMonth(end.getUTCMonth()+1,0);
  const to=end.toISOString().slice(0,10);
  try{
   const result=await withTenantTx(id,async tx=>{
    if(!usaOcupacaoDoDia(tx,id))return null;
    const rates=await tx.execute(sql`select distinct on(stay,category,plan) payload,revision from rms_tariff where tenant_id=${id} and stay between ${from} and ${to} order by stay,category,plan,revision desc`);
    const history=await tx.execute(sql`select stay::text as day,observed,booked from rms_history where tenant_id=${id} and stay between ${from} and ${to} and observed>=now()-interval '14 days' order by observed`);
    return {rates:rates.rows,history:history.rows};
   });
   if(!result)return res.sendStatus(403);
   const days=await readRevenueOccupancy(id,from,to);
   const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
   return res.json({rates:result.rates.map(r=>({...change.parse({...r.payload as object,revision:r.revision})})),
    days:days.map(day=>{
     const samples=result.history.filter(h=>h.day===day.date).map(h=>({capturedAt:new Date(String(h.observed)).toISOString(),booked:Number(h.booked)}));
     const lead=(Date.parse(day.date)-Date.parse(today))/86400000;
     const last=samples.at(-1);
     const usable=last && last.booked===day.booked && lead>=0 && samples.every(s=>s.booked<=92) &&
      Date.now()-Date.parse(last.capturedAt)<86400000 && Date.parse(last.capturedAt)-Date.parse(samples[0]!.capturedAt)>=86400000;
     const forecast=usable?forecastPickup(92,lead,samples):null;
     return {...day,forecast:forecast?.status==="baseline"?forecast.forecast:null};
    })});
  }catch{return res.status(503).json({error:"Calendário indisponível. Verifique a migração RMS."})}
 });
 router.get(path+"/hits",async(req,res)=>{
  const id=tenantEscritaAb(req);
  if(!id||!await withTenantTx(id,async tx=>usaOcupacaoDoDia(tx,id)))return res.sendStatus(403);
  const date=z.iso.date().safeParse(req.query.date);
  if(!date.success)return res.sendStatus(400);
  try{return res.json({preview:await hitsPreview(date.data)})}
  catch{return res.status(502).json({error:"Falha na consulta HITS. Verifique a autorização e o hotel."})}
 });
 router.put(path,async(req,res)=>{
  const id=tenantEscritaAb(req);
  if(!id)return res.sendStatus(403);
  const parsed=z.array(change).min(1).max(31).safeParse(req.body);
  if(!parsed.success)return res.sendStatus(400);
  try{
   for(const r of parsed.data){
    tariffReadiness({...r,channelFeeFraction:r.channelFeeFraction??0});
   }
  }catch{return res.status(400).json({error:"Confira mínimo, base, máximo e custo."})}
  try{
   await withTenantTx(id,async tx=>{
    if(!usaOcupacaoDoDia(tx,id))throw Error("denied");
    for(const r of parsed.data){
     const prev=(await tx.execute(sql`select revision,payload from rms_tariff where tenant_id=${id} and stay=${r.date} and category=${r.categoryId} and plan=${r.ratePlanId} order by revision desc limit 1`)).rows[0];
     if((prev?.revision??0)!==r.revision)throw Error("conflict");
     if(prev && (prev.payload as {locked:boolean}).locked && (r.locked || JSON.stringify(change.parse({...prev.payload as object,revision:r.revision,locked:false}))!==JSON.stringify(r)))throw Error("locked");
     await tx.execute(sql`insert into rms_tariff(tenant_id,stay,category,plan,revision,payload,author_id) values(${id},${r.date},${r.categoryId},${r.ratePlanId},${r.revision+1},${JSON.stringify(r)}::jsonb,${req.user!.sub})`);
    }
   });
   return res.json({saved:parsed.data.length});
  }catch(e){if(e instanceof Error&&e.message==="denied")return res.sendStatus(403);
   return res.status(409).json({error:"Lote não salvo. Confira bloqueios e atualize o calendário antes de repetir."})}
 });
}

import { hitsPreview } from "./hits.js";
