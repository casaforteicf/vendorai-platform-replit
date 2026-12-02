import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// Contrato do caso #3729: a listagem e as leituras por ID precisam usar a mesma
// regra de carteira. Duas definições de "administrador" faziam o lead aparecer
// na pipeline e o detalhe responder 403 ("Lead não encontrado" na tela).
const authSource = readFileSync(new URL("../middlewares/auth.ts", import.meta.url), "utf8");
const leadsSource = readFileSync(new URL("./leads.ts", import.meta.url), "utf8");
const routesSource = readFileSync(new URL("./index.ts", import.meta.url), "utf8");

describe("crm-visibility — contrato entre listagem e leitura por ID", () => {
  it("a listagem (buildUserFunctionFilter) usa a regra compartilhada", () => {
    const filter = authSource.split("export function buildUserFunctionFilter")[1] ?? "";
    expect(filter).toContain("isConfigurationAdmin(req.user)");
    expect(authSource).toContain("return seesWholeTenantWallet(user);");
  });

  it("leitura colaborativa no tenant e escrita por regra única", () => {
    const accessSource = readFileSync(new URL("../lib/lead-access.ts", import.meta.url), "utf8");
    // A escrita continua usando a carteira...
    expect(accessSource).toContain("seesWholeTenantWallet(viewer)");
    // ...e o anexo tem escopo próprio, colaborativo dentro do tenant.
    expect(accessSource).toContain('scope === "attachments"');
    expect(accessSource).toContain("decideLeadReadAccess");

    // A leitura por ID não pode voltar a bloquear por carteira dentro do tenant
    // (política de 02/12/2026: a carteira limita a lista, não o link do lead).
    const read = leadsSource.split('router.get("/leads/:id"')[1]?.split('router.patch("/leads/:id"')[0] ?? "";
    expect(read).not.toContain("!seesWholeTenantWallet(req.user) && lead.assignedTo");
    expect(read).toContain("representativeAccess");

    // A escrita não pode voltar a ter guarda própria divergente.
    const patch = leadsSource.split('router.patch("/leads/:id"')[1]?.split('router.patch("/leads/:id/representative-operator"')[0] ?? "";
    expect(patch).toContain("decideLeadWriteAccess(req");
    expect(patch).not.toContain('res.status(403).json({ error: "Access denied to this lead" });');
  });

  it("a troca de tenant é montada antes do /auth/:provider das integrações sociais", () => {
    const switchMount = routesSource.indexOf("router.use(tenantSwitchRouter);");
    const socialMount = routesSource.indexOf("router.use(socialIntegrationsRouter);");
    expect(switchMount).toBeGreaterThan(-1);
    expect(socialMount).toBeGreaterThan(-1);
    expect(switchMount).toBeLessThan(socialMount);
  });
});
