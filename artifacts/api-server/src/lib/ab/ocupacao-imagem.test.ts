import { describe, expect, it } from "vitest";
import {
  normalizarDataOcupacao,
  normalizarLinhasOcupacao,
} from "./ocupacao-imagem.js";

const referencia = {
  linhas: [
    { data: "28/11/2026", uh: 46, adultos: 88, criancas: 24, total: 112 },
    { data: "29/11/2026", uh: 22, adultos: 43, criancas: 10, total: 53 },
    { data: "30/11/2026", uh: 54, adultos: 110, criancas: 2, total: 112 },
    { data: "01/12/2026", uh: 53, adultos: 108, criancas: 3, total: 111 },
    { data: "02/12/2026", uh: 22, adultos: 44, criancas: 3, total: 47 },
    { data: "03/12/2026", uh: 0, adultos: 0, criancas: 0, total: 0 },
    { data: "04/12/2026", uh: 45, adultos: 93, criancas: 16, total: 109 },
    { data: "05/12/2026", uh: 85, adultos: 177, criancas: 32, total: 209 },
  ],
  avisos: [],
  confianca: 0.98,
};

describe("normalizarDataOcupacao", () => {
  it("aceita os formatos usuais e devolve ISO", () => {
    expect(normalizarDataOcupacao("28/11/2026")).toBe("2026-11-28");
    expect(normalizarDataOcupacao("1-12-2026")).toBe("2026-12-01");
    expect(normalizarDataOcupacao("2026-12-03")).toBe("2026-12-03");
  });

  it("não inventa ano quando o documento não tem", () => {
    expect(normalizarDataOcupacao("28/11")).toBeNull();
    expect(normalizarDataOcupacao("")).toBeNull();
  });
});

describe("normalizarLinhasOcupacao", () => {
  it("lê as oito datas de referência e soma 753 pessoas", () => {
    const { linhas, pendencias } = normalizarLinhasOcupacao(referencia);
    expect(linhas).toHaveLength(8);
    expect(linhas.reduce((soma, linha) => soma + (linha.adultos ?? 0) + (linha.criancas ?? 0), 0)).toBe(753);
    expect(pendencias).toEqual([]);
    expect(linhas.find((linha) => linha.data === "2026-12-05")).toMatchObject({
      adultos: 177, criancas: 32, total: 209, uh: 85,
    });
  });

  it("preserva zero confirmado em vez de tratar como ausente", () => {
    const { linhas } = normalizarLinhasOcupacao(referencia);
    expect(linhas.find((linha) => linha.data === "2026-12-03")).toMatchObject({
      adultos: 0, criancas: 0, uh: 0, total: 0,
    });
  });

  it("célula ausente continua null (não vira zero)", () => {
    const { linhas } = normalizarLinhasOcupacao({
      linhas: [{ data: "01/12/2026", adultos: 100, criancas: 10, chegadas: null }],
    });
    expect(linhas[0]?.chegadas).toBeNull();
    expect(linhas[0]?.saidas).toBeNull();
  });

  it("avisa duplicidade e divergência PAX+CHD sem corrigir sozinho", () => {
    const { linhas, avisos } = normalizarLinhasOcupacao({
      linhas: [
        { data: "01/12/2026", adultos: 10, criancas: 2, total: 99 },
        { data: "01/12/2026", adultos: 5, criancas: 1 },
      ],
    });
    expect(linhas).toHaveLength(1);
    expect(avisos.join(" ")).toMatch(/duplicada/);
    expect(avisos.join(" ")).toMatch(/difere do total/);
  });

  it("data sem ano e número negativo viram pendência", () => {
    const { linhas, pendencias } = normalizarLinhasOcupacao({
      linhas: [
        { data: "28/11", adultos: 10 },
        { data: "02/12/2026", adultos: -3, criancas: 4 },
      ],
    });
    expect(linhas).toHaveLength(1);
    expect(linhas[0]?.adultos).toBeNull();
    expect(pendencias.join(" ")).toMatch(/data ausente/);
    expect(pendencias.join(" ")).toMatch(/adultos ilegível ou negativo/);
  });

  it("aceita tabela longa acima de 60 dias (até 120)", () => {
    const linhas = Array.from({ length: 90 }, (_, indice) => {
      const data = new Date(Date.UTC(2026, 11, 1 + indice)).toISOString().slice(0, 10);
      return { data, adultos: 10, criancas: 1, total: 11 };
    });
    const { linhas: resultado } = normalizarLinhasOcupacao({ linhas, avisos: [] });
    expect(resultado).toHaveLength(90);
  });

  it("recusa mais de 120 linhas", () => {
    const linhas = Array.from({ length: 121 }, (_, indice) => {
      const data = new Date(Date.UTC(2026, 11, 1 + indice)).toISOString().slice(0, 10);
      return { data, adultos: 10, criancas: 1, total: 11 };
    });
    expect(() => normalizarLinhasOcupacao({ linhas, avisos: [] })).toThrow(/tabela válida/i);
  });

  it("recusa resposta sem estrutura", () => {
    expect(() => normalizarLinhasOcupacao({ foo: "bar" })).toThrow(/tabela válida/i);
  });
});
