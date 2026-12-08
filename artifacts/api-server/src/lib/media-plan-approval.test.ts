import { describe, expect, it } from "vitest";
import type { MediaPlanConteudo, MediaPlanCampaign } from "@workspace/db";
import { planApprovalErrorMessage, planApprovalIssues } from "./media-plan-approval";

function campaign(overrides: Partial<MediaPlanCampaign> = {}): MediaPlanCampaign {
  return {
    id: "campanha-1",
    nome: "Aquisição de novas oportunidades",
    objetivo: "Gerar orçamentos",
    produtoServico: "Pacotes de hospedagem",
    publico: "Agências de viagens",
    oferta: "Solicitar orçamento",
    mensagemCentral: "Hospedagem para grupos",
    fase: "aquisição",
    inicioOffsetDias: 0,
    duracaoDias: 30,
    intensidadeGeografica: "media",
    regraComunicacaoGeografica: "Brasil",
    canais: [
      {
        canal: "Meta Ads",
        funcao: "Aquisição",
        etapaFunil: "topo",
        formatos: ["feed"],
        frequencia: "3x/semana",
        quantidadeMateriais: 4,
        kpiPrincipal: "CPL",
      },
    ],
    kpiPrincipal: "CPL",
    metaPrincipal: "40 orçamentos",
    materiaisPlanejados: 4,
    status: "planejada",
    ...overrides,
  };
}

function plan(overrides: Partial<MediaPlanConteudo> = {}): MediaPlanConteudo {
  return {
    diagnostico: "",
    pontosFortesAtuais: [],
    oportunidades: [],
    canais: [],
    pilaresConteudo: [],
    acoesImediatas: [],
    campanhas: [campaign()],
    ...overrides,
  } as MediaPlanConteudo;
}

describe("aprovação do Plano de Mídia", () => {
  it("aprova plano de um único canal quando a campanha tem canal e material previsto", () => {
    // Um hotel pode trabalhar só com Meta Ads + site; a regra antiga exigia
    // Google, Meta, WhatsApp/e-mail e site/blog e travava o fluxo.
    expect(planApprovalIssues(plan())).toEqual([]);
  });

  it("recusa plano sem campanhas com mensagem acionável", () => {
    const issues = planApprovalIssues(plan({ campanhas: [] }));
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toMatch(/não tem campanhas/i);
  });

  it("aponta a campanha que está sem canais", () => {
    const issues = planApprovalIssues(plan({ campanhas: [campaign({ canais: [] })] }));
    expect(issues).toHaveLength(1);
    expect(issues[0].campaignId).toBe("campanha-1");
    expect(issues[0].message).toContain("Aquisição de novas oportunidades");
    expect(issues[0].message).toMatch(/sem canais/i);
  });

  it("aponta quais canais estão sem materiais previstos", () => {
    const issues = planApprovalIssues(plan({
      campanhas: [campaign({
        canais: [
          { ...campaign().canais[0], canal: "Meta Ads", quantidadeMateriais: 0 },
          { ...campaign().canais[0], canal: "Blog/SEO", quantidadeMateriais: 2 },
        ],
      })],
    }));
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain("Meta Ads");
    expect(issues[0].message).not.toContain("Blog/SEO");
  });

  it("resume a primeira pendência e a quantidade restante no erro", () => {
    const issues = planApprovalIssues(plan({
      campanhas: [
        campaign({ id: "a", nome: "Campanha A", canais: [] }),
        campaign({ id: "b", nome: "Campanha B", canais: [] }),
      ],
    }));
    expect(planApprovalErrorMessage(issues)).toContain("Campanha A");
    expect(planApprovalErrorMessage(issues)).toContain("+1 pendência");
  });
});
