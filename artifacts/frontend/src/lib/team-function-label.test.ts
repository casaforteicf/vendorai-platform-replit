import { describe, expect, it } from "vitest";
import { resolveTeamMemberFunctionLabel, type TeamUserFunction } from "./team-function-label";

const FUNCTIONS: TeamUserFunction[] = [
  { id: "fn-adm", name: "Administrador", systemKey: "administrador" },
  { id: "fn-orc", name: "Orçamentista", systemKey: null },
  { id: "fn-vend", name: "Vendas externas", systemKey: "vendedor" },
];

describe("resolveTeamMemberFunctionLabel", () => {
  it("usa o nome da função personalizada (caso Edinara/Orçamentista)", () => {
    expect(resolveTeamMemberFunctionLabel(
      { userFunction: "outro", platformRole: "tenant_seller", customFunctionId: "fn-orc" },
      FUNCTIONS,
    )).toBe("Orçamentista");
  });

  it("respeita o nome configurado para uma função nativa", () => {
    expect(resolveTeamMemberFunctionLabel(
      { userFunction: "vendedor", platformRole: "tenant_seller" },
      FUNCTIONS,
    )).toBe("Vendas externas");
  });

  it("não rotula como Vendedor quem tem outra função nativa", () => {
    expect(resolveTeamMemberFunctionLabel(
      { userFunction: "financeiro", platformRole: "member" },
      FUNCTIONS,
    )).toBe("Financeiro");
    expect(resolveTeamMemberFunctionLabel(
      { userFunction: "administrador", platformRole: "tenant_admin" },
      FUNCTIONS,
    )).toBe("Administrador");
  });

  it("cai no rótulo padrão quando a lista de funções ainda não chegou", () => {
    expect(resolveTeamMemberFunctionLabel(
      { userFunction: "outro", platformRole: "member", customFunctionId: "fn-orc" },
      [],
    )).toBe("Outro");
    expect(resolveTeamMemberFunctionLabel(
      { userFunction: undefined, platformRole: undefined },
      [],
    )).toBe("Outro");
  });
});
