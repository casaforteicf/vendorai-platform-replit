import type { Logger } from "pino";
import { pool } from "@workspace/db";
import { draftRetentionConfig, draftRetentionCutoff } from "../lib/arqdor-draft-retention.js";

/**
 * ARQ-014 — arquiva rascunhos de pré-projeto parados há mais que o TTL.
 * Só age com ARQDOR_DRAFT_ARCHIVE_ENABLED=true; sem a flag apenas mede e loga.
 * Nunca toca em projeto já enviado ao profissional (arch_projeto_id preenchido)
 * nem em status diferente de draft.
 */
export async function archiveStaleArqdorDrafts(logger: Logger): Promise<{
  enabled: boolean;
  ttlDays: number;
  cutoff: string;
  candidates: number;
  archived: number;
}> {
  const { ttlDays, archiveEnabled } = draftRetentionConfig();
  const cutoff = draftRetentionCutoff(new Date(), ttlDays);

  const measured = await pool.query(
    `SELECT count(*)::int AS total
       FROM arch_concept_projects
      WHERE status = 'draft'
        AND arch_projeto_id IS NULL
        AND updated_at < $1`,
    [cutoff],
  );
  const candidates = Number(measured.rows[0]?.total ?? 0);

  if (!archiveEnabled || candidates === 0) {
    logger.info({ ttlDays, cutoff: cutoff.toISOString(), candidates, archiveEnabled }, "arqdor/draft-retention: medição");
    return { enabled: archiveEnabled, ttlDays, cutoff: cutoff.toISOString(), candidates, archived: 0 };
  }

  const archived = await pool.query(
    `UPDATE arch_concept_projects
        SET status = 'archived', updated_at = NOW()
      WHERE status = 'draft'
        AND arch_projeto_id IS NULL
        AND updated_at < $1
      RETURNING id`,
    [cutoff],
  );

  logger.info(
    { ttlDays, cutoff: cutoff.toISOString(), candidates, archived: archived.rowCount ?? 0 },
    "arqdor/draft-retention: rascunhos arquivados",
  );
  return {
    enabled: true,
    ttlDays,
    cutoff: cutoff.toISOString(),
    candidates,
    archived: archived.rowCount ?? 0,
  };
}
