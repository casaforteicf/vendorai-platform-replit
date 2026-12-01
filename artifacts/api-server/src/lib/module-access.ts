/**
 * Módulos padrão por função do usuário — espelho do mapa do frontend
 * (`artifacts/frontend/src/lib/moduleAccess.ts`). Precisa ficar igual: o
 * frontend decide o que mostrar no menu e o backend decide o que responder,
 * e uma divergência entre os dois aparece como "menu mostra e a API bloqueia".
 *
 * Importante (2026-12-01): antes desta versão, `users.permissions = null`
 * significava "sem trava" no servidor — ou seja, usuário sem configuração
 * tinha acesso a TODOS os módulos, mesmo que a função dele fosse financeiro ou
 * entrega. Agora `null` significa "segue o padrão da função" e o padrão é
 * aplicado no backend também. O administrador continua podendo trocar módulo a
 * módulo na tela de usuários (aba Acessos) — a troca vira permissão explícita e
 * passa a valer no lugar do padrão.
 */

export const GENERAL_MODULES = [
  "dashboard",
  "leads",
  "prospector",
  "deals",
  "conversations",
  "agenda",
  "deliveries",
  "proposals",
  "catalog",
  "erp",
  "agents",
  "knowledge",
  "analytics",
  "team",
  "settings",
  "content",
  "revenue_scout",
] as const;

export const PHARMACY_MODULE = "pharmacy";

export const DEFAULT_MODULES_BY_FUNCTION: Record<string, string[]> = {
  administrador: [...GENERAL_MODULES],
  vendedor: ["dashboard", "leads", "prospector", "deals", "conversations", "agenda", "proposals", "catalog"],
  representante_comercial: ["dashboard", "leads", "prospector", "deals", "conversations", "agenda", "proposals", "catalog"],
  financeiro: ["dashboard", "deals", "proposals", "catalog", "erp", "analytics"],
  suporte: ["dashboard", "leads", "prospector", "conversations", "agenda", "knowledge"],
  entrega: ["dashboard", "deals", "deliveries", "proposals"],
  outro: ["dashboard", "leads", "prospector", "deals", "conversations", "agenda", "proposals", "catalog", "erp", "analytics", "revenue_scout"],
};

const PHARMACY_DEFAULT_FUNCTIONS = new Set(["administrador", "vendedor", "representante_comercial", "outro"]);

function normalizeVertical(vertical?: string | null): string {
  return (vertical ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export function isPharmacyVertical(vertical?: string | null): boolean {
  return normalizeVertical(vertical) === "farmacia";
}

export function defaultModulesForFunction(
  userFunction?: string | null,
  tenantVertical?: string | null,
): string[] {
  const fn = userFunction && userFunction.length ? userFunction : "outro";
  const modules = [...(DEFAULT_MODULES_BY_FUNCTION[fn] ?? DEFAULT_MODULES_BY_FUNCTION.outro)];

  if (isPharmacyVertical(tenantVertical) && PHARMACY_DEFAULT_FUNCTIONS.has(fn) && !modules.includes(PHARMACY_MODULE)) {
    modules.push(PHARMACY_MODULE);
  }

  return modules;
}

/**
 * Permissões que valem de fato para o usuário: as explícitas (quando o admin
 * já configurou) ou o padrão da função.
 */
export function resolveModulePermissions(
  row: { permissions?: string[] | null; userFunction?: string | null } | null | undefined,
  tenantVertical?: string | null,
): string[] {
  if (row && Array.isArray(row.permissions)) return row.permissions;
  return defaultModulesForFunction(row?.userFunction, tenantVertical);
}
