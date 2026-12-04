import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// Contrato do caso #3729: a listagem e as leituras por ID precisam usar a mesma
// regra de carteira. Duas definições de "administrador" faziam o lead aparecer
// na pipeline e o detalhe responder 403 ("Lead não encontrado" na tela).
//
// CRM-ACESSO-ETAPAS (2026-12-04): a regra passou a ter duas metades — carteira
// própria + etapas liberadas para a função. A listagem aplica a segunda metade
// via `buildStageLeadScopeCondition` e as leituras/mutações por ID via
// `canAccessCrmRecord`; este contrato garante que ninguém volte a inventar uma
// terceira regra local.
const authSource = readFileSync(new URL("../middlewares/auth.ts", import.meta.url), "utf8");
const leadsSource = readFileSync(new URL("./leads.ts", import.meta.url), "utf8");
const routesSource = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
const stageAccessSource = readFileSync(new URL("../lib/crm-stage-access.ts", import.meta.url), "utf8");

describe("crm-visibility — contrato entre listagem e leitura por ID", () => {
  it("a listagem (buildUserFunctionFilter) usa a regra compartilhada", () => {
    const filter = authSource.split("export function buildUserFunctionFilter")[1] ?? "";
    expect(filter).toContain("isConfigurationAdmin(req.user)");
    expect(filter).toContain("buildStageLeadScopeCondition");
    expect(authSource).toContain("return seesWholeTenantWallet(user);");
  });

  it("o detalhe do lead continua colaborativo dentro do tenant (política de 02/12/2026)", () => {
    const read = leadsSource.split('router.get("/leads/:id"')[1]?.split('router.patch("/leads/:id"')[0] ?? "";
    // A carteira limita a LISTA; abrir o lead por link não é bloqueado.
    expect(read).not.toContain("assignedTo !== req.user?.sub");
  });

  it("o histórico do lead usa a regra compartilhada (carteira + etapa liberada)", () => {
    const history = leadsSource.split('router.get("/leads/:id/responsavel-historico"')[1]?.split('router.')[0] ?? "";
    expect(history).toContain("canAccessCrmRecord(req,");
  });

  it("a regra única considera admin, carteira própria e etapa liberada", () => {
    const canAccess = stageAccessSource.split("export async function canAccessCrmRecord")[1] ?? "";
    expect(canAccess).toContain("seesWholeTenantWallet(user)");
    expect(canAccess).toContain("assignedTo");
    expect(canAccess).toContain("leadInAuthorizedStage");
  });

  it("a troca de tenant é montada antes do /auth/:provider das integrações sociais", () => {
    const switchMount = routesSource.indexOf("router.use(tenantSwitchRouter);");
    const socialMount = routesSource.indexOf("router.use(socialIntegrationsRouter);");
    expect(switchMount).toBeGreaterThan(-1);
    expect(socialMount).toBeGreaterThan(-1);
    expect(switchMount).toBeLessThan(socialMount);
  });
});
