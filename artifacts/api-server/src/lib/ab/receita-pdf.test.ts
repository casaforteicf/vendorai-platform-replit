import { describe, expect, it } from "vitest";
import {
  montarModoPreparo,
  normalizarExtracao,
  normalizarUnidade,
} from "./receita-pdf.js";

const base = {
  nome: "Arroz Branco",
  rendimentoPorcoes: 50,
  ingredientes: [
    { nome: "Arroz", quantidade: 2, unidade: "kg" },
    { nome: "Água", quantidade: 3, unidade: "l" },
    { nome: "Alho", quantidade: 20, unidade: "g" },
    { nome: "Óleo", quantidade: 100, unidade: "ml" },
  ],
  etapas: [
    { ordem: 1, descricao: "Lavar o arroz.", tempoMin: 2 },
    { ordem: 2, descricao: "Cozinhar com água e alho.", tempoMin: 20 },
  ],
  equipamentos: [{ nome: "Fogão industrial" }],
};

describe("normalizarUnidade", () => {
  it("converte kg e litros para a base, sem perder precisão", () => {
    expect(normalizarUnidade(2, "kg")).toEqual({ quantidade: 2000, unidade: "g", pendencia: null });
    expect(normalizarUnidade(3, "l")).toEqual({ quantidade: 3000, unidade: "ml", pendencia: null });
    expect(normalizarUnidade(20, "g")).toEqual({ quantidade: 20, unidade: "g", pendencia: null });
  });

  it("não inventa conversão de medida caseira", () => {
    const resultado = normalizarUnidade(2, "colheres");
    expect(resultado.quantidade).toBeNull();
    expect(resultado.pendencia).toMatch(/padronização/);
  });
});

describe("normalizarExtracao", () => {
  it("calcula quantidade por porção a partir do rendimento", () => {
    const { receita, pendencias } = normalizarExtracao(base);
    expect(pendencias).toEqual([]);
    const porNome = new Map(receita.ingredientes.map((item) => [item.nome, item]));
    expect(porNome.get("Arroz")?.quantidadePorPorcao).toBe(40); // 2 kg / 50
    expect(porNome.get("Água")?.quantidadePorPorcao).toBe(60); // 3 l / 50
    expect(porNome.get("Alho")?.quantidadePorPorcao).toBe(0.4);
    expect(porNome.get("Óleo")?.quantidadePorPorcao).toBe(2);
    expect(porNome.get("Arroz")?.unidadeBase).toBe("g");
    expect(receita.modoPreparo).toContain("1. Lavar o arroz. (2 min)");
  });

  it("bloqueia rendimento ausente em vez de ratear por conta própria", () => {
    const { receita, pendencias } = normalizarExtracao({ ...base, rendimentoPorcoes: null });
    expect(receita.rendimentoPorcoes).toBeNull();
    expect(pendencias.join(" ")).toMatch(/Rendimento em porções não informado/);
    expect(receita.ingredientes.every((item) => item.quantidadePorPorcao === null)).toBe(true);
  });

  it("marca 'a gosto', quantidade ausente e medida caseira como pendência", () => {
    const { pendencias } = normalizarExtracao({
      ...base,
      ingredientes: [
        { nome: "Sal", observacao: "a gosto" },
        { nome: "Pimenta", quantidade: null, unidade: "g" },
        { nome: "Manteiga", quantidade: 2, unidade: "colheres" },
      ],
    });
    const texto = pendencias.join(" ");
    expect(texto).toMatch(/Sal: informado "a gosto"/);
    expect(texto).toMatch(/Pimenta: quantidade não informada/);
    expect(texto).toMatch(/Manteiga: medida caseira/);
  });

  it("recusa extração sem nome em vez de criar ficha vazia", () => {
    expect(() => normalizarExtracao({ ingredientes: [] })).toThrow(/receita válida/i);
  });
});

describe("montarModoPreparo", () => {
  it("preserva ordem e tempo", () => {
    expect(montarModoPreparo([
      { descricao: "Marinar", tempoMin: 120 },
      { descricao: "Assar", tempoMin: null },
    ])).toBe("1. Marinar (120 min)\n2. Assar");
  });
});
