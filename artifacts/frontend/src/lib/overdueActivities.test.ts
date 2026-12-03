import { describe, expect, it } from "vitest";
import { overdueBucket, overdueDays, summarizeOverdue } from "./overdueActivities";

const NOW = new Date("2026-12-03T12:00:00.000Z").getTime();
const daysAgo = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();

describe("overdueDays", () => {
  it("conta dias inteiros de atraso", () => {
    expect(overdueDays(daysAgo(1), NOW)).toBe(1);
    expect(overdueDays(daysAgo(45), NOW)).toBe(45);
  });

  it("não conta vencimento futuro, inválido ou ausente", () => {
    expect(overdueDays(new Date(NOW + 3_600_000).toISOString(), NOW)).toBe(0);
    expect(overdueDays("data-invalida", NOW)).toBe(0);
    expect(overdueDays(null, NOW)).toBe(0);
  });
});

describe("overdueBucket", () => {
  it("separa até 30, 31–90 e acima de 90 dias", () => {
    expect(overdueBucket(1)).toBe("ate30");
    expect(overdueBucket(30)).toBe("ate30");
    expect(overdueBucket(31)).toBe("31a90");
    expect(overdueBucket(90)).toBe("31a90");
    expect(overdueBucket(91)).toBe("acima90");
  });
});

describe("summarizeOverdue", () => {
  it("resume total, sem responsável e faixas", () => {
    const summary = summarizeOverdue([
      { id: "a", dataVencimento: daysAgo(5), responsavelId: "u1" },
      { id: "b", dataVencimento: daysAgo(45), responsavelId: null },
      { id: "c", dataVencimento: daysAgo(120), responsavelId: "u1" },
    ], NOW);

    expect(summary).toEqual({ total: 3, semResponsavel: 1, ate30: 1, de31a90: 1, acima90: 1 });
  });

  it("ignora concluídas/canceladas e itens sem atraso real", () => {
    const summary = summarizeOverdue([
      { id: "a", dataVencimento: daysAgo(10), status: "concluida" },
      { id: "b", dataVencimento: daysAgo(10), status: "cancelada" },
      { id: "c", dataVencimento: new Date(NOW + 86_400_000).toISOString() },
      { id: "d", dataVencimento: null },
    ], NOW);

    expect(summary.total).toBe(0);
  });
});
