import type {Cardapio,CardapioServico,FichaTecnica,InsumoCatalogo} from "@/lib/ab/client";

export type Parte={nome:string;id:string|null;gramas:number;preco:number|null};
export type PratoDia={nome:string;grupo:string;percentual:number;preparo:string;insumos:Parte[]};
export type MenuDia={nome:string;grupos:string[];pratos:PratoDia[]};
export type EventoDia={id?:string;atualizado?:string;origemImportacao?:boolean;data:string;servico:CardapioServico;evento:string;hora:string;base:number;ativo:boolean;menu:MenuDia;alternativas:MenuDia[]};
export type ServicoDia={chave:string;rotulo:string;horario?:string|null;base:number};
export type Registro=Cardapio & {status?:string;agendaDia?:Pick<EventoDia,"evento"|"hora"|"base"|"menu"|"alternativas"|"origemImportacao">|null};
export const vazio=(nome=""):MenuDia=>({nome,grupos:["Principal"],pratos:[]});
export const normal=(s:string)=>s.trim().toLocaleLowerCase("pt-BR");
export const peso=(u:string)=>/^(g|gr|gramas?|kg|quilos?)$/i.test(u.trim());
export const precoKg=(i:InsumoCatalogo)=>i.precoUnitario==null||!peso(i.unidade)?null:
  Number((Number(i.precoUnitario)*(/^(kg|quilos?)$/i.test(i.unidade.trim())?1:1000)).toFixed(5));
export function daFicha(f:FichaTecnica,grupo:string,cat:InsumoCatalogo[]):PratoDia{
  if(!f.insumos.length||f.insumos.some(i=>i.unidadeBase!=="g"))throw Error("Confira a equivalência em peso na ficha de "+f.nome+". Unidades e volumes não foram convertidos automaticamente.");
  return {nome:f.nome,grupo,percentual:100,preparo:f.modoPreparo??"",insumos:f.insumos.map(i=>{
    const c=cat.find(a=>a.id===i.insumoId&&peso(a.unidade));
    return {nome:c?.nome??i.insumoNome,id:c?.id??null,gramas:+(Number(i.quantidadePorPorcao)*Number(i.fatorCorrecao??1)).toFixed(4),preco:c?precoKg(c):null};
  })};
}
export function importar(c:Registro,fichas:FichaTecnica[],cat:InsumoCatalogo[]):MenuDia{
  if(c.agendaDia)return structuredClone(c.agendaDia.menu);
  const pratos=c.itens.map(i=>{
    const f=fichas.find(a=>a.id===i.fichaId);
    if(!f)throw Error("Ficha indisponível para "+i.fichaNome);
    const p=daFicha(f,i.categoria||"Principal",cat);
    const rateio=["proteina","acompanhamento"].includes(i.categoria)&&i.percentualRateio!=null?Number(i.percentualRateio):100;
    const pc=Number(i.porcoesPorPax)*rateio;
    if(Math.abs(pc*10-Math.round(pc*10))>1e-6)throw Error("Revise o rateio no editor de origem antes de copiar.");
    return {...p,nome:i.fichaNome,percentual:+pc.toFixed(1)};
  });
  return {nome:c.nome,pratos,grupos:pratos.length?[...new Set(pratos.map(p=>p.grupo))]:["Principal"]};
}
export const porcao=(p:PratoDia)=>p.insumos.reduce((s,a)=>s+a.gramas*(a.preco??0)/1000,0);
export const custo=(e:EventoDia)=>e.menu.pratos.reduce((s,p)=>s+porcao(p)*e.base*p.percentual/100,0);
export const precoPendente=(a:Pick<Parte,"nome"|"preco">)=>
  a.preco==null || (a.preco<=0 && !/^[aá]gua$/i.test(a.nome.trim()));
export const parcial=(e:EventoDia)=>!e.base||!e.menu.pratos.length||e.menu.pratos.some(p=>p.percentual<=0||!p.insumos.length||p.insumos.some(precoPendente));
export const chave=(a:Parte)=>JSON.stringify([a.id||normal(a.nome),a.preco]);
export function totais(e:EventoDia){
  const linhas=new Map<string,Parte>();
  for(const p of e.menu.pratos)for(const a of p.insumos){
    const id=chave(a);
    linhas.set(id,{...a,gramas:(linhas.get(id)?.gramas??0)+a.gramas*e.base*p.percentual/100});
  }
  return Array.from(linhas.values());
}
export function copia(e:EventoDia,data:string):EventoDia{
  const v=structuredClone(e);delete v.id;delete v.atualizado;v.ativo=false;v.data=data;return v;
}
export function renomear(m:MenuDia,antes:string,depois:string){
  if(!depois||m.grupos.some(g=>g!==antes&&normal(g)===normal(depois)))throw Error("Use um nome de grupo diferente.");
  if(!antes)m.grupos.push(depois);
  else {m.grupos=m.grupos.map(g=>g===antes?depois:g);for(const p of m.pratos)if(p.grupo===antes)p.grupo=depois;}
}
