import { describe, expect, it } from "vitest";
import { clampText, collapseRepeatedSegments, sanitizeCampaignText } from "./text-sanity";

describe("saneamento de texto do marketing", () => {
  it("colapsa o KPI repetido que apareceu no card de segmentação", () => {
    const kpi = "Aumentar vendas para condomínio monticiano";
    const repeated = Array.from({ length: 80 }, () => kpi).join(" · ");
    expect(collapseRepeatedSegments(repeated)).toBe(kpi);
  });

  it("colapsa repetição com quebra de linha e outros separadores", () => {
    expect(collapseRepeatedSegments("Leads\nLeads\nLeads")).toBe("Leads");
    expect(collapseRepeatedSegments("CPL | CPL | CPA")).toBe("CPL | CPA");
    expect(collapseRepeatedSegments("a; a; a; b")).toBe("a; b");
  });

  it("colapsa repetição periódica sem separador", () => {
    expect(collapseRepeatedSegments("gerar leadsgerar leadsgerar leads")).toBe("gerar leads");
  });

  it("preserva texto legítimo e não reordena nada", () => {
    const summary = "Campanha: Aquisição · Público: novos clientes · Oferta: esquadrias de pvc · KPI: 20 leads";
    expect(collapseRepeatedSegments(summary)).toBe("Campanha: Aquisição · Público: novos clientes · Oferta: esquadrias de pvc · KPI: 20 leads");
    expect(collapseRepeatedSegments("")).toBe("");
    expect(collapseRepeatedSegments(null)).toBe("");
  });

  it("corta excesso sem quebrar palavra", () => {
    const text = "Aumentar vendas para condomínio monticiano com foco em reforma";
    const clamped = clampText(text, 24);
    expect(clamped.endsWith("…")).toBe(true);
    expect(clamped.length).toBeLessThanOrEqual(24);
    expect(clamped).not.toContain("condomíni…");
    expect(clampText("curto", 50)).toBe("curto");
  });

  it("sanitiza combinando repetição + limite", () => {
    const kpi = "Aumentar vendas para condomínio monticiano";
    const repeated = Array.from({ length: 40 }, () => kpi).join(" · ");
    expect(sanitizeCampaignText(repeated, 160)).toBe(kpi);
    expect(sanitizeCampaignText(repeated, 20)).toBe("Aumentar vendas…");
  });
});
