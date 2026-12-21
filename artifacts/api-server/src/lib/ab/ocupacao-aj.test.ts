import {it,expect} from "vitest";
import {alinharPrevisoes} from "./ocupacao-aj.js";

it("usa a data do AJ, preserva eventos e isola o refeitório e os outros hotéis",async()=>{
  const data="2099-12-24";
  const rows=["cafe_manha","lanche_manha","almoco","lanche_tarde","jantar","refeitorio","evento"]
    .map(servico=>({data,servico,ocupacao:81}));
  const dias=[{data,adultos:145,criancas:72,funcionarios:19}];
  const valores:unknown[]=[dias,[]];
  const tx={select:()=>({from:()=>({where:()=>valores.shift()})})} as unknown as Parameters<typeof alinharPrevisoes>[0];
  expect((await alinharPrevisoes(tx,"a",rows,true)).map(r=>r.ocupacao)).toEqual([217,217,217,217,217,19,81]);
  expect((await alinharPrevisoes(tx,"b",rows,false))[0]?.ocupacao).toBe(81);
});
