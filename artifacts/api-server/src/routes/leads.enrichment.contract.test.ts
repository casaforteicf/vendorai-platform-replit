import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// Contract regression: o enriquecimento é leitura externa + preenchimento
// revisado pelo usuário. Ele não pode virar escrita automática nem perder a
// checagem de acesso; os "Dados adicionais" precisam de rota própria porque o
// PATCH genérico bloqueia `metadata` de propósito.
const routes = readFileSync(new URL("./leads.ts", import.meta.url), "utf8");

describe("CRM enriquecimento do lead — contrato", () => {
  const enrichRoute = routes
    .split('router.post("/leads/:id/enrich"')[1]
    ?.split('const leadMetadataBodySchema')[0] ?? "";
  const metadataRoute = routes
    .split('router.patch("/leads/:id/dados-adicionais"')[1]
    ?.split('router.get("/leads/:id/representative-operators"')[0] ?? "";

  it("exige a mesma regra de acesso de escrita do lead", () => {
    expect(enrichRoute).toContain("resolveLeadWriteAccess");
    expect(metadataRoute).toContain("resolveLeadWriteAccess");
  });

  it("não grava no banco durante a busca de dados", () => {
    expect(enrichRoute).not.toContain("db.update(leadsTable)");
    expect(enrichRoute).toContain("enrichLead(");
  });

  it("grava dados adicionais só pelo merge que preserva chaves internas", () => {
    expect(metadataRoute).toContain("mergeLeadMetadata");
    expect(metadataRoute).toMatch(/\.update\(leadsTable\)/);
    expect(metadataRoute).toContain(".set({ metadata: merged.metadata, updatedAt: new Date() })");
  });
});
