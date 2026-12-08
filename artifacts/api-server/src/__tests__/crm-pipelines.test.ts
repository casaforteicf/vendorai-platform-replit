import { describe, expect, it } from "vitest";
import {
  canManageCrmConfig,
  isTerminalStageKey,
  validateStageRemoval,
} from "../lib/crm-pipeline-config";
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
  ];

  it("protege ganho e perdido para não quebrar a semântica", () => {
    expect(isTerminalStageKey("ganho")).toBe(true);
    const decision = validateStageRemoval({ stageKey: "perdido", negocios: 0, destinos });
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.code).toBe("PIPELINE_TERMINAL_STAGE_PROTECTED");
  });

  it("não retira etapa padrão do sistema (renomear/reordenar continua)", () => {
    const decision = validateStageRemoval({
      stageKey: "qualificado",
      pipeline: "comercial",
      isSystem: true,
      negocios: 0,
      destinos,
    });
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.code).toBe("PIPELINE_SYSTEM_STAGE_PROTECTED");
  });

  it("protege entrega e demais etapas terminais (ganho/perdido/entrega)", () => {
    for (const stageKey of ["ganho", "perdido", "entregue"]) {
      const decision = validateStageRemoval({ stageKey, pipeline: "comercial", negocios: 0, destinos });
      expect(decision.ok).toBe(false);
      if (!decision.ok) expect(decision.code).toBe("PIPELINE_TERMINAL_STAGE_PROTECTED");
    }
  });

  it("protege encerramentos das pipelines operacionais e do Scout", () => {
    for (const [pipeline, stageKey] of [["execucao", "concluido"], ["suporte", "fechamento_assistencia"], ["scout", "convertida"]] as const) {
      const decision = validateStageRemoval({ stageKey, pipeline, negocios: 0, destinos });
      expect(decision.ok).toBe(false);
      if (!decision.ok) expect(decision.code).toBe("PIPELINE_TERMINAL_STAGE_PROTECTED");
    }
  });

  it("protege a etapa de entrada da pipeline", () => {
    const decision = validateStageRemoval({ stageKey: "novo", pipeline: "comercial", negocios: 0, destinos });
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.code).toBe("PIPELINE_ENTRY_STAGE_PROTECTED");
  });

  it("retira etapa vazia sem exigir destino", () => {
    expect(validateStageRemoval({ stageKey: "proposta", negocios: 0, destinos }))
      .toEqual({ ok: true, destinoKey: null });
  });

  it("exige destino quando há negócios na etapa", () => {
    const decision = validateStageRemoval({ stageKey: "proposta", negocios: 3, destinos });
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(decision.code).toBe("PIPELINE_STAGE_INVALID_DESTINATION");
  });

  it("aceita destino ativo da mesma pipeline e devolve a chave", () => {
    expect(validateStageRemoval({ stageKey: "proposta", negocios: 3, destinos, destinoKey: "negociacao" }))
      .toEqual({ ok: true, destinoKey: "negociacao" });
  });

  it("recusa mover negócios para ganho/perdido sem fechamento", () => {
    const decision = validateStageRemoval({
      stageKey: "proposta",
      negocios: 3,
      destinos: [{ key: "ganho", label: "Ganho" }],
      destinoKey: "ganho",
    });
    // ganho não entra em `destinos` pela regra; a chave inválida é recusada.
    expect(decision.ok).toBe(false);
    if (!decision.ok) expect(["PIPELINE_STAGE_INVALID_DESTINATION", "PIPELINE_STAGE_TERMINAL_DESTINATION"]).toContain(decision.code);
  });
});
