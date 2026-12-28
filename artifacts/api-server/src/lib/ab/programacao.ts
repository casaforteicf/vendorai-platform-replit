import {z} from "zod/v4";
const texto=z.string().trim().max(500);
const nome=texto.min(1);
const positivo=z.number().finite().min(0).max(1000000);
const dia=z.number().int().min(1).max(7);
const dias=z.array(dia).min(1).max(7).refine(x=>new Set(x).size===x.length);
const grupo=z.object({segmento:nome.max(55),grupo:nome.max(55)}).strict();
const unidade=z.enum(["g","kg","litro","inteira","fatia","unidade","porcao"]);
const preparo=z.object({
  item:nome,unidade:nome.max(50),referencia:positivo.nullable(),base:positivo.positive().nullable(),
  dias,responsavel:texto,horario:z.union([z.literal(""),z.iso.time({precision:-1})]),
  validade:positivo.int().nullable(),inicio:z.iso.date().nullable(),fim:z.iso.date().nullable(),
  cobertura:positivo.max(100),rendimento:positivo.positive().max(100)
}).strict().refine(p=>!p.inicio||!p.fim||p.inicio<=p.fim);
export const programacao=z.object({
  revisao:z.number().int().nonnegative(),grupos:z.array(grupo).max(500),preparos:z.array(preparo).max(500)
}).strict();
export const gravacao=z.object({
  plano:programacao,
  origem:texto,
  itens:z.array(grupo.extend({item:nome,unidade,fator:positivo.max(1000).nullable(),dias})).max(500)
}).strict();
export const vazio={revisao:0,grupos:[],preparos:[]};
export function chaveItem(tipo:string,item:string,dia:number){
  return JSON.stringify([tipo,item,dia]).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ");
}
export function calcularPreparo(p:z.infer<typeof preparo>,data:string,pax:number|null){
  if((p.inicio && data<p.inicio)||(p.fim && data>p.fim)||!p.dias.includes(new Date(data+"T12:00:00Z").getUTCDay()||7))return undefined;
  if(p.referencia==null||p.base==null||pax==null)return null;
  return Math.round(p.referencia*pax/p.base*p.cobertura/p.rendimento*1000)/1000;
}
