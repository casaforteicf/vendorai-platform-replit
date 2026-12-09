import { describe, expect, it } from "vitest";
import { applyLeadEnrichment, enrichmentSummary, type LeadDadosDraft, type LeadEnrichmentResult } from "./lead-enrichment";

const baseDraft: LeadDadosDraft = {
  nome: "Vianatur",
  telefone: "",
  email: "",
  empresa: "",
  cnpj: "",
  companyId: "company-antiga",
  endereco: "",
  assignedTo: "",
  objetivo: "",
  urgencia: "",
  logoUrl: "",
  websiteUrl: "",
  instagramHandle: "",
  extraFields: [],
};

const result: LeadEnrichmentResult = {
  generatedAt: "2026-12-08T20:00:00.000Z",
  sources: [{ id: "cnpj", label: "Receita Federal (CNPJ)", status: "ok" }],
  fields: {
    empresa: "Vianatur Turismo",
    cnpj: "11222333000181",
    telefone: "(49) 99999-9999",
    email: "contato@vianatur.com.br",
    endereco: "Rua X, 100, Centro, Irani - SC",
    websiteUrl: "https://vianatur.com.br",
    instagramHandle: "vianatur",
    objetivo: "Atividade: Transporte rodoviário de passageiros",
  },
  extraFields: [
    { key: "cnpj_situacao", value: "ATIVA" },
    { key: "instagram_perfil", value: "@vianatur" },
  ],
  evidence: [
    { label: "Razão social", value: "Vianatur Turismo LTDA", source: "cnpj" },
  ],
};

describe("applyLeadEnrichment", () => {
  it("preenche campos vazios e desfaz vínculo de empresa antiga", () => {
    const applied = applyLeadEnrichment(baseDraft, result);

    expect(applied.draft.empresa).toBe("Vianatur Turismo");
    expect(applied.draft.cnpj).toBe("11222333000181");
    expect(applied.draft.telefone).toBe("(49) 99999-9999");
    expect(applied.draft.instagramHandle).toBe("vianatur");
    expect(applied.draft.companyId).toBe("");
    expect(applied.filled).toContain("Empresa");
    expect(applied.extraAdded).toBe(2);
  });

  it("nunca sobrescreve o que o usuário digitou", () => {
    const draft = { ...baseDraft, empresa: "Nome corrigido por mim", objetivo: "Quer trocar a frota" };

    const applied = applyLeadEnrichment(draft, result);

    expect(applied.draft.empresa).toBe("Nome corrigido por mim");
    expect(applied.draft.objetivo).toBe("Quer trocar a frota");
    expect(applied.kept).toEqual(expect.arrayContaining(["Empresa", "Objetivo"]));
    expect(applied.filled).not.toContain("Empresa");
  });

  it("não duplica dado adicional que já existe", () => {
    const draft = { ...baseDraft, extraFields: [{ key: "cnpj_situacao", value: "BAIXADA" }] };

    const applied = applyLeadEnrichment(draft, result);

    expect(applied.draft.extraFields).toEqual([
      { key: "cnpj_situacao", value: "BAIXADA" },
      { key: "instagram_perfil", value: "@vianatur" },
    ]);
    expect(applied.extraAdded).toBe(1);
  });

  it("resume o que foi aplicado", () => {
    const applied = applyLeadEnrichment(baseDraft, result);
    expect(enrichmentSummary(applied)).toContain("campo(s) preenchido(s)");
    expect(enrichmentSummary(applied)).toContain("dado(s) adicional(is)");
  });

  it("não altera nada quando não há dado novo", () => {
    const applied = applyLeadEnrichment(baseDraft, { ...result, fields: {}, extraFields: [] });
    expect(applied.draft).toEqual(baseDraft);
    expect(enrichmentSummary(applied)).toContain("Nenhum campo vazio");
  });
});
