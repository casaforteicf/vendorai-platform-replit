import { describe, expect, it } from "vitest";
import { parseAudienceSummary } from "./audience-summary";

describe("resumo da segmentação do anúncio", () => {
  it("transforma o texto corrido em rótulo e valor", () => {
    const entries = parseAudienceSummary(
      "Campanha: Aquisição de novas oportunidades · Público: novos clientes · Oferta: esquadrias de pvc · KPI: 20 leads",
    );
    expect(entries).toEqual([
      { label: "Campanha", value: "Aquisição de novas oportunidades" },
      { label: "Público", value: "novos clientes" },
      { label: "Oferta", value: "esquadrias de pvc" },
      { label: "KPI", value: "20 leads" },
    ]);
  });

  it("mantém no valor os dois-pontos que pertencem ao texto", () => {
    const entries = parseAudienceSummary("Objetivo: Anúncio de pesquisa 1: esquadrias de pvc");
    expect(entries).toEqual([{ label: "Objetivo", value: "Anúncio de pesquisa 1: esquadrias de pvc" }]);
  });

  it("colapsa a repetição que gerava a parede de texto", () => {
    const kpi = "Aumentar vendas para condomínio monticiano";
    const summary = `KPI: ${Array.from({ length: 60 }, () => kpi).join(" · ")}`;
    const entries = parseAudienceSummary(summary);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual({ label: "KPI", value: kpi });
  });

  it("não inventa rótulo quando o trecho é uma frase solta", () => {
    const entries = parseAudienceSummary("Remarketing comportamental: planejado");
    expect(entries).toEqual([{ label: "Remarketing comportamental", value: "planejado" }]);
    expect(parseAudienceSummary("")).toEqual([]);
    expect(parseAudienceSummary(null)).toEqual([]);
  });
});
