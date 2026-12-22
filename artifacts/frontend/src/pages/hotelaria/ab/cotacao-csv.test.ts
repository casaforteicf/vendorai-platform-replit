import {expect,it} from "vitest";
import {lerPrecos} from "./cotacao-csv";
const itens=[{itemId:"1",insumoNome:"Arroz"}];
it("importa preço brasileiro por nome ou ID",()=>{
  expect(lerPrecos("item;preco\nArroz;3,51",itens)).toEqual({"1":"3.51"});
  expect(lerPrecos("item;preco\n1;2",itens)).toEqual({"1":"2"});
});
it.each(["Arroz;-1","Arroz;0","Outro;3","Arroz;3\n1;3"])("rejeita proposta inválida %s",linha=>{
  expect(()=>lerPrecos("item;preco\n"+linha,itens)).toThrow();
});
