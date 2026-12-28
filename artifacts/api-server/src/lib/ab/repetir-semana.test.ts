import {repetirSemana} from "./repetir-semana.js";
import {test,expect} from "vitest";
const item={diaSemana:1,secao:"buffet",tipo:"Massas",item:"Lasanha",fichaId:"abc",ativo:true};
test("copia segunda para quarta e sábado uma vez mantendo a ficha",()=>{
  const r=repetirSemana([item],1,[3,6,6]);
  expect(r.novas).toEqual([3,6].map(diaSemana=>({...item,diaSemana})));
  expect(repetirSemana([item,...r.novas],1,[3,6]).novas).toEqual([]);
});
test("preserva destino e ignora inativos e itens diários",()=>{
  const r=repetirSemana([{...item,diaSemana:null,item:"Arroz"},item,{...item,ativo:false,item:"Pão"},{...item,diaSemana:6,item:" lasanha "}],1,[6]);
  expect(r).toEqual({novas:[],preservados:1});
});
