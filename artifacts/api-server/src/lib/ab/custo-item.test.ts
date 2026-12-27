import { describe, it, expect } from "vitest";
import { consumoPorPorcao } from "./custo-item.js";
import { custoDoComprado } from "./comprado-custo.js";

describe("Origem do item no briefing", () => {
  it("converte quilos, litros e unidades antes do rateio", () => {
    expect(consumoPorPorcao("kg", 1.5, 10)).toEqual({ unidadeBase:"g", quantidadePorPorcao:"150.0000" });
    expect(consumoPorPorcao("l", 0.5, 10)).toEqual({ unidadeBase:"ml", quantidadePorPorcao:"50.0000" });
    expect(consumoPorPorcao("un", 2, 10)).toEqual({ unidadeBase:"un", quantidadePorPorcao:"0.2000" });
  });
  it("apura o custo dos insumos para 20 porções de uma receita que rende 10", () => {
    const consumo = consumoPorPorcao("kg", 1.5, 10)!;
    expect(custoDoComprado({quantidade:Number(consumo.quantidadePorPorcao)*20, medida:consumo.unidadeBase, unidadeInsumo:"kg", precoUnitario:12}).custo).toBe(36);
  });
  it("apura o comprado pelo preço da unidade do catálogo", () => {
    expect(custoDoComprado({quantidade:500, medida:"g", unidadeInsumo:"kg", precoUnitario:14}).custo).toBe(7);
    expect(custoDoComprado({quantidade:2, medida:"unidade", unidadeInsumo:"un", precoUnitario:3.25}).custo).toBe(6.5);
  });
  it("recusa dados incompletos e medidas incompatíveis", () => {
    expect(consumoPorPorcao("caixa", 1, 10)).toBe(null);
    expect(consumoPorPorcao("kg", 0, 10)).toBe(null);
    expect(consumoPorPorcao("ml", 10, 0)).toBe(null);
    expect(consumoPorPorcao("kg", 0.2, 1)).toEqual({ unidadeBase:"g", quantidadePorPorcao:"200.0000" });
    expect(consumoPorPorcao("g", 200, 1)).toEqual({ unidadeBase:"g", quantidadePorPorcao:"200.0000" });
    expect(custoDoComprado({quantidade:1, medida:"kg", unidadeInsumo:"un", precoUnitario:14}).custo).toBe(null);
  });
});
