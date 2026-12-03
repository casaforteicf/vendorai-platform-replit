/**
 * Permissões por etapa nas parcerias (lote REDE-DE-PARCEIROS — Fase 3).
 *
 * A parceria define `defaultPermissions` e pode sobrescrever por etapa em
 * `stagePermissions` ({"proposta": ["view_lead","create_proposal"], ...}).
 * Fechar negócio nunca é delegado ao parceiro por este caminho.
 */
export const PARTNER_FORBIDDEN_PERMISSIONS = ["close_deal"] as const;

export function resolveStagePermissions(
  defaults: string[] | null | undefined,
  stagePermissions: Record<string, string[]> | null | undefined,
  stageKey: string | null | undefined,
): string[] {
  const override = stageKey ? stagePermissions?.[stageKey] : undefined;
  const base = override ?? defaults ?? [];
  return [...new Set(base.filter((permission) => !(PARTNER_FORBIDDEN_PERMISSIONS as readonly string[]).includes(permission)))];
}

/** Etapas em que o negócio deixa de existir para a rede de parceiros. */
export function shouldEndParticipation(etapa: string | null | undefined): boolean {
  if (!etapa) return false;
  return ["ganho", "perdido", "entregue", "concluido", "cancelado"].includes(etapa);
}
