import { describe, expect, it } from "vitest";
import { problemasEscala } from "./escala-regras";

type Staff = { name: string; regime: string; schedule: string[] };

/** Escala válida de dezembro/2026: 2 pessoas, 2 folgas por semana, domingos alternados. */
function valida(): { start: string; staff: Staff[] } {
  const folgasA = [0, 5, 7, 14, 16, 19, 21, 28];
  const folgasB = [1, 2, 8, 10, 12, 15, 23, 24, 30];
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
    for (let d = 0; d < 12; d += 1) estado.staff[0]!.schedule[d] = "T";
    expect(problemasEscala(estado).some((p) => p.includes("semana 2"))).toBe(true);
  });

  it("acusa ausência de domingo de folga", () => {
    const estado = valida();
    for (const d of [5, 19]) estado.staff[0]!.schedule[d] = "T";
    for (const d of [12, 26]) estado.staff[0]!.schedule[d] = "T";
    expect(problemasEscala(estado).some((p) => p.includes("sem domingo"))).toBe(true);
  });

  it("não bloqueia a última semana parcial", () => {
    const estado = valida();
    estado.staff[0]!.schedule[28] = "T";
    estado.staff[1]!.schedule[30] = "T";
    expect(problemasEscala(estado)).toEqual([]);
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

it("recusa folgas concentradas em outra semana de janeiro de 2027",()=>{
  const schedule=Array.from({length:31},(_,d)=>[1,2,9,11,18,19,24,26,29].includes(d+1)?"F":"T");
  const staff=[{name:"A",regime:"5x2 integral",schedule},{name:"B",regime:"12x36",schedule:Array(31).fill("T")}];
  const pendencias=problemasEscala({start:"2027-01-01",staff});
  expect(pendencias.filter(x=>x.includes("semana"))).toHaveLength(2);
  schedule[5]="F";
  schedule[13]="F";
  expect(problemasEscala({start:"2027-01-01",staff})).toEqual([]);
});
