import { describe, expect, it } from "vitest";
import {
  custoDoComprado,
  quantidadeComprada,
  quantidadeNaUnidadeDoInsumo,
  unidadeDe,
} from "./comprado-custo.js";

describe("item comprado — conversão de unidade", () => {
  it("converte medidas do cardápio para a unidade do insumo", () => {
    expect(quantidadeNaUnidadeDoInsumo(2, "kg", "g")).toBe(2000);
    expect(quantidadeNaUnidadeDoInsumo(1.5, "litro", "ml")).toBe(1500);
    expect(quantidadeNaUnidadeDoInsumo(120, "unidade", "un")).toBe(120);
    expect(quantidadeNaUnidadeDoInsumo(500, "g", "kg")).toBe(0.5);
    expect(quantidadeNaUnidadeDoInsumo(1, "fatia", "unidade")).toBe(1);
  });

  it("não inventa conversão entre famílias diferentes", () => {
    expect(quantidadeNaUnidadeDoInsumo(2, "unidade", "g")).toBeNull();
    expect(quantidadeNaUnidadeDoInsumo(1, "litro", "g")).toBeNull();
    expect(quantidadeNaUnidadeDoInsumo(1, "kg", "ml")).toBeNull();
  });

  it("unidade desconhecida ou vazia não converte", () => {
    expect(quantidadeNaUnidadeDoInsumo(1, "caixa", "un")).toBeNull();
    expect(quantidadeNaUnidadeDoInsumo(1, null, "un")).toBeNull();
    expect(unidadeDe("  KG  ")).toMatchObject({ familia: "massa", fator: 1000 });
    expect(unidadeDe("porção")).toMatchObject({ familia: "contagem", fator: 1 });
  });
});

describe("item comprado — custo", () => {
  it("multiplica a quantidade convertida pelo preço do insumo", () => {
    const resultado = custoDoComprado({ quantidade: 2, medida: "kg", unidadeInsumo: "g", precoUnitario: 0.02 });
    expect(resultado.custo).toBe(40);
    expect(resultado.quantidadeNoInsumo).toBe(2000);
    expect(resultado.motivo).toBeNull();
  });

  it("item vendido por unidade usa o preço unitário direto", () => {
    const resultado = custoDoComprado({ quantidade: 111.6, medida: "unidade", unidadeInsumo: "un", precoUnitario: 1.25 });
    expect(resultado.custo).toBe(139.5);
  });

  it("sem preço ou unidade incompatível devolve null com motivo — nunca zero", () => {
    expect(custoDoComprado({ quantidade: 2, medida: "kg", unidadeInsumo: "g", precoUnitario: null }).motivo).toBe("insumo sem preço");
    const incompativel = custoDoComprado({ quantidade: 2, medida: "unidade", unidadeInsumo: "g", precoUnitario: 0.02 });
    expect(incompativel.custo).toBeNull();
    expect(incompativel.motivo).toContain("incompatível");
  });
});

describe("item comprado — quantidade a comprar", () => {
  it("porção por hóspede × pax", () => {
    expect(quantidadeComprada(186, 0.6)).toBe(111.6);
    expect(quantidadeComprada(205, 2)).toBe(410);
  });

  it("sem porção por hóspede não dimensiona a compra", () => {
    expect(quantidadeComprada(186, null)).toBeNull();
    expect(quantidadeComprada(186, undefined)).toBeNull();
  });
});
