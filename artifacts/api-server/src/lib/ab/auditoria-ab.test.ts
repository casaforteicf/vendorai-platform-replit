import { it, expect } from "vitest";
import { calcularCmvReal, calcularResultado } from "./cmv.js";
import { quantidadeNaUnidadeDoInsumo } from "./comprado-custo.js";

it("deduz o CMV conciliado uma única vez, inclusive com custos manuais divergentes", () => {
  const {cmv} = calcularCmvReal({estoqueInicial:100, comprasLiquidas:50, estoqueFinal:80, receita:200});
  expect(cmv).toBe(70);
  const resultado = calcularResultado({receita:200, cmvEstoque:cmv, custos:[]});
  expect(resultado.resultadoOperacional).toBe(130);
  expect(resultado.margemOperacionalPercentual).toBe(65);
  const comDespesas = calcularResultado({receita:200, cmvEstoque:cmv, custos:[
    {categoria:"alimentos", descricao:"controle manual", valor:50},
    {categoria:"energia", descricao:"luz", valor:10},
  ]});
  expect(comDespesas.resultadoOperacional).toBe(120);
  expect(comDespesas.pendencias.length).toBe(1);
  expect(calcularResultado({receita:null, cmvEstoque:cmv, custos:[]}).margemOperacionalPercentual).toBeNull();
});

it("converte quantidades sem arredondar o custo por porção", () => {
  expect(quantidadeNaUnidadeDoInsumo(150,"g","kg")! * 39.90 * 151.2).toBeCloseTo(904.932,3);
  expect(quantidadeNaUnidadeDoInsumo(500,"ml","l")).toBe(0.5);
  expect(quantidadeNaUnidadeDoInsumo(150,"g","l")).toBeNull();
});
