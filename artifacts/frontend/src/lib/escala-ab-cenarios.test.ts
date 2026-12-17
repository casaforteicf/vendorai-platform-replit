import { describe, expect, it } from "vitest";
import { comporCenariosEquipe, dataDe, estadoInicial, metasDoDia, simularOcupacaoEquipe, type EscalaExtra, type EscalaStaff } from "./escala-ab";
import { detectarSimulacaoOcupacao } from "./escala-ia";

function equipe(schedule: string[] = []): EscalaStaff {
  return {
    name: "Ana",
    role: "Cozinheira",
    sector: "Cozinha",
    shift: "M",
    regime: "5x2 integral",
    start: "07:30",
    breakStart: "11:30",
    breakEnd: "12:30",
    end: "16:54",
    sunday: 1,
    schedule,
  };
}

function extra(): EscalaExtra {
  return {
    name: "Beto",
    phone: "",
    role: "Auxiliar",
    group: 0,
    groups: [0],
    days: [dataDe("2026-12-01", 0).getDay()],
    notes: "",
    bookings: {},
    servicos: {},
  };
}

describe("comporCenariosEquipe", () => {
  it("gera três cenários e aloca extra para cobrir a meta sem trocar folga", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.targets = [2, 0, 0, 0, 0, 0, 0, 0];
    const semana = Array(35).fill("T");
    estado.staff.push(equipe(semana));
    estado.extraPeople.push(extra());

    const cenarios = comporCenariosEquipe(estado, 0, "2026-11-30", false, "08:00");
    expect(cenarios.map((c) => c.id)).toEqual(["economico", "balanceado", "reforcado"]);

    const economico = cenarios[0]!;
    expect(economico.faltas.reduce((a, b) => a + b, 0)).toBe(0);
    expect(economico.acoes).toHaveLength(1);
    expect(economico.acoes[0]!.nome).toContain("Beto");
    expect(economico.setores.find((s) => s.setor === "Cozinha")).toMatchObject({ necessarios: 2, disponiveis: 2, faltam: 0 });
    expect(economico.setores.find((s) => s.setor === "Salão")).toMatchObject({ necessarios: 0, disponiveis: 0, faltam: 0 });
  });

  it("não compensa falta de um setor com sobra de outro", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.targets = [0, 0, 0, 2, 0, 0, 0, 0];
    const semana = Array(35).fill("T");
    estado.staff.push(equipe(semana)); // Cozinha com sobra, Salão sem gente
    const cenarios = comporCenariosEquipe(estado, 0, "2026-11-30", false, "08:00");
    const economico = cenarios[0]!;
    const salao = economico.setores.find((s) => s.setor === "Salão")!;
    expect(salao.necessarios).toBe(2);
    expect(salao.faltam).toBe(2);
    expect(economico.faltas[3]).toBe(2);
  });

  it("cenário reforçado acrescenta um profissional por turno com demanda", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.targets = [1, 0, 0, 0, 0, 0, 0, 0];
    estado.staff.push(equipe(Array(35).fill("T")));
    estado.extraPeople.push(extra());
    const cenarios = comporCenariosEquipe(estado, 0, "2026-11-30", false, "08:00");
    const reforcado = cenarios.find((c) => c.id === "reforcado")!;
    expect(reforcado.acoes).toHaveLength(1);
    expect(reforcado.setores.find((s) => s.setor === "Cozinha")).toMatchObject({ necessarios: 1, disponiveis: 2, faltam: 0 });
    expect(reforcado.custoAdicional).toBeGreaterThan(cenarios[0]!.custoAdicional);
  });
});

describe("simulação de ocupação", () => {
  it("recalcula metas do dia sem alterar o estado original", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.pax = 100;
    estado.days[0]!.morning = 50;
    const simulado = simularOcupacaoEquipe(estado, 0, 250);
    expect(simulado.days[0]!.pax).toBe(250);
    expect(simulado.days[0]!.morning).toBe(125);
    expect(estado.days[0]!.pax).toBe(100);
    expect(simulado.days[0]!.targets).toEqual(metasDoDia(125, 250, estado.matrix, estado.minimums));
  });

  it("detecta comandos de simulação de ocupação", () => {
    expect(detectarSimulacaoOcupacao("Simule uma ocupação de 250 hóspedes")).toBe(250);
    expect(detectarSimulacaoOcupacao("Quem pode substituir o Rômulo?")).toBeNull();
  });
});
