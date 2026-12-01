import { describe, expect, it } from "vitest";
import { buildAdsAudiencePlan, repairStoredAudiencePlan } from "./ad-audience-plan";

const KPI = "Aumentar vendas para condomínio monticiano";
const WALL = Array.from({ length: 60 }, () => KPI).join(" · ");

describe("plano de segmentação do anúncio", () => {
  it("não deixa o KPI repetido contaminar o resumo", () => {
    const plan = buildAdsAudiencePlan({
      marketingContext: {
        campaignName: "Anúncio de pesquisa 1: esquadrias de pvc",
        productNames: ["esquadrias de pvc"],
        audienceSegment: "novos clientes",
        audienceNiche: "novos clientes",
        campaignGoal: "Aquisição de novas oportunidades",
        primaryKpi: WALL,
      },
    } as any);

    expect(plan?.summary).toContain(`KPI: ${KPI}`);
    expect(plan?.summary.match(/Aumentar vendas para condomínio monticiano/g)).toHaveLength(1);
    expect(plan?.summary.length).toBeLessThanOrEqual(1400);
  });

  it("repara plano já salvo com repetição, sem alterar o objeto quando está limpo", () => {
    const stored = {
      campaignControl: { objective: "lead" },
      audiencePlan: {
        summary: `Campanha: X · KPI: ${WALL}`,
        google: { keywords: [] },
        meta: { interestQueries: [] },
        remarketing: { strategy: "continuous_lead_journey", rules: [], principle: "p" },
      },
    };

    const repaired = repairStoredAudiencePlan(stored);
    expect(repaired).not.toBe(stored);
    expect(repaired.audiencePlan.summary).toBe("Campanha: X · KPI: Aumentar vendas para condomínio monticiano");
    // outros campos preservados
    expect(repaired.campaignControl).toEqual({ objective: "lead" });

    expect(repairStoredAudiencePlan(repaired)).toBe(repaired);
  });

  it("é tolerante a entrada sem plano", () => {
    expect(repairStoredAudiencePlan(null)).toBeNull();
    const plain = { a: 1 };
    expect(repairStoredAudiencePlan(plain)).toBe(plain);
  });
});

describe("higiene das palavras-chave do anúncio", () => {
  it("não deixa rótulo de plano vazar como termo de pesquisa", () => {
    const plan = buildAdsAudiencePlan({
      marketingContext: {
        campaignName: "Aquisição de novas oportunidades",
        productNames: ["esquadrias de pvc"],
        audienceSegment: "novos clientes",
        audienceNiche: "Google Search · Extensões/ativos 5: esquadrias de pvc para intenção de alta conversão",
        campaignGoal: "Aquisição de novas oportunidades",
      },
    } as any);

    expect(plan?.google.keywords.length).toBeGreaterThan(0);
    for (const keyword of plan!.google.keywords) {
      expect(keyword).not.toContain(":");
      expect(keyword).not.toContain("·");
    }
    expect(plan!.google.keywords.some((keyword) => keyword.includes("esquadrias de pvc"))).toBe(true);
  });
});
