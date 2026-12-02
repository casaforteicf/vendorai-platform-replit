import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

/**
 * Contrato de erros: todo código que a API de negócios devolve precisa ter uma
 * entrada no catálogo do frontend (code → mensagem → ação). Código novo sem
 * tradução quebra este teste — é o que impede o usuário de ver "Error: X".
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const BACKEND = resolve(HERE, "../routes/deals.ts");
const CATALOG = resolve(HERE, "../../../frontend/src/lib/dealErrorCatalog.ts");

/** Códigos que não são de movimentação de negócio (importação/orçamento) — fora do catálogo. */
const UNMAPPED = new Set([
  "BUDGET_IMPORT_FILE_REQUIRED",
  "BUDGET_IMPORT_REVIEW_REQUIRED",
  "VEHICLE_RESERVATION_JUSTIFICATION_REQUIRED",
]);

function backendCodes(): string[] {
  const source = readFileSync(BACKEND, "utf8");
  return [...new Set([...source.matchAll(/(?:code|error):\s*"([A-Z][A-Z0-9_]{2,})"/g)].map((match) => match[1]))].sort();
}

function catalogCodes(): string[] {
  const source = readFileSync(CATALOG, "utf8");
  return [...new Set([...source.matchAll(/^ {2}([A-Z][A-Z0-9_]+):\s*\{/gm)].map((match) => match[1]))].sort();
}

describe("contrato de erros de negócio (API ↔ catálogo do frontend)", () => {
  it("mapeia todos os códigos da API de negócios", () => {
    const catalog = new Set(catalogCodes());
    const missing = backendCodes().filter((code) => !UNMAPPED.has(code) && !catalog.has(code));
    expect(missing, `Códigos sem tradução no frontend: ${missing.join(", ")}`).toEqual([]);
  });

  it("mantém os códigos críticos de movimentação no catálogo", () => {
    const catalog = new Set(catalogCodes());
    for (const code of [
      "MOVE_TARGET_REQUIRED",
      "INVALID_MOVE_REQUEST",
      "STAGE_IS_SENTINEL",
      "USE_RESUME_COMMERCIAL_ENDPOINT",
      "INVALID_TENANT_STAGE",
      "CARD_BACKWARD_FORBIDDEN",
      "CARD_CLOSED",
      "STAGE_RESPONSIBLE_REQUIRED",
      "INVALID_NEXT_OWNER",
      "DEAL_ARCHIVED",
      "DEAL_NOT_FOUND",
      "TENANT_FORBIDDEN",
    ]) {
      expect(catalog.has(code), `faltou ${code}`).toBe(true);
    }
  });

  it("não tem código duplicado no catálogo", () => {
    const source = readFileSync(CATALOG, "utf8");
    const codes = [...source.matchAll(/^ {2}([A-Z][A-Z0-9_]+):\s*\{/gm)].map((match) => match[1]);
    expect(codes.length).toBe(new Set(codes).size);
  });
});
