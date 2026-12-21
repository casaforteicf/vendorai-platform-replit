import { it, expect } from "vitest";
import { resumoEntrega } from "./resumoEntrega";

it("agrupa saldos por unidade sem somar massa, volume e contagem", () => {
  expect(resumoEntrega([
    { quantidade: "800", quantidadeRecebida: "300", unidade: "g" },
    { quantidade: "400", quantidadeRecebida: "150", unidade: "ml" },
    { quantidade: "5", quantidadeRecebida: "3", unidade: "un" },
    { quantidade: "120", quantidadeRecebida: "20", unidade: "g" },
  ])).toEqual({ pendentes: 4, quantidades: "600 g · 250 ml · 2 un" });
});

it("desconsidera itens já entregues e preserva decimais", () => {
  expect(resumoEntrega([
    { quantidade: "4", quantidadeRecebida: "4", unidade: "un" },
    { quantidade: "1.2", quantidadeRecebida: "0.9", unidade: "g" },
  ])).toEqual({ pendentes: 1, quantidades: "0,3 g" });
});

it("não cria pendência em pedido vazio ou com saldo não positivo", () => {
  expect(resumoEntrega([]).pendentes).toBe(0);
  expect(resumoEntrega([{ quantidade: "1", quantidadeRecebida: "2", unidade: "un" }]).pendentes).toBe(0);
});
