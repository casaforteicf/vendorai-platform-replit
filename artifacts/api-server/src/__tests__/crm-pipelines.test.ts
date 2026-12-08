import { describe, expect, it } from "vitest";
import { canManageCrmConfig, validateStageRemoval } from "../lib/crm-pipeline-config";
import { CRM_PIPELINE_CATALOG, crmPipelineCatalogOrder, crmPipelineHref, isCrmPipelineKey } from "@workspace/vendor-brain/crm-pipelines";

describe("catálogo de pipelines do CRM", () => {
  it("mantém as seis pipelines atuais com chave estável", () => {
    expect(CRM_PIPELINE_CATALOG.map((entry) => entry.key)).toEqual([
      "comercial",
      "execucao",
      "suporte",
      "aquecimento",
      "parceiros",
      "scout",
    ]);
    expect(crmPipelineHref("execucao")).toBe("/pipeline-operacional/execucao");
  });

  it("ordena pela posição do catálogo e rejeita chave inventada", () => {
    expect(crmPipelineCatalogOrder(["scout", "comercial"])).toEqual(["comercial", "scout"]);
    expect(isCrmPipelineKey("comercial")).toBe(true);
    expect(isCrmPipelineKey("pipeline-nova")).toBe(false);
  });
});

describe("permissão de gestão do CRM", () => {
  it("aceita somente o administrador do tenant", () => {
    expect(canManageCrmConfig({ user: { platformRole: "tenant_admin", tenantId: "t1" } }, "t1")).toBe(true);
    expect(canManageCrmConfig({ user: { userFunction: "administrador", tenantId: "t1" } }, "t1")).toBe(true);
  });

  it("não deixa o super admin da plataforma alterar a configuração do tenant", () => {
    expect(canManageCrmConfig({ user: { platformRole: "super_admin" } }, "t1")).toBe(false);
  });

  it("não deixa um admin de outro tenant alterar a configuração", () => {
    expect(canManageCrmConfig({ user: { platformRole: "tenant_admin", tenantId: "t2" } }, "t1")).toBe(false);
  });

  it("recusa perfis operacionais", () => {
    expect(canManageCrmConfig({ user: { platformRole: "tenant_user", userFunction: "vendedor" } })).toBe(false);
    expect(canManageCrmConfig({ user: {} })).toBe(false);
  });
});

describe("retirada de etapa com movimentação", () => {
  const destinos = [
    { key: "qualificado", label: "Qualificado" },
    { key: "negociacao", label: "Negociação" },
    { key: "entregue", label: "Entregue" },
  ];

  it("permite retirar qualquer etapa, inclusive padrão do sistema", () => {
    for (const stageKey of ["qualificado", "ganho", "perdido", "entregue", "novo"]) {
      expect(validateStageRemoval({ stageKey, pipeline: "comercial", isSystem: true, negocios: 0, destinos }))
        .toEqual({ ok: true, destinoKey: null });
    }
  });

  it("exige destino quando há registros na etapa", () => {
    const decision = validateStageRemoval({ stageKey: "entregue", pipeline: "comercial", isSystem: true, negocios: 2, destinos });
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.code).toBe("PIPELINE_STAGE_INVALID_DESTINATION");
  });

  it("aceita qualquer outra etapa da pipeline como destino", () => {
    expect(validateStageRemoval({ stageKey: "entregue", pipeline: "comercial", negocios: 2, destinos, destinoKey: "negociacao" }))
      .toEqual({ ok: true, destinoKey: "negociacao" });
    expect(validateStageRemoval({ stageKey: "entregue", pipeline: "comercial", negocios: 2, destinos, destinoKey: "inexistente" }))
      .toEqual({ ok: false, code: "PIPELINE_STAGE_INVALID_DESTINATION", error: expect.any(String) });
  });
});
