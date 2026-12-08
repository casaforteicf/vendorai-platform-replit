import { describe, expect, it } from "vitest";
import { classificarInsumo, classificarPorNome, normalizarNome } from "./categorias-insumo.js";

describe("categorias de insumo", () => {
  it("classifica os itens da planilha do hotel", () => {
    expect(classificarPorNome("Carne bovina")).toMatchObject({ categoria: "Carnes, aves e pescados", subcategoria: "Carnes bovinas" });
    expect(classificarPorNome("Costelinha suína")).toMatchObject({ categoria: "Carnes, aves e pescados", subcategoria: "Carnes suínas" });
    expect(classificarPorNome("Frango")).toMatchObject({ categoria: "Carnes, aves e pescados", subcategoria: "Aves" });
    expect(classificarPorNome("Peixe")).toMatchObject({ categoria: "Carnes, aves e pescados", subcategoria: "Pescados" });
    expect(classificarPorNome("bacon")).toMatchObject({ categoria: "Frios e embutidos" });
    expect(classificarPorNome("Queijo mussarela")).toMatchObject({ categoria: "Laticínios e ovos", subcategoria: "Queijos" });
    expect(classificarPorNome("Ovos")).toMatchObject({ categoria: "Laticínios e ovos", subcategoria: "Ovos" });
    expect(classificarPorNome("Batata")).toMatchObject({ categoria: "Hortifruti", subcategoria: "Legumes, raízes e tubérculos" });
    expect(classificarPorNome("Alho picado")).toMatchObject({ categoria: "Hortifruti", subcategoria: "Folhas, ervas e temperos frescos" });
    expect(classificarPorNome("Banana")).toMatchObject({ categoria: "Hortifruti", subcategoria: "Frutas" });
    expect(classificarPorNome("Feijão carioca")).toMatchObject({ categoria: "Mercearia", subcategoria: "Cereais e leguminosas" });
    expect(classificarPorNome("Massa para lasanha")).toMatchObject({ categoria: "Mercearia", subcategoria: "Massas e tortilhas" });
    expect(classificarPorNome("Farinha de trigo")).toMatchObject({ categoria: "Mercearia", subcategoria: "Farinhas e fermentos" });
    expect(classificarPorNome("Azeite")).toMatchObject({ categoria: "Mercearia", subcategoria: "Óleos e azeites" });
    expect(classificarPorNome("Mel")).toMatchObject({ categoria: "Mercearia", subcategoria: "Açúcares e mel" });
    expect(classificarPorNome("Pimenta-do-reino")).toMatchObject({ categoria: "Mercearia", subcategoria: "Sal e temperos secos" });
    expect(classificarPorNome("Molho de tomate")).toMatchObject({ categoria: "Mercearia", subcategoria: "Molhos, condimentos e conservas" });
    expect(classificarPorNome("Caldo de galinha")).toMatchObject({ categoria: "Mercearia", subcategoria: "Caldos prontos" });
    expect(classificarPorNome("Água")).toMatchObject({ categoria: "Bebidas" });
    expect(classificarPorNome("Arroz cozido")).toMatchObject({ categoria: "Produção interna" });
  });

  it("não confunde creme de leite com queijo nem costelinha com costela bovina", () => {
    expect(classificarPorNome("Creme de leite")).toMatchObject({ subcategoria: "Leite e derivados" });
    expect(classificarPorNome("Costelinha suína")).toMatchObject({ subcategoria: "Carnes suínas" });
    expect(classificarPorNome("Costela bovina")).toMatchObject({ subcategoria: "Carnes bovinas" });
  });

  it("cadastro vence o nome; sem cadastro o nome decide", () => {
    expect(classificarInsumo("Item estranho", "Mercearia", "Cereais e leguminosas")).toMatchObject({
      categoria: "Mercearia",
      subcategoria: "Cereais e leguminosas",
      origem: "cadastro",
    });
    expect(classificarInsumo("Batata", null, null)).toMatchObject({ origem: "nome" });
  });

  it("nome desconhecido não inventa categoria", () => {
    expect(classificarPorNome("Aroma de fumaça")).toBeNull();
    expect(classificarPorNome("")).toBeNull();
  });

  it("normaliza acento, caixa e espaço", () => {
    expect(normalizarNome("  PÃO  de Queijo ")).toBe("pao de queijo");
  });
});
