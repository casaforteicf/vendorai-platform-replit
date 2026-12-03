import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { pool } from "@workspace/db";
import { generateArchRenderImage } from "../routes/arch.js";

/**
 * P1 — auditoria Arqdor 03/12/2026 (ARQ-004/019).
 *
 * Fila durável de render no próprio Postgres. A linha de arch_ai_renders é o
 * job: o worker reivindica com lease (FOR UPDATE SKIP LOCKED), renova o lease
 * enquanto gera, grava o resultado medido e, em falha, devolve para a fila com
 * tentativa limitada. Reinício da API não perde o job.
 */
export const CLAIM_AI_RENDER_SQL = `
  WITH candidate AS (
    SELECT r.id, r.tenant_id FROM arch_ai_renders r
    WHERE r.job_input IS NOT NULL
      AND r.job_input->>'pipeline' = 'ai-render'
      AND r.status IN ('queued', 'processando')
      AND (r.job_lease_until IS NULL OR r.job_lease_until < NOW())
    ORDER BY r.created_at, r.id
    FOR UPDATE SKIP LOCKED LIMIT 1
  )
  UPDATE arch_ai_renders r
  SET status = 'processando',
      job_lease_token = $1,
      job_lease_until = NOW() + INTERVAL '10 minutes',
      job_attempts = r.job_attempts + 1,
      started_at = COALESCE(r.started_at, NOW())
  FROM candidate c
  WHERE r.id = c.id AND r.tenant_id = c.tenant_id
  RETURNING r.*`;

export const RENEW_AI_RENDER_SQL = `
  UPDATE arch_ai_renders
  SET job_lease_until = NOW() + INTERVAL '10 minutes'
  WHERE id = $1 AND tenant_id = $2 AND job_lease_token = $3
    AND status = 'processando' AND job_lease_until > NOW()`;

export const COMPLETE_AI_RENDER_SQL = `
  UPDATE arch_ai_renders
  SET status = 'concluido',
      result_image_url = $4,
      motor = $5,
      native_width = $6,
      native_height = $7,
      final_width = $8,
      final_height = $9,
      upscaled = $10,
      cost_estimate_usd = $11,
      finished_at = NOW(),
      concluido_em = NOW(),
      erro_msg = NULL,
      error_code = NULL,
      job_lease_token = NULL,
      job_lease_until = NULL
  WHERE id = $1 AND tenant_id = $2 AND job_lease_token = $3
    AND status = 'processando'`;

export const REQUEUE_AI_RENDER_SQL = `
  UPDATE arch_ai_renders
  SET status = 'queued',
      erro_msg = $4,
      error_code = $5,
      job_lease_token = NULL,
      job_lease_until = NOW() + INTERVAL '30 seconds'
  WHERE id = $1 AND tenant_id = $2 AND job_lease_token = $3
    AND status = 'processando'`;

export const FAIL_AI_RENDER_SQL = `
  UPDATE arch_ai_renders
  SET status = 'erro',
      erro_msg = $4,
      error_code = $5,
      finished_at = NOW(),
      job_lease_token = NULL,
      job_lease_until = NULL
  WHERE id = $1 AND tenant_id = $2 AND job_lease_token = $3
    AND status = 'processando'`;

export interface AiRenderJobInput {
  prompt?: string;
  originalImageUrl?: string | null;
  outputResolution?: string;
  aspectRatio?: string;
}

export function normalizedResolution(value: unknown): "2k" | "4k" {
  return value === "2k" ? "2k" : "4k";
}

export function normalizedAspectRatio(value: unknown): "16:9" | "3:2" {
  return value === "3:2" ? "3:2" : "16:9";
}

function maxAttempts(): number {
  const parsed = Number.parseInt(process.env["ARQDOR_RENDER_MAX_ATTEMPTS"] ?? "3", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 3;
}

export function startArchAiRenderRunner(logger: Logger, pollMs = 2000) {
  let stopped = false;
  let busy = false;
  let active: AbortController | undefined;

  const tick = async () => {
    if (stopped || busy) return;
    busy = true;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    try {
      const leaseToken = randomUUID();
      const claimed = await pool.query(CLAIM_AI_RENDER_SQL, [leaseToken]);
      const render = claimed.rows[0];
      if (!render) return;

      const tenantId = String(render.tenant_id);
      const identity = [render.id, tenantId, leaseToken];

      if (Number(render.job_attempts ?? 0) > maxAttempts()) {
        await pool.query(FAIL_AI_RENDER_SQL, [
          ...identity,
          "O render falhou repetidamente. Verifique a configuração do provedor antes de tentar novamente.",
          "render_attempts_exhausted",
        ]);
        return;
      }

      active = new AbortController();
      heartbeat = setInterval(() => {
        void pool.query(RENEW_AI_RENDER_SQL, identity).then(result => {
          if (!result.rowCount) active?.abort();
        }).catch(() => active?.abort());
      }, 60_000);
      heartbeat.unref?.();

      const input = (render.job_input ?? {}) as AiRenderJobInput;
      const outputResolution = normalizedResolution(input.outputResolution ?? render.requested_resolution);
      const aspectRatio = normalizedAspectRatio(input.aspectRatio ?? render.requested_aspect_ratio);

      try {
        const result = await generateArchRenderImage({
          tid: tenantId,
          renderId: String(render.id),
          originalImageUrl: input.originalImageUrl ?? render.original_image_url ?? null,
          prompt: String(input.prompt ?? render.prompt ?? ""),
          log: logger,
          outputResolution,
          aspectRatio,
        });

        const saved = await pool.query(COMPLETE_AI_RENDER_SQL, [
          ...identity,
          result.imageUrl,
          result.motor,
          result.nativeWidth,
          result.nativeHeight,
          result.finalWidth,
          result.finalHeight,
          result.upscaled,
          result.costEstimateUsd,
        ]);
        if (!saved.rowCount) {
          logger.warn({ renderId: render.id }, "arch-ai-render: lease perdido; resultado não sobrescrito");
        }
      } catch (error: any) {
        const message = String(error?.message ?? "Falha ao gerar o render.").slice(0, 500);
        const attempts = Number(render.job_attempts ?? 0);
        if (attempts >= maxAttempts()) {
          await pool.query(FAIL_AI_RENDER_SQL, [...identity, message, "render_failed"]);
        } else {
          await pool.query(REQUEUE_AI_RENDER_SQL, [...identity, message, "render_retry"]);
        }
        logger.warn({ err: message, renderId: render.id, attempts }, "arch-ai-render: falha; job reagendado");
      }
    } catch (error) {
      logger.error({ err: error }, "arch-ai-render: falha no worker da fila");
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      active = undefined;
      busy = false;
    }
  };

  void tick();
  const timer = setInterval(() => { void tick(); }, Math.max(1000, pollMs));
  timer.unref?.();
  return { stop() { stopped = true; clearInterval(timer); active?.abort(); } };
}
