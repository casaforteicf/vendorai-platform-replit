import { describe, expect, it } from "vitest";
import {
  diasDoMes,
  distribuirMensal,
  pesoDoDia,
  ratear,
  semanaDe,
} from "./planejamento-mensal.js";

describe("ratear", () => {
  it("distribui inteiros sem perder nem sobrar", () => {
    const partes = ratear(100, [1, 1, 1]);
    expect(partes.reduce((a, b) => a + b, 0)).toBe(100);
    expect(partes).toEqual([34, 33, 33]);
  });

  it("respeita peso maior no fim de semana", () => {
    const partes = ratear(1000, [1, 1, 2]);
    expect(partes[2]).toBeGreaterThan(partes[0]!);
    expect(partes.reduce((a, b) => a + b, 0)).toBe(1000);
  });
});

describe("distribuirMensal", () => {
  it("soma exatamente o total informado e prioriza sábado/domingo", () => {
    const resultado = distribuirMensal({ mes: "2026-12", adultos: 3000, criancas: 600, uh: 1500 });
    expect(resultado.dias).toHaveLength(31);
    expect(resultado.dias.reduce((soma, dia) => soma + dia.adultos, 0)).toBe(3000);
    expect(resultado.dias.reduce((soma, dia) => soma + dia.criancas, 0)).toBe(600);
    expect(resultado.dias.reduce((soma, dia) => soma + (dia.uh ?? 0), 0)).toBe(1500);
    const sabado = resultado.dias.find((dia) => new Date(`${dia.data}T12:00:00Z`).getUTCDay() === 6)!;
    const terca = resultado.dias.find((dia) => new Date(`${dia.data}T12:00:00Z`).getUTCDay() === 2)!;
    expect(sabado.peso).toBeGreaterThan(terca.peso);
  });

  it("não inventa UH quando não informada", () => {
    const resultado = distribuirMensal({ mes: "2026-12", adultos: 100, criancas: 10 });
    expect(resultado.dias.every((dia) => dia.uh === null)).toBe(true);
    expect(resultado.totais.uh).toBeNull();
  });

  it("recusa mês e fator inválidos", () => {
    expect(() => distribuirMensal({ mes: "12-2026", adultos: 1, criancas: 0 })).toThrow(/Mês inválido/);
    expect(() => distribuirMensal({ mes: "2026-12", adultos: 1, criancas: 0, fatorFimSemana: 5 })).toThrow(/Fator/);
  });

  it("gera os dias do mês corretamente (fevereiro bissexto)", () => {
    expect(diasDoMes("2026-02")).toHaveLength(28);
    expect(diasDoMes("2028-02")).toHaveLength(29);
    expect(diasDoMes("2026-12")).toHaveLength(31);
  });
});

describe("semanaDe", () => {
  it("agrupa de segunda a domingo", () => {
    expect(semanaDe("2026-12-02")).toMatchObject({ inicio: "2026-11-30", fim: "2026-12-06", rotulo: "30/11–06/12" });
    expect(semanaDe("2026-12-06")).toMatchObject({ inicio: "2026-11-30", fim: "2026-12-06" });
  });
});

describe("pesoDoDia", () => {
  it("sexta fica entre semana e fim de semana", () => {
    expect(pesoDoDia("2026-12-01", 1.3)).toBe(1);
    expect(pesoDoDia("2026-12-04", 1.3)).toBeCloseTo(1.15);
    expect(pesoDoDia("2026-12-05", 1.3)).toBe(1.3);
  });
});
