import { describe, expect, it } from "vitest";
import {
  capacidadeOciosa,
  detectarConflitos,
  planejarRetroativamente,
  type EtapaProducao,
} from "./cronograma.js";

describe("programação retroativa da produção", () => {
  const etapas: EtapaProducao[] = [
    { id: "marinada", nome: "Marinada", duracaoMin: 720 },
    { id: "coccao", nome: "Cocção", duracaoMin: 120, dependeDe: ["marinada"], equipamentoId: "forno-1", higienizacaoMin: 20 },
    { id: "finalizacao", nome: "Finalização", duracaoMin: 30, dependeDe: ["coccao"] },
  ];

  it("termina a última etapa no horário do serviço", () => {
    const cronograma = planejarRetroativamente({ inicioServico: "2026-11-28T12:00", etapas });
    const finalizacao = cronograma.etapas.find((etapa) => etapa.id === "finalizacao")!;
    expect(finalizacao.fim).toBe("2026-11-28T12:00");
    expect(finalizacao.inicio).toBe("2026-11-28T11:30");
  });

  it("coloca a marinada na véspera e lista o dia anterior", () => {
    const cronograma = planejarRetroativamente({ inicioServico: "2026-11-28T12:00", etapas });
    const marinada = cronograma.etapas.find((etapa) => etapa.id === "marinada")!;
    expect(marinada.inicio).toBe("2026-11-27T21:30");
    expect(cronograma.diasAnteriores).toEqual(["2026-11-27"]);
  });

  it("aponta sobreposição do mesmo equipamento", () => {
    const cronograma = planejarRetroativamente({
      inicioServico: "2026-11-28T12:00",
      etapas: [
        { id: "a", nome: "Assar A", duracaoMin: 60, equipamentoId: "forno-1" },
        { id: "b", nome: "Assar B", duracaoMin: 60, equipamentoId: "forno-1" },
      ],
    });
    expect(cronograma.conflitos.length).toBeGreaterThan(0);
    expect(cronograma.conflitos[0]!.equipamentoId).toBe("forno-1");
  });

  it("respeita a higienização entre ciclos", () => {
    const programadas = [
      { id: "a", nome: "A", inicio: "2026-11-28T08:00", fim: "2026-11-28T09:00", fimComHigienizacao: "2026-11-28T09:30", equipamentoId: "forno-1", diasAntesDoServico: 0 },
      { id: "b", nome: "B", inicio: "2026-11-28T09:15", fim: "2026-11-28T10:00", fimComHigienizacao: "2026-11-28T10:15", equipamentoId: "forno-1", diasAntesDoServico: 0 },
    ];
    expect(detectarConflitos(programadas)).toHaveLength(1);
  });

  it("detecta dependência circular em vez de entrar em loop", () => {
    expect(() => planejarRetroativamente({
      inicioServico: "2026-11-28T12:00",
      etapas: [
        { id: "a", nome: "A", duracaoMin: 10, dependeDe: ["b"] },
        { id: "b", nome: "B", duracaoMin: 10, dependeDe: ["a"] },
      ],
    })).toThrow(/circular/i);
  });

  it("calcula janela ociosa do equipamento", () => {
    const livres = capacidadeOciosa({
      equipamentoId: "forno-1",
      janelaInicio: "2026-11-28T06:00",
      janelaFim: "2026-11-28T12:00",
      ocupacoes: [{ inicio: "2026-11-28T08:00", fim: "2026-11-28T09:00" }],
    });
    expect(livres.map((item) => [item.inicio, item.fim])).toEqual([
      ["2026-11-28T06:00", "2026-11-28T08:00"],
      ["2026-11-28T09:00", "2026-11-28T12:00"],
    ]);
  });
});
