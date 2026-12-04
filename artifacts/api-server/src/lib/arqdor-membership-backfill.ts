/**
 * ARQ-009 — seleção pura de projetos elegíveis ao backfill de owner.
 * Regra de segurança: nunca conceder owner a projeto que já tem qualquer
 * membro; opcionalmente restringir a uma lista explícita de projetos.
 */
export function selectBackfillCandidates(input: {
  projectIds: string[];
  occupiedProjectIds: Iterable<string>;
  allowedProjectIds?: Iterable<string> | null;
}): string[] {
  const occupied = new Set(input.occupiedProjectIds);
  const allowed = input.allowedProjectIds ? new Set(input.allowedProjectIds) : null;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of input.projectIds) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (occupied.has(id)) continue;
    if (allowed && !allowed.has(id)) continue;
    result.push(id);
  }
  return result;
}

export type BackfillOwnerResolution =
  | { ok: true; userId: string }
  | { ok: false; reason: "owner_required"; activeTenantAdmins: number };

/**
 * Dono do backfill: usa o usuário explícito; sem ele, só aceita quando existe
 * exatamente um tenant_admin ativo. Nunca escolhe entre múltiplos.
 */
export function resolveBackfillOwner(
  explicitUserId: string | null | undefined,
  activeTenantAdminIds: string[],
): BackfillOwnerResolution {
  const explicit = (explicitUserId ?? "").trim();
  if (explicit) return { ok: true, userId: explicit };
  if (activeTenantAdminIds.length === 1) {
    return { ok: true, userId: activeTenantAdminIds[0]! };
  }
  return { ok: false, reason: "owner_required", activeTenantAdmins: activeTenantAdminIds.length };
}
