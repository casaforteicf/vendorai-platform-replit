import { describe, expect, it } from "vitest";
import { buildCampaignCoverPrompt } from "./media-plan-campaign-cover";

const BRIEF = {
  nome: "Aquisição de novas oportunidades",
  produtoServico: "esquadrias de PVC",
  publico: "arquitetos e construtoras de Santa Catarina",
  oferta: "solicitar orçamento",
  mensagemCentral: "mostrar a obra real com esquadrias instaladas",
  regiao: "Grande Florianópolis",
};

describe("prompt da capa de campanha", () => {
  it("usa o briefing real da campanha", () => {
    const prompt = buildCampaignCoverPrompt(BRIEF);
    expect(prompt).toContain("esquadrias de PVC");
    expect(prompt).toContain("arquitetos e construtoras de Santa Catarina");
    expect(prompt).toContain("solicitar orçamento");
    expect(prompt).toContain("Grande Florianópolis");
    expect(prompt).toContain("Aquisição de novas oportunidades");
  });

  it("proíbe texto, logo e prova inventada na imagem", () => {
    const prompt = buildCampaignCoverPrompt(BRIEF);
    expect(prompt).toMatch(/nenhum texto/i);
    expect(prompt).toMatch(/logotipo/i);
    expect(prompt).toMatch(/marca d'água/i);
    expect(prompt).toMatch(/não inventar preços/i);
  });

  it("repara texto repetido vindo de plano contaminado", () => {
    const repeated = Array.from({ length: 40 }, () => "Aumentar vendas para condomínio monticiano").join(" · ");
    const prompt = buildCampaignCoverPrompt({ ...BRIEF, mensagemCentral: repeated });
    expect(prompt.match(/Aumentar vendas para condomínio monticiano/g)).toHaveLength(1);
  });

  it("cai para o nome da campanha quando não há produto e aceita direção extra", () => {
    const prompt = buildCampaignCoverPrompt({ nome: "Campanha de inverno" }, "fundo escuro, luz lateral");
    expect(prompt).toContain("Campanha de inverno");
    expect(prompt).toContain("fundo escuro, luz lateral");
  });

  it("limita a direção extra e não gera prompt vazio", () => {
    const prompt = buildCampaignCoverPrompt({}, "x".repeat(900));
    expect(prompt.length).toBeGreaterThan(80);
    expect(prompt).not.toContain("x".repeat(500));
  });
});
