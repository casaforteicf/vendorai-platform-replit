import { describe, expect, it } from "vitest";
import { problemasEscala } from "./escala-regras";

type Staff = { name: string; regime: string; schedule: string[] };

/** Escala válida de dezembro/2026: 2 pessoas, 2 folgas por semana, domingos alternados. */
function valida(): { start: string; staff: Staff[] } {
  const folgasA = [0, 5, 7, 9, 14, 19, 21, 22, 28]; // 01/12 seg, 06 dom, 08 seg, 10 qua, 15 seg, 20 dom, 22 seg, 23 qua, 29 ter
  const folgasB = [1, 2, 8, 12, 15, 16, 23, 26, 30]; // 02 ter, 03 qua, 09 qua, 13 dom, 16 ter, 17 qua, 24 ter, 27 dom, 30 qua
  const build = (folgas: number[]): Staff => ({
    name: "A",
    regime: "5x2 integral",
    schedule: Array.from({ length: 35 }, (_, d) => (d < 31 && folgas.includes(d) ? "F" : d < 31 ? "T" : "F")),
  });
  const a = build(folgasA);
  a.name = "A";
  const b = build(folgasB);
  b.name = "B";
  return { start: "2026-12-01", staff: [a, b] };
}

describe("escala-regras (servidor)", () => {
  it("aceita escala válida", () => {
    expect(problemasEscala(valida())).toEqual([]);
  });

  it("acusa semana com menos de 2 folgas", () => {
    const estado = valida();
    for (let d = 0; d < 7; d += 1) estado.staff[0]!.schedule[d] = "T";
    expect(problemasEscala(estado).some((p) => p.includes("semana 1"))).toBe(true);
  });

  it("acusa ausência de domingo de folga", () => {
    const estado = valida();
    for (const d of [5, 19]) estado.staff[0]!.schedule[d] = "T";
    for (const d of [12, 26]) estado.staff[0]!.schedule[d] = "T";
    expect(problemasEscala(estado).some((p) => p.includes("sem domingo"))).toBe(true);
  });

  it("acusa última semana sem folga", () => {
    const estado = valida();
    estado.staff[0]!.schedule[28] = "T";
    estado.staff[1]!.schedule[30] = "T";
    expect(problemasEscala(estado).some((p) => p.includes("últimos 3 dias"))).toBe(true);
  });

  it("acusa dia sem ninguém trabalhando", () => {
    const estado = valida();
    estado.staff[0]!.schedule[30] = "F";
    estado.staff[1]!.schedule[30] = "F";
    expect(problemasEscala(estado).some((p) => p.includes("31/12"))).toBe(true);
  });

  it("ignora 12x36 e escala vazia", () => {
    expect(problemasEscala({ start: "2026-12-01", staff: [] })).toEqual([]);
    const estado = valida();
    estado.staff[0]!.regime = "12x36";
    estado.staff[0]!.schedule = Array(35).fill("T");
    expect(problemasEscala(estado).some((p) => p.includes("semana"))).toBe(false);
  });
});
