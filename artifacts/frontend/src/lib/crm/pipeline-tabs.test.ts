import { describe, expect, it } from "vitest";
import { buildPipelineTabs, type PipelineCatalogTab, type PipelineTabRow } from "./pipeline-tabs";

const catalog: PipelineCatalogTab[] = [
  { key: "comercial", label: "Comercial", href: "/deals" },
  { key: "execucao", label: "Execução / Pedidos", href: "/pipeline-operacional/execucao" },
  { key: "suporte", label: "Suporte / Assistência", href: "/pipeline-operacional/suporte" },
  { key: "scout", label: "Scout", href: "/scout/pipeline" },
];

function row(overrides: Partial<PipelineTabRow> = {}): PipelineTabRow {
  return { key: "comercial", label: "Comercial", ordem: 0, archivedAt: null, ...overrides };
}

describe("abas de pipeline por tenant", () => {
  it("usa nome e ordem do tenant", () => {
    const tabs = buildPipelineTabs([
      row({ key: "suporte", label: "Assistência técnica", ordem: 0 }),
      row({ key: "comercial", label: "Vendas", ordem: 1 }),
    ], catalog);
    expect(tabs.slice(0, 2).map((tab) => tab.label)).toEqual(["Assistência técnica", "Vendas"]);
    expect(tabs[1].href).toBe("/deals");
  });

  it("oculta pipeline arquivada sem perder os módulos não provisionados", () => {
    const tabs = buildPipelineTabs([
      row({ key: "scout", label: "Scout", ordem: 0, archivedAt: "2026-12-08T12:00:00.000Z" }),
    ], catalog);
    expect(tabs.some((tab) => tab.key === "scout")).toBe(false);
    expect(tabs.map((tab) => tab.key)).toContain("execucao");
    // Mesmo aberto direto na URL, a pipeline arquivada não volta para a navegação.
    expect(buildPipelineTabs([
      row({ key: "scout", archivedAt: "2026-12-08T12:00:00.000Z" }),
    ], catalog, "scout").some((tab) => tab.key === "scout")).toBe(false);
  });

  it("mantém a aba ativa mesmo quando a configuração ainda não chegou", () => {
    const tabs = buildPipelineTabs([], catalog, "suporte");
    expect(tabs.map((tab) => tab.key)).toContain("suporte");
  });
});
