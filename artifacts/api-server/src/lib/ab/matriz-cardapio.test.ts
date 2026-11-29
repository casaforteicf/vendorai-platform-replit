import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMatrizCardapio } from "./matriz-cardapio.js";

const documento = readFileSync(new URL("./__fixtures__/matriz-semanal-aj.md", import.meta.url), "utf8");

function buff(parsed: ReturnType<typeof parseMatrizCardapio>, dia: number, posicao: string) {
  return parsed.itens.find(
    (item) => item.secao === "buffet" && item.diaSemana === dia && item.posicao === posicao,
  );
}

describe("parseMatrizCardapio — matriz semanal original", () => {
  const matriz = parseMatrizCardapio(documento);

  it("reconhece as quatro seções do documento", () => {
    expect(matriz.resumo).toMatchObject({
      buffet: 138,
      churrasco: 8,
      saladas: 16,
      refeitorio: 50,
      diasCobertos: 7,
    });
    expect(matriz.avisos).toEqual([]);
  });

  it("mapeia segunda=1 e domingo=7", () => {
    expect(matriz.dias.map((dia) => dia.diaSemana)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(matriz.dias[0]?.nome).toBe("SEGUNDA");
    expect(matriz.dias[6]?.nome).toBe("DOMINGO");
  });

  it("preserva o texto original de cada posição (sem desescapar errado)", () => {
    expect(buff(matriz, 1, "1")?.item).toBe("Parmegiana gado");
    expect(buff(matriz, 1, "2")?.item).toBe("Strogonoff de frango");
    expect(buff(matriz, 2, "4")?.item).toBe("File de salmão ao molho de maracujá");
    expect(buff(matriz, 3, "8")?.item).toBe("Lasanha 4 queijos");
    // O documento traz "&#x20;" antes do nome em algumas células.
    expect(buff(matriz, 1, "9")?.item).toBe("Arroz branco");
    expect(buff(matriz, 3, "10")?.item).toBe("feijão Vermelho");
  });

  it("mantém a categoria original da linha de buffet", () => {
    expect(buff(matriz, 1, "1")?.tipo).toBe("Gado");
    expect(buff(matriz, 1, "5")?.tipo).toBe("Suíno OU cordeiro");
    expect(buff(matriz, 1, "12")?.tipo).toBe("Fritura 1");
    expect(buff(matriz, 1, "17")?.tipo).toBe("Farofa");
  });

  it("não inventa categoria para posições sem rótulo", () => {
    const posicao19 = buff(matriz, 1, "19");
    expect(posicao19?.item).toBe("Couve-flor a dore");
    expect(posicao19?.tipo).toBe("Posição 19");
  });

  it("extrai a lista de churrasco na ordem do documento", () => {
    const churrasco = matriz.itens.filter((item) => item.secao === "churrasco").map((item) => item.item);
    expect(churrasco).toEqual([
      "Maminha",
      "Alcatra",
      "Fraldinha",
      "Picanha",
      "Vazio",
      "Tulipa",
      "Coração de frango",
      "Linguicinha",
    ]);
    expect(matriz.itens.filter((item) => item.secao === "churrasco").every((item) => item.diaSemana === null)).toBe(true);
  });

  it("preserva as saladas e o destino sugerido da sobra", () => {
    const saladas = matriz.itens.filter((item) => item.secao === "saladas");
    expect(saladas).toHaveLength(16);
    expect(saladas[0]).toMatchObject({
      posicao: "1",
      item: "MAIONESE DE BATATA",
      destinoSobra: "GUARDAR PARA A JANTA",
    });
    expect(saladas.find((item) => item.item === "MIX DE FOLHAS (CHICÓRIA CRESPA, CHICÓRIA ROXA, CHICÓRIA LISA)")?.destinoSobra).toBe("LIXO");
    expect(saladas.find((item) => item.item === "RÚCULA COM TOMATE SECO")?.destinoSobra).toBe("QUIOSQUE");
    expect(saladas.every((item) => item.diaSemana === null)).toBe(true);
  });

  it("separa o refeitório como serviço próprio, sem misturar com o buffet", () => {
    const refeitorio = matriz.itens.filter((item) => item.secao === "refeitorio");
    expect(refeitorio).toHaveLength(50);
    expect(refeitorio.filter((item) => item.diaSemana === 1)).toHaveLength(8);
    expect(refeitorio.find((item) => item.posicao === "7" && item.diaSemana === 1)?.item).toBe("ALFACE");
    // O documento não tem posição 6; nada deve ser criado no lugar.
    expect(refeitorio.some((item) => item.posicao === "6")).toBe(false);
  });

  it("recusa documento vazio ou sem tabela em vez de gravar cardápio vazio", () => {
    expect(() => parseMatrizCardapio("")).toThrow(/vazio/i);
    expect(() => parseMatrizCardapio("qualquer texto sem tabela")).toThrow(/Nenhuma tabela/i);
    expect(() => parseMatrizCardapio("| a | b |\n|---|---|\n| 1 | 2 |")).toThrow(/nenhum item/i);
  });
});
