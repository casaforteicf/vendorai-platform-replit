import {it,expect} from "vitest";
import {totalPdv,resumirTurno,podePdv} from "./pdv.js";

it("aplica taxa ao líquido em centavos e arredonda uma única vez",()=>{
  const v=totalPdv([{id:"a",quantidade:2,preco:5000}],1000,1000,500);
  expect(v.total).toBe(10400);
  expect(v.servico).toBe(900);
  expect(totalPdv([{id:"a",quantidade:1,preco:105}],0,1000).total).toBe(116);
});
it("recusa valor negativo, desconto integral e repetição de linha",()=>{
  const item={id:"x",quantidade:1,preco:300};
  expect(()=>totalPdv([{...item,preco:-1}])).toThrow();
  expect(()=>totalPdv([item],300)).toThrow();
  expect(()=>totalPdv([item,item])).toThrow();
});
it("separa dinheiro, hospedagem e estornos no caixa",()=>{
  const pedido={situacao:"pago",meio:"dinheiro",valores:{total:2500}};
  const r=resumirTurno(1000,[pedido,{...pedido,meio:"quarto"},{...pedido,situacao:"estornado"},{...pedido,situacao:"enviado"}]);
  expect(r.vendas).toBe(5000);
  expect(r.esperado).toBe(3500);
  expect(r.estornos).toBe(2500);
  expect(r.abertos).toBe(1);
});
it("não confunde leitura, lançamento, liquidação e estorno",()=>{
  expect(podePdv("garcom","pedido")).toBe(true);
  expect(podePdv("garcom","pagar")).toBe(false);
  expect(podePdv("cozinha","imprimir")).toBe(true);
  expect(podePdv("auditor","ler")).toBe(true);
  expect(podePdv("auditor","imprimir")).toBe(false);
  expect(podePdv("caixa","cancelar")).toBe(false);
  expect(podePdv("admin","cancelar")).toBe(true);
});
