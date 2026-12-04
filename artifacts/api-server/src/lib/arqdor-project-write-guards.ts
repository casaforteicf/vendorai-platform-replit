/**
 * P0 — auditoria Arqdor 03/12/2026 (ARQ-008/ARQ-009).
 *
 * Guardas puras usadas pelas rotas do projeto canônico (arq_projects):
 *  - somente ator humano com escopo de tenant pode ler/gravar;
 *  - revisão otimista por xmin (If-Match) evita sobrescrita silenciosa.
 *
 * Mantidas sem dependência de Express/DB para serem testáveis isoladamente.
 */
export interface TenantActorLike {
  sub?: string;
  accessScope?: string;
  actorType?: string;
}

export type TenantActorDecision =
  | { allowed: true }
  | { allowed: false; reason: "unauthenticated" | "scoped_token" | "non_human" };

export function evaluateTenantActor(actor: TenantActorLike | undefined | null): TenantActorDecision {
  if (!actor?.sub) return { allowed: false, reason: "unauthenticated" };
  if (actor.accessScope && actor.accessScope !== "tenant") {
    return { allowed: false, reason: "scoped_token" };
  }
  if (actor.actorType && actor.actorType !== "human") {
    return { allowed: false, reason: "non_human" };
  }
  return { allowed: true };
}

/** Normaliza `If-Match: W/"123"` (ou `"123"`, ou `123`) para o token puro. */
export function parseRevisionToken(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const value = raw.trim().replace(/^W\//i, "").replace(/^"|"$/g, "");
  return /^\d+$/.test(value) ? value : null;
}

/**
 * A revisão só conflita quando o cliente enviou uma expectativa e ela difere
 * da revisão atual. Sem If-Match mantém-se o comportamento legado (last write
 * wins), mas a escrita continua atômica.
 */
export function hasRevisionConflict(expected: string | null, current: string | null): boolean {
  if (!expected) return false;
  return !current || expected !== current;
}
