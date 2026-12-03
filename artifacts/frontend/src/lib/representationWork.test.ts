import { describe, expect, it } from "vitest";
import { countOverdue, groupByStage, slaStateOf } from "./representationWork";

const NOW = new Date("2026-12-03T12:00:00-03:00");

function row(stage: string | null, dueAt: string | null = null) {
  return { id: `row-${stage}`, participation: { id: `p-${stage}`, stage, stageDueAt: dueAt } };
}

describe("representationWork", () => {
  it("classifica o prazo da etapa", () => {
    expect(slaStateOf(null, NOW).state).toBe("sem_prazo");
    expect(slaStateOf("2026-12-01T12:00:00-03:00", NOW)).toMatchObject({ state: "atrasado", days: -2 });
    expect(slaStateOf("2026-12-03T12:00:00-03:00", NOW)).toMatchObject({ state: "hoje", days: 0 });
    expect(slaStateOf("2026-12-04T12:00:00-03:00", NOW)).toMatchObject({ state: "no_prazo", days: 1 });
    expect(slaStateOf("2026-12-10T12:00:00-03:00", NOW).label).toBe("Vence em 7 d");
  });

  it("agrupa pelas etapas na ordem da pipeline", () => {
    const stages = [
      { key: "proposta", label: "Orçamento", ordem: 2 },
      { key: "novo", label: "Novo", ordem: 0 },
      { key: "negociacao", label: "Negociação", ordem: 3 },
    ];
    const groups = groupByStage([row("negociacao"), row("novo"), row("novo"), row(null)], stages);
    expect(groups.map((group) => group.key)).toEqual(["novo", "negociacao", "__sem_etapa"]);
    expect(groups[0].rows).toHaveLength(2);
  });

  it("conta atrasados", () => {
    expect(countOverdue([row("novo", "2026-12-01T12:00:00-03:00"), row("novo", "2026-12-20T12:00:00-03:00")], NOW)).toBe(1);
  });
});
