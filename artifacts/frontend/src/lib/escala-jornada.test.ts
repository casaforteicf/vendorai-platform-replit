import { describe, expect, it } from "vitest";
import { estadoInicial, horarioStaffNoDia, minutos } from "./escala-ab";
import { metricasJornada, otimizarJornadaDia, otimizarJornadaPeriodo } from "./escala-jornada";

describe("AJEscala — inteligência de jornada", () => {
  it("desloca o turno para cobrir a janela de demanda sem mudar folga nem jornada", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.targets = [1, 0, 0, 0, 0, 0, 0, 0];
    estado.staff = [{
      name: "A", role: "Cozinheiro", sector: "Cozinha", shift: "M", regime: "5x2 integral",
      start: "10:00", breakStart: "", breakEnd: "", end: "18:24", sunday: 1,
      schedule: estado.days.map(() => "T"),
    }];

    const antes = metricasJornada(estado, 0);
    const proposta = otimizarJornadaDia(estado, 0);

    expect(proposta.ajustes).toHaveLength(1);
    expect(proposta.antes.falta).toBeGreaterThan(0);
    expect(proposta.depois.falta).toBeLessThan(proposta.antes.falta);
    expect(proposta.depois.faltaQuadratica).toBeLessThanOrEqual(proposta.antes.faltaQuadratica);
    expect(proposta.estado.staff[0]!.schedule).toEqual(estado.staff[0]!.schedule);
    expect(proposta.estado.staff[0]!.overrides?.["2026-12-01"]).toBeDefined();

    const efetivo = horarioStaffNoDia(proposta.estado, proposta.estado.staff[0]!, 0);
    expect(minutos(efetivo.end) - minutos(efetivo.start)).toBe(504);
    expect(proposta.ajustes[0]!.mudancas.join(" | ")).toContain("Entrada");
  });

  it("remaneja intervalos para evitar dois colaboradores ausentes no mesmo horário", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.targets = [2, 0, 0, 0, 0, 0, 0, 0];
    estado.staff = ["A", "B"].map((name) => ({
      name, role: "Cozinheiro", sector: "Cozinha", shift: "M", regime: "5x2 integral",
      start: "07:30", breakStart: "13:00", breakEnd: "14:00", end: "16:54", sunday: 1,
      schedule: estado.days.map(() => "T"),
    }));

    const proposta = otimizarJornadaDia(estado, 0);

    expect(proposta.antes.picoFalta).toBe(2);
    expect(proposta.depois.picoFalta).toBeLessThan(proposta.antes.picoFalta);
    expect(proposta.depois.faltaQuadratica).toBeLessThan(proposta.antes.faltaQuadratica);
    expect(proposta.ajustes.some((a) => a.mudancas.some((m) => m.startsWith("Intervalo")))).toBe(true);
  });

  it("não altera quem já está exatamente dentro da demanda", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.targets = [1, 0, 0, 0, 0, 0, 0, 0];
    estado.staff = [{
      name: "A", role: "Cozinheiro", sector: "Cozinha", shift: "M", regime: "5x2 integral",
      start: "07:30", breakStart: "", breakEnd: "", end: "16:54", sunday: 1,
      schedule: estado.days.map(() => "T"),
    }];

    const proposta = otimizarJornadaDia(estado, 0);
    expect(proposta.ajustes).toHaveLength(0);
    expect(proposta.estado.staff[0]!.overrides).toBeUndefined();
  });

  it("não puxa o turno antes da abertura do setor só para reduzir excesso", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.targets = [0, 0, 1, 0, 0, 0, 0, 0]; // Salão M
    estado.staff = ["A", "B"].map((name) => ({
      name, role: "Garçom", sector: "Salão", shift: "M", regime: "5x2 integral",
      start: "06:00", breakStart: "10:30", breakEnd: "11:30", end: "15:24", sunday: 1,
      schedule: estado.days.map(() => "T"),
    }));

    const proposta = otimizarJornadaDia(estado, 0);
    expect(proposta.ajustes.length).toBeGreaterThan(0);
    for (const staff of proposta.estado.staff) {
      const efetivo = horarioStaffNoDia(proposta.estado, staff, 0);
      expect(minutos(efetivo.start)).toBeGreaterThanOrEqual(minutos("06:00"));
      expect(minutos(efetivo.end)).toBeLessThanOrEqual(minutos("23:20"));
    }
  });

  it("agrega dias no período e preserva a escala fora dos dias otimizados", () => {
    const estado = estadoInicial("2026-12-01");
    estado.days[0]!.targets = [1, 0, 0, 0, 0, 0, 0, 0];
    estado.staff = [{
      name: "A", role: "Cozinheiro", sector: "Cozinha", shift: "M", regime: "5x2 integral",
      start: "10:00", breakStart: "", breakEnd: "", end: "18:24", sunday: 1,
      schedule: estado.days.map(() => "T"),
    }];

    const periodo = otimizarJornadaPeriodo(estado, [0, 1, 1, 99]);
    expect(periodo.dias.map((d) => d.d)).toEqual([0, 1]);
    expect(periodo.dias[1]!.ajustes).toHaveLength(0);
    expect(periodo.ajustesTotal).toBeGreaterThan(0);
    expect(periodo.depois.falta).toBeLessThan(periodo.antes.falta);
    expect(estado.staff[0]!.overrides).toBeUndefined();
  });
});
