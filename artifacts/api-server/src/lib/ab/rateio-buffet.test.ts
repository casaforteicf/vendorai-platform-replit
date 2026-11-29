import { describe, expect, it } from "vitest";
import { ratearBuffet, type ItemRateio } from "./rateio-buffet.js";

const itensProteina: ItemRateio[] = [
  { id: "bovino", nome: "Gado", grupo: "proteina", posicao: "gado", percentual: 30, pesoPorcaoG: 150 },
  { id: "frango", nome: "Frango", grupo: "proteina", posicao: "frango", percentual: 25, pesoPorcaoG: 150 },
  { id: "peixe", nome: "Peixe", grupo: "proteina", posicao: "peixe", percentual: 20, pesoPorcaoG: 150 },
  { id: "suino", nome: "Suíno", grupo: "proteina", posicao: "suino_cordeiro", percentual: 15, pesoPorcaoG: 150 },
  { id: "outros", nome: "Outros", grupo: "proteina", posicao: "carne_com_molho", percentual: 10, pesoPorcaoG: 150 },
];

describe("rateio do buffet — categorias compartilhadas", () => {
  it("distribui 60 kg de proteína em vez de multiplicar por prato", () => {
    const resultado = ratearBuffet({ baseEquivalentes: 200, gramaturas: { proteina: 300 }, itens: itensProteina });
    const grupo = resultado.grupos.find((item) => item.grupo === "proteina")!;
    expect(grupo.totalG).toBe(60000);
    const porId = new Map(grupo.itens.map((item) => [item.id, item.pesoG]));
    expect(porId.get("bovino")).toBe(18000);
    expect(porId.get("frango")).toBe(15000);
    expect(porId.get("peixe")).toBe(12000);
    expect(porId.get("suino")).toBe(9000);
    expect(porId.get("outros")).toBe(6000);
    expect(grupo.itens.reduce((soma, item) => soma + item.pesoG, 0)).toBe(60000);
  });

  it("converte peso pronto em porções pela gramatura da ficha", () => {
    const resultado = ratearBuffet({ baseEquivalentes: 200, gramaturas: { proteina: 300 }, itens: itensProteina });
    expect(resultado.grupos[0]!.itens.find((item) => item.id === "bovino")!.porcoes).toBe(120);
  });

  it("recusa percentual que não fecha 100%", () => {
    const itens = itensProteina.map((item) => item.id === "bovino" ? { ...item, percentual: 20 } : item);
    expect(() => ratearBuffet({ baseEquivalentes: 100, gramaturas: { proteina: 300 }, itens }))
      .toThrow(/100%/);
  });

  it("recusa prato sem percentual em vez de dividir sozinho", () => {
    const itens = itensProteina.map((item) => item.id === "peixe" ? { ...item, percentual: null } : item);
    expect(() => ratearBuffet({ baseEquivalentes: 100, gramaturas: { proteina: 300 }, itens }))
      .toThrow(/Peixe/);
  });

  it("não calcula quando a gramatura não foi parametrizada", () => {
    const resultado = ratearBuffet({ baseEquivalentes: 100, gramaturas: {}, itens: itensProteina });
    expect(resultado.grupos[0]!.totalG).toBe(0);
    expect(resultado.pendencias.join(" ")).toMatch(/Gramatura de proteina/);
  });

  it("marca posição sem gramatura como pendência, sem inventar peso", () => {
    const resultado = ratearBuffet({
      baseEquivalentes: 100,
      gramaturas: { proteina: 300 },
      itens: [
        ...itensProteina,
        { id: "salada", nome: "Salada", grupo: "outro", posicao: "salada", percentual: null },
      ],
    });
    const salada = resultado.itens.find((item) => item.id === "salada")!;
    expect(salada.pesoG).toBe(0);
    expect(salada.porcoes).toBeNull();
    expect(salada.pendencias.join(" ")).toMatch(/pendente/);
  });

  it("demanda zero confirmada não gera alerta de falta de parâmetro", () => {
    const resultado = ratearBuffet({ baseEquivalentes: 0, gramaturas: { proteina: 300 }, itens: itensProteina });
    expect(resultado.grupos[0]!.totalG).toBe(0);
    expect(resultado.pendencias.join(" ")).toMatch(/Demanda zero/);
  });
});
