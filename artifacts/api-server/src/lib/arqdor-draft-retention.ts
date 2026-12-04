/**
 * ARQ-014 — política de retenção de rascunhos de pré-projeto.
 * O arquivamento automático é opt-in: por padrão o job apenas mede candidatos.
 */
export interface DraftRetentionConfig {
  ttlDays: number;
  archiveEnabled: boolean;
}

export function draftRetentionConfig(env: NodeJS.ProcessEnv = process.env): DraftRetentionConfig {
  const parsed = Number.parseInt(env["ARQDOR_DRAFT_TTL_DAYS"] ?? "180", 10);
  const ttlDays = Number.isFinite(parsed) ? Math.min(3650, Math.max(30, parsed)) : 180;
  const archiveEnabled = ["1", "true", "yes", "on"].includes(
    String(env["ARQDOR_DRAFT_ARCHIVE_ENABLED"] ?? "").trim().toLowerCase(),
  );
  return { ttlDays, archiveEnabled };
}

export function draftRetentionCutoff(now: Date, ttlDays: number): Date {
  const safeDays = Number.isFinite(ttlDays) ? Math.min(3650, Math.max(30, Math.trunc(ttlDays))) : 180;
  return new Date(now.getTime() - safeDays * 24 * 60 * 60 * 1000);
}
