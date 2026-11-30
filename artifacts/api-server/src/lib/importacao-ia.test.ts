import { describe, expect, it } from "vitest";
import { normalizarDataIA, normalizarItens } from "./importacao-ia.js";

describe("normalizarDataIA", () => {
  it("aceita os formatos usuais", () => {
    expect(normalizarDataIA("28/11/2026")).toBe("2026-11-28");
    expect(normalizarDataIA("2026-12-01")).toBe("2026-12-01");
    expect(normalizarDataIA("1/12/26")).toBe("2026-12-01");
  });
  it("não inventa data", () => {
    expect(normalizarDataIA("sem data")).toBeNull();
    expect(normalizarDataIA("32/13/2026")).toBeNull();
  });
});

describe("normalizarItens — ocupação", () => {
  it("mantém zero e descarta linha sem ocupação", () => {
    const { itens, avisos } = normalizarItens("briffing", {
      itens: [
        { data: "03/12/2026", servico: "almoço", ocupacao: 0 },
        { data: "04/12/2026", servico: "almoco", ocupacao: null },
      ],
    });
    expect(itens).toEqual([{ data: "2026-12-03", servico: "almoco", ocupacao: 0, evento: null, observacoes: null }]);
    expect(avisos.join(" ")).toMatch(/ocupação ausente/);
  });
});

describe("normalizarItens — receita", () => {
  it("converte kg para g e calcula por porção", () => {
    const { itens } = normalizarItens("receitas", {
      itens: [{
        nome: "Arroz Branco", rendimentoPorcoes: 50, modoPreparo: "Cozinhar.",
        insumos: [{ nome: "Arroz", quantidade: 2, unidade: "kg" }],
      }],
    });
    expect(itens[0].insumos[0]).toMatchObject({ nome: "Arroz", unidade: "g", quantidadePorPorcao: 40 });
  });

  it("não importa receita sem rendimento ou sem insumo mensurável", () => {
    const semRendimento = normalizarItens("receitas", { itens: [{ nome: "X", rendimentoPorcoes: null, insumos: [{ nome: "A", quantidade: 1, unidade: "g" }] }] });
    expect(semRendimento.itens).toHaveLength(0);
    const semQtd = normalizarItens("receitas", { itens: [{ nome: "Y", rendimentoPorcoes: 10, insumos: [{ nome: "A", quantidade: null, unidade: "colher" }] }] });
    expect(semQtd.itens).toHaveLength(0);
  });
});

describe("normalizarItens — ingredientes", () => {
  it("mantém preço nulo quando não informado", () => {
    const { itens } = normalizarItens("ingredientes", { itens: [{ nome: "Sal", unidade: "kg", precoUnitario: null }] });
    expect(itens[0]).toMatchObject({ nome: "Sal", unidade: "g", precoUnitario: null });
  });
});
