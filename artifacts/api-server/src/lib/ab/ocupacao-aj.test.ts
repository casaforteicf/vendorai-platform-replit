import {it,expect} from "vitest";
import {alinharPrevisoes} from "./ocupacao-aj.js";

it("usa a data do AJ, preserva eventos e isola o refeitório e os outros hotéis",async()=>{
  const data="2099-12-24";
  const rows=["cafe_manha","lanche_manha","almoco","lanche_tarde","jantar","refeitorio","evento"]
    .map(servico=>({data,servico,ocupacao:81}));
  const dias=[{data,adultos:145,criancas:72,funcionarios:19}];
  const valores:unknown[]=[dias,[]];
  const tx={select:()=>({from:()=>({where:()=>valores.shift()})})} as unknown as Parameters<typeof alinharPrevisoes>[0];
  expect((await alinharPrevisoes(tx,"25632d04-dfba-4d51-a43a-554426b12096",rows)).map(r=>r.ocupacao)).toEqual([217,217,217,217,217,19,81]);
  expect(await alinharPrevisoes(tx,"25632d04-dfba-4d51-a43a-554426b12095",rows)).toBe(rows);
  expect((await alinharPrevisoes(tx,"AJHOTEL",rows))[0]?.ocupacao).toBe(81);
});
