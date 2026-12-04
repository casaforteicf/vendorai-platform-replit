import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { pool } from "@workspace/db";
import { generateArchRenderImage } from "../routes/arch.js";
import { dailyBudgetExceeded, renderDailyBudgetUsd } from "../lib/arqdor-render-budget.js";
import {
  claimedJobExceededAttempts,
  decideRenderFailure,
  maxRenderAttempts,
  normalizeRenderAspectRatio,
  normalizeRenderResolution,
} from "../lib/arqdor-render-retry.js";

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

export interface AiRenderQueryResult {
  rows: any[];
  rowCount: number | null;
}

export interface AiRenderRunnerDeps {
  logger: Logger;
  query: (sql: string, params?: unknown[]) => Promise<AiRenderQueryResult>;
  generate: typeof generateArchRenderImage;
}

export interface AiRenderClaim {
  token: string;
  renderId: string;
  tenantId: string;
}

export type AiRenderJobOutcome = "idle" | "completed" | "retried" | "failed" | "lease_lost";

/**
 * Processa no máximo um job da fila. Exportado para testes com banco/provedor
 * falsos (ARQ-021); o runner de produção apenas agenda chamadas desta função.
 */
export async function runAiRenderJobOnce(
  deps: AiRenderRunnerDeps,
  options: { onClaimed?: (claim: AiRenderClaim) => void } = {},
): Promise<AiRenderJobOutcome> {
  const leaseToken = randomUUID();
  const claimed = await deps.query(CLAIM_AI_RENDER_SQL, [leaseToken]);
  const render = claimed.rows[0];
  if (!render) return "idle";

  const tenantId = String(render.tenant_id);
  const renderId = String(render.id);
  const identity = [renderId, tenantId, leaseToken];

  if (claimedJobExceededAttempts(Number(render.job_attempts ?? 0), maxRenderAttempts())) {
    await deps.query(FAIL_AI_RENDER_SQL, [
      ...identity,
      "O render falhou repetidamente. Verifique a configuração do provedor antes de tentar novamente.",
      "render_attempts_exhausted",
    ]);
    return "failed";
  }

  options.onClaimed?.({ token: leaseToken, renderId, tenantId });

  // ARQ-005: teto diário opcional por tenant. Sem a variável, não consulta nada.
  const budgetLimit = renderDailyBudgetUsd();
  if (budgetLimit != null) {
    const spendResult = await deps.query(
      `SELECT COALESCE(sum(cost_estimate_usd), 0)::numeric AS spend
         FROM arch_ai_renders
        WHERE tenant_id = $1
          AND created_at >= date_trunc('day', now())
          AND status IN ('concluido', 'processando')`,
      [tenantId],
    );
    const spend = Number(spendResult.rows[0]?.spend ?? 0);
    if (dailyBudgetExceeded(spend, budgetLimit)) {
      await deps.query(FAIL_AI_RENDER_SQL, [
        ...identity,
        `Teto diário de render atingido (US$ ${budgetLimit.toFixed(2)}). Ajuste o limite antes de gerar novas imagens.`,
        "render_budget_exceeded",
      ]);
      deps.logger.warn({ renderId, tenantId, spend, budgetLimit }, "arch-ai-render: teto diário atingido");
      return "failed";
    }
  }

  const input = (render.job_input ?? {}) as AiRenderJobInput;
  const outputResolution = normalizeRenderResolution(input.outputResolution ?? render.requested_resolution);
  const aspectRatio = normalizeRenderAspectRatio(input.aspectRatio ?? render.requested_aspect_ratio);

  try {
    const result = await deps.generate({
      tid: tenantId,
      renderId,
      originalImageUrl: input.originalImageUrl ?? render.original_image_url ?? null,
      prompt: String(input.prompt ?? render.prompt ?? ""),
      log: deps.logger,
      outputResolution,
      aspectRatio,
    });

    const saved = await deps.query(COMPLETE_AI_RENDER_SQL, [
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
      deps.logger.warn({ renderId }, "arch-ai-render: lease perdido; resultado não sobrescrito");
      return "lease_lost";
    }
    return "completed";
  } catch (error: any) {
    const message = String(error?.message ?? "Falha ao gerar o render.").slice(0, 500);
    const attempts = Number(render.job_attempts ?? 0);
    const decision = decideRenderFailure(attempts, maxRenderAttempts());
    if (decision.action === "fail") {
      await deps.query(FAIL_AI_RENDER_SQL, [...identity, message, decision.errorCode]);
      deps.logger.warn({ err: message, renderId, attempts }, "arch-ai-render: falha terminal");
      return "failed";
    }
    await deps.query(REQUEUE_AI_RENDER_SQL, [...identity, message, decision.errorCode]);
    deps.logger.warn({ err: message, renderId, attempts }, "arch-ai-render: falha; job reagendado");
    return "retried";
  }
}

export function startArchAiRenderRunner(logger: Logger, pollMs = 2000) {
  let stopped = false;
  let busy = false;

  const tick = async () => {
    if (stopped || busy) return;
    busy = true;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    try {
      const outcome = await runAiRenderJobOnce(
        {
          logger,
          query: (sql, params) => pool.query(sql, params as any[]) as unknown as Promise<AiRenderQueryResult>,
          generate: generateArchRenderImage,
        },
        {
          onClaimed: (claim) => {
            heartbeat = setInterval(() => {
              void pool.query(RENEW_AI_RENDER_SQL, [claim.renderId, claim.tenantId, claim.token])
                .catch(() => undefined);
            }, 60_000);
            heartbeat.unref?.();
          },
        },
      );
      if (outcome === "lease_lost") {
        logger.warn("arch-ai-render: lease perdido antes de gravar o resultado");
      }
    } catch (error) {
      logger.error({ err: error }, "arch-ai-render: falha no worker da fila");
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      busy = false;
    }
  };

  void tick();
  const timer = setInterval(() => { void tick(); }, Math.max(1000, pollMs));
  timer.unref?.();
  return { stop() { stopped = true; clearInterval(timer); } };
}
