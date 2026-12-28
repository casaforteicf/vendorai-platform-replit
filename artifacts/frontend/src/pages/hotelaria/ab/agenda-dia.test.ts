import {it,expect} from "vitest";
import {copia,custo,parcial,renomear,totais,precoKg,daFicha,type EventoDia} from "./agenda-dia";
function montar():EventoDia{return {id:"1",atualizado:"abc",evento:"Recepção",hora:"18:30",servico:"evento",base:85,ativo:true,data:"2026-12-27",alternativas:[],menu:{nome:"Mexicano",grupos:["Principal"],pratos:[{nome:"Frango",grupo:"Principal",preparo:"",percentual:100,insumos:[{id:"a",nome:"Frango",gramas:150,preco:19}]}]}}}
it("usa g por porção e R$/kg sem pedir rendimento",()=>{
  const e=montar();expect(custo(e)).toBe(242.25);expect(totais(e)[0]!.gramas).toBe(12750);
  e.base=40;e.menu.pratos[0]!.percentual=50;expect(custo(e)).toBe(57);
});
it("copia para outra data sem compartilhar IDs nem insumos",()=>{
  const e=montar(),d=copia(e,"2027-01-01");
  expect(d.ativo).toBe(false);expect(d.id).toBeUndefined();expect(d.atualizado).toBeUndefined();
  d.menu.pratos[0]!.insumos[0]!.preco=null;expect(parcial(d)).toBe(true);expect(custo(e)).toBe(242.25);
});
it("renomeia o grupo nos pratos e recusa duplicidade",()=>{
  const m=montar().menu;renomear(m,"Principal","Proteínas");expect(m.pratos[0]!.grupo).toBe("Proteínas");
  expect(()=>renomear(m,"","proteínas")).toThrow();
});
it("consolida insumos sem misturar preços",()=>{
  const e=montar();e.menu.pratos.push(structuredClone(e.menu.pratos[0]!));
  expect(totais(e)[0]!.gramas).toBe(25500);e.menu.pratos[1]!.insumos[0]!.preco=23;expect(totais(e)).toHaveLength(2);
});
it("converte o preço em gramas e respeita kg",()=>{
  const i={nome:"Frango",id:"a",codigo:null,unidade:"g",precoUnitario:"0.019"};
  expect(precoKg(i)).toBe(19);expect(precoKg({...i,unidade:"kg",precoUnitario:"19"})).toBe(19);
});
it("impede equivalência inventada para volume",()=>{
  expect(()=>daFicha({nome:"Leite",insumos:[{unidadeBase:"ml"}]} as Parameters<typeof daFicha>[0],"Principal",[])).toThrow();
});
