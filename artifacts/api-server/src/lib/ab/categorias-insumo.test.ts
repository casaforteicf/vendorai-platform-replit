import { describe, expect, it } from "vitest";
import { classificarInsumo, classificarPorNome, normalizarNome } from "./categorias-insumo.js";

describe("segmentação alimentar dos insumos", () => {
  it("separa segmento alimentar de alimento e corte", () => {
    expect(classificarPorNome("Carne bovina")).toMatchObject({
      categoria: "Proteína",
      subcategoria: "Bovinos — corte a definir",
    });
    expect(classificarPorNome("Alcatra bovina")).toMatchObject({
      categoria: "Proteína",
      subcategoria: "Bovinos — Alcatra",
    });
    expect(classificarPorNome("Costelinha suína")).toMatchObject({
      categoria: "Proteína",
      subcategoria: "Suínos — Costela",
    });
    expect(classificarPorNome("Frango")).toMatchObject({
      categoria: "Proteína",
      subcategoria: "Aves — tipo/corte a definir",
    });
    expect(classificarPorNome("Peixe")).toMatchObject({
      categoria: "Proteína",
      subcategoria: "Pescados — espécie a definir",
    });
    expect(classificarPorNome("Feijão carioca")).toMatchObject({ categoria: "Leguminosas" });
    expect(classificarPorNome("Batata")).toMatchObject({ categoria: "Verduras e legumes" });
    expect(classificarPorNome("Banana")).toMatchObject({ categoria: "Frutas" });
    expect(classificarPorNome("Salada de folhas")).toMatchObject({ categoria: "Saladas" });
    expect(classificarPorNome("Arroz de amêndoas")).toMatchObject({ categoria: "Guarnições" });
  });

  it("ignora categorias de importação e reclassifica pelo alimento", () => {
    expect(classificarInsumo("Carne bovina", "importado_cardapio")).toMatchObject({
      categoria: "Proteína",
      subcategoria: "Bovinos — corte a definir",
      origem: "nome",
    });
  });

  it("preserva segmento e corte definidos no cadastro", () => {
    expect(classificarInsumo("Acém", "Proteína", "Bovinos — Acém")).toMatchObject({
      categoria: "Proteína",
      subcategoria: "Bovinos — Acém",
      origem: "cadastro",
    });
  });

  it("não inventa categoria para alimento desconhecido", () => {
    expect(classificarPorNome("Aroma de fumaça")).toBeNull();
    expect(classificarPorNome("")).toBeNull();
  });

  it("normaliza acento, caixa e espaço", () => {
    expect(normalizarNome("  PÃO  de Queijo ")).toBe("pao de queijo");
  });
});
