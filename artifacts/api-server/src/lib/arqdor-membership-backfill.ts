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
