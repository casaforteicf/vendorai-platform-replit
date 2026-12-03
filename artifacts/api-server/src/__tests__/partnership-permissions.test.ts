import { describe, expect, it } from "vitest";
import { resolveStagePermissions, shouldEndParticipation } from "../lib/partnership-permissions.js";

describe("permissões por etapa de parceria", () => {
  it("usa a sobrescrita da etapa quando existir", () => {
    expect(resolveStagePermissions(["view_lead", "move_pipeline"], { proposta: ["view_lead", "create_proposal"] }, "proposta"))
      .toEqual(["view_lead", "create_proposal"]);
  });

  it("cai para o padrão quando a etapa não tem sobrescrita", () => {
    expect(resolveStagePermissions(["view_lead", "move_pipeline"], { proposta: ["view_lead"] }, "negociacao"))
      .toEqual(["view_lead", "move_pipeline"]);
  });

  it("nunca delega fechar negócio ao parceiro e remove duplicatas", () => {
    expect(resolveStagePermissions(["close_deal", "view_lead", "view_lead"], null, "novo"))
      .toEqual(["view_lead"]);
    expect(resolveStagePermissions([], { ganho: ["close_deal", "view_lead"] }, "ganho")).toEqual(["view_lead"]);
  });

  it("marca etapas terminais que encerram a participação", () => {
    expect(shouldEndParticipation("ganho")).toBe(true);
    expect(shouldEndParticipation("entregue")).toBe(true);
    expect(shouldEndParticipation("negociacao")).toBe(false);
    expect(shouldEndParticipation(null)).toBe(false);
  });
});
