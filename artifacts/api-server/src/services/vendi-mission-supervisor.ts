import {
  staleSearch,
  classify,
  identity,
  isSearch,
  maps,
  places,
  norm,
  normalizePlan,
  matchesRegion,
  companies,
} from "./vendi-mission-policy.js";
import { browserFleetStatus } from "./browser-fleet.js";
import { isDeepStrictEqual } from "node:util";
import { and, asc, eq, isNull, desc, gte } from "drizzle-orm";
import {
  db,
  vendiMissionsTable,
  vendiMissionEventsTable,
  notificationsTable,
  usersTable,
  leadsTable,
} from "@workspace/db";
import { callOpenAI } from "../lib/ai-gateway.js";
import { sendDirectWhatsAppMessage } from "./omnichannel.js";
import { logger } from "../lib/logger.js";
import {
  executeVendiTool,
  getVendiTool,
  listVendiTools,
  type VendiToolRisk,
} from "./vendi-tool-registry.js";

export type VendiMissionStep = {
  toolId: string;
  input: Record<string, unknown>;
  reason: string;
};

export type VendiMissionPlan = {
  steps: VendiMissionStep[];
  successCriteria: string[];
  usage?: { costUsd: number; inputTokens: number; outputTokens: number };
};

export function toolNeedsApproval(
  risk: VendiToolRisk,
  riskPolicy = "standard",
) {
  if (riskPolicy === "read_only") return risk !== "low";
  if (riskPolicy === "strict") return risk === "medium" || risk === "high";
  return risk === "high";
}

// Nunca consolidar leituras separadas por uma ação que possa mudar os dados.
export function uniqueReads(
  steps: VendiMissionStep[],
  prefix: VendiMissionStep[] = [],
) {
  const reads: VendiMissionStep[] = [];
  const result: VendiMissionStep[] = [];
  for (const [index, step] of [...prefix, ...steps].entries()) {
    const tool = getVendiTool(step.toolId);
    if (!tool || tool.risk !== "low" || tool.mutates || tool.externalEffect) {
      reads.length = 0;
    } else {
      if (
        reads.some(
          (r) =>
            r.toolId === step.toolId && isDeepStrictEqual(r.input, step.input),
        )
      )
        continue;
      reads.push(step);
    }
    if (index >= prefix.length) result.push(step);
  }
  return result;
}

export function restoreResults(
  plan: VendiMissionStep[],
  events: Array<{
    type: string;
    status: string;
    toolId: string | null;
    input: unknown;
    output: unknown;
  }>,
) {
  const results = new Map<number, Record<string, unknown>>();
  for (const event of events) {
    if (
      event.type !== "tool_result" ||
      event.status !== "executed" ||
      !event.output
    )
      continue;
    const value = event.output as Record<string, unknown>;
    const index = value.stepIndex;
    if (typeof index !== "number" || !Number.isInteger(index)) continue;
    const step = plan[index];
    if (
      step &&
      step.toolId === event.toolId &&
      isDeepStrictEqual(step.input, event.input) &&
      value.ok === true
    )
      results.set(index, value);
  }
  return results;
}

function nextSequence(events: Array<{ sequence: number }>) {
  return events.reduce((max, event) => Math.max(max, event.sequence), 0) + 1;
}

async function appendEvent(input: {
  tenantId: string;
  missionId: string;
  sequence: number;
  type: string;
  toolId?: string;
  status?: string;
  toolInput?: Record<string, unknown>;
  output?: Record<string, unknown>;
  evidence?: Record<string, unknown>;
  error?: string;
}) {
  await db.insert(vendiMissionEventsTable).values({
    tenantId: input.tenantId,
    missionId: input.missionId,
    sequence: input.sequence,
    type: input.type,
    toolId: input.toolId ?? null,
    status: input.status ?? "recorded",
    input: input.toolInput ?? null,
    output: input.output ?? null,
    evidence: input.evidence ?? null,
    error: input.error ?? null,
  });
}

export async function planVendiMission(input: {
  tenantId: string;
  objective: string;
  context?: Record<string, unknown> | null;
}): Promise<VendiMissionPlan> {
  const tools = listVendiTools().filter((t) => !unavailable(t.id));
  if (
    /^(?:(?:encontre|buscar|pesquisar|listar|procure) )?agencias? de viage(?:m|ns) (?:no |em )?(rio grande do sul|rs)$/.test(
      norm(input.objective),
    )
  ) {
    const targets = [
      "Rio Grande do Sul",
      "Porto Alegre, RS",
      "Caxias do Sul, RS",
      "Pelotas, RS",
      "Passo Fundo, RS",
      "Santa Maria, RS",
    ];
    return {
      steps: normalizePlan(
        targets.map((localidade, index) => ({
          toolId: places,
          input: {
            atividade: "agências de viagens",
            localidade,
            maxResults: 20,
          },
          reason: index
            ? "Complementar a amostra estadual em " + localidade
            : "Amostra estadual inicial",
        })),
        input.objective,
      ),
      successCriteria: [
        "Empresas distintas com contato e município confirmados",
        "Cobertura estadual documentada",
      ],
    };
  }
  const result = await callOpenAI(
    input.tenantId,
    "agent_runtime",
    [
      {
        role: "system",
        content: [
          "Você é o planejador operacional do Vendi.",
          "Transforme o objetivo em um plano curto usando SOMENTE tools fornecidas.",
          "Não invente endpoints, módulos ou IDs.",
          "Prefira ferramentas internas antes de web.",
          "Use web apenas quando a informação/ação não estiver disponível internamente.",
          "Não inclua ação externa ou escrita desnecessária.",
          "Retorne SOMENTE JSON válido no formato:",
          '{"steps":[{"toolId":"...","input":{},"reason":"..."}],"successCriteria":["..."]}',
          "Máximo de 10 passos.",
        ].join("\n"),
      },
      {
        role: "user",
        content: JSON.stringify({
          objective: input.objective,
          context: input.context ?? {},
          tools,
        }),
      },
    ],
    {
      temperature: 0,
      maxTokens: 1800,
      responseFormat: { type: "json_object" },
      billingScope: "platform_runtime",
      enforceTenantQuota: true,
    },
  );

  const parsed = JSON.parse(result.content) as Partial<VendiMissionPlan>;
  const rawSteps = Array.isArray(parsed.steps) ? parsed.steps.slice(0, 10) : [];
  const steps = rawSteps
    .filter((step): step is VendiMissionStep =>
      Boolean(
        step &&
        typeof step.toolId === "string" &&
        tools.some((t) => t.id === step.toolId) &&
        !step.input?.pageToken &&
        step.input &&
        typeof step.input === "object" &&
        !Array.isArray(step.input),
      ),
    )
    .map((step) => ({
      toolId: step.toolId,
      input: step.input,
      reason: typeof step.reason === "string" ? step.reason : "",
    }));

  if (!steps.length) throw new Error("VENDI_PLAN_EMPTY");

  const successCriteria = Array.isArray(parsed.successCriteria)
    ? parsed.successCriteria
        .filter((item): item is string => typeof item === "string")
        .slice(0, 8)
    : [];

  return {
    steps: normalizePlan(uniqueReads(steps), input.objective),
    successCriteria,
    usage: {
      costUsd: result.costUsd,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
    },
  };
}

function unavailable(id: string) {
  if (id === places && !process.env["GOOGLE_PLACES_API_KEY"]?.trim())
    return "PLACES_NOT_CONFIGURED";
  if (
    id === maps &&
    !browserFleetStatus().some((n) => n.configured && !n.coolingDown)
  )
    return "WORKER_UNAVAILABLE";
  return "";
}
export async function executeVendiMission(input: {
  tenantId: string;
  missionId: string;
  approvedToolIds?: string[];
}) {
  const [mission] = await db
    .select()
    .from(vendiMissionsTable)
    .where(
      and(
        eq(vendiMissionsTable.id, input.missionId),
        eq(vendiMissionsTable.tenantId, input.tenantId),
      ),
    )
    .limit(1);
  if (!mission) throw new Error("VENDI_MISSION_NOT_FOUND");

  if (
    ["completed", "cancelled", "canceled"].includes(mission.status) ||
    (mission.status === "running" && !staleSearch(mission))
  )
    return {
      ok: mission.status === "completed",
      status: mission.status,
      missionId: mission.id,
      result: mission.result,
    };
  const tenantScope = and(
    eq(vendiMissionsTable.id, mission.id),
    eq(vendiMissionsTable.tenantId, input.tenantId),
  );
  const claimedAt = new Date();
  const [claimed] = await db
    .update(vendiMissionsTable)
    .set({
      status: "running",
      startedAt: mission.startedAt ?? new Date(),
      completedAt: null,
      updatedAt: claimedAt,
    })
    .where(
      and(
        tenantScope,
        eq(vendiMissionsTable.status, mission.status),
        mission.status === "running"
          ? eq(vendiMissionsTable.updatedAt, mission.updatedAt)
          : undefined,
      ),
    )
    .returning({ id: vendiMissionsTable.id });
  if (!claimed) throw new Error("VENDI_ALREADY_RUNNING");
  let scope = tenantScope;
  let lease = claimedAt;
  const refreshLease = async () => {
    const next = new Date();
    const [active] = await db
      .update(vendiMissionsTable)
      .set({ updatedAt: next })
      .where(
        and(
          tenantScope,
          eq(vendiMissionsTable.status, "running"),
          eq(vendiMissionsTable.updatedAt, lease),
        ),
      )
      .returning({ id: vendiMissionsTable.id });
    if (!active) throw new Error("VENDI_LEASE_LOST");
    lease = next;
    scope = and(
      tenantScope,
      eq(vendiMissionsTable.status, "running"),
      eq(vendiMissionsTable.updatedAt, lease),
    );
  };
  try {
    const existingEvents = await db
      .select()
      .from(vendiMissionEventsTable)
      .where(
        and(
          eq(vendiMissionEventsTable.missionId, mission.id),
          eq(vendiMissionEventsTable.tenantId, input.tenantId),
        ),
      )
      .orderBy(asc(vendiMissionEventsTable.sequence));

    let sequence = nextSequence(existingEvents);
    const blocked = new Map<string, string>();
    const hadSearch = existingEvents.some((e) => isSearch(e.toolId ?? ""));
    const hasResults = new Set(
      existingEvents
        .filter(
          (e) =>
            e.type === "tool_result" &&
            e.status === "executed" &&
            e.output?.ok &&
            isSearch(e.toolId ?? ""),
        )
        .map((e) => identity(e.toolId!, e.input ?? {})),
    );
    const attempts = new Map<string, number>();
    const interrupted = new Set<string>();
    for (const e of existingEvents) {
      if (!e.toolId) continue;
      const key = identity(e.toolId, e.input ?? {});
      if (e.type === "tool_start") {
        attempts.set(key, (attempts.get(key) ?? 0) + 1);
        interrupted.add(key);
      }
      if (e.type === "error" || e.type === "tool_result")
        interrupted.delete(key);
    }
    const usage = existingEvents
      .map((e) => e.output?.usage as VendiMissionPlan["usage"])
      .filter((u) => u?.costUsd != null);

    let plan = (mission.plan ?? []) as unknown as VendiMissionStep[];

    let currentSuccessCriteria = Array.isArray(mission.successCriteria)
      ? mission.successCriteria
      : [];
    if (!plan.length) {
      const generated = await planVendiMission({
        tenantId: input.tenantId,
        objective: mission.objective,
        context: mission.context,
      });
      plan = generated.steps;
      if (generated.usage) usage.push(generated.usage);
      currentSuccessCriteria = generated.successCriteria;
      await db
        .update(vendiMissionsTable)
        .set({
          plan: plan as Array<Record<string, unknown>>,
          successCriteria: generated.successCriteria,
          status: "running",
          startedAt: mission.startedAt ?? new Date(),
          updatedAt: claimedAt,
        })
        .where(scope);
      await appendEvent({
        tenantId: input.tenantId,
        missionId: mission.id,
        sequence: sequence++,
        type: "plan",
        status: "executed",
        output: {
          steps: plan.length,
          successCriteria: generated.successCriteria,
          usage: generated.usage,
        },
      });
    } else {
      await db
        .update(vendiMissionsTable)
        .set({
          status: "running",
          startedAt: mission.startedAt ?? new Date(),
          updatedAt: claimedAt,
        })
        .where(scope);
    }

    const searchOnly = plan.length > 0 && plan.every((s) => isSearch(s.toolId));
    if (searchOnly) await refreshLease();
    const search =
      plan.some((s) => isSearch(s.toolId)) ||
      hadSearch ||
      /agencias? de viage(m|ns)/.test(norm(mission.objective));
    if (search) {
      const recent = await db
        .select({
          type: vendiMissionEventsTable.type,
          error: vendiMissionEventsTable.error,
          status: vendiMissionEventsTable.status,
        })
        .from(vendiMissionEventsTable)
        .where(
          and(
            eq(vendiMissionEventsTable.tenantId, input.tenantId),
            eq(vendiMissionEventsTable.toolId, places),
            gte(
              vendiMissionEventsTable.createdAt,
              new Date(Date.now() - 1800000),
            ),
          ),
        )
        .orderBy(desc(vendiMissionEventsTable.createdAt))
        .limit(30);
      const latest = recent.find(
        (e) =>
          e.type === "error" ||
          (e.type === "tool_result" && e.status === "executed"),
      );
      if (
        latest?.error &&
        [
          "billing",
          "authorization",
          "authentication",
          "quota",
          "configuration",
        ].includes(classify(latest.error))
      )
        blocked.set(places, classify(latest.error));
      if (plan.every((s) => isSearch(s.toolId))) {
        plan = normalizePlan(plan, mission.objective);
        await db
          .update(vendiMissionsTable)
          .set({
            plan: plan as Array<Record<string, unknown>>,
            updatedAt: searchOnly ? lease : new Date(),
          })
          .where(scope);
      }
    }
    const completed = restoreResults(plan, existingEvents);

    // Divergência de checkpoint não autoriza repetir uma operação com efeitos.
    for (const event of existingEvents) {
      if (event.type !== "tool_result" || event.status !== "executed") continue;
      const index = event.output?.stepIndex;
      if (typeof index === "number" && completed.has(index)) continue;
      if (
        (isSearch(event.toolId ?? "") || event.output?.fallbackKey) &&
        plan.every((s) => isSearch(s.toolId))
      )
        continue;
      const prior = event.toolId ? getVendiTool(event.toolId) : null;
      const step = typeof index === "number" ? plan[index] : undefined;
      const current = step && getVendiTool(step.toolId);
      if (
        !prior ||
        prior.mutates ||
        prior.externalEffect ||
        current?.mutates ||
        current?.externalEffect
      ) {
        const error =
          "Resultado anterior incompatível com o plano. Confira a missão antes de repetir a ação.";
        await db
          .update(vendiMissionsTable)
          .set({ status: "failed", lastError: error, updatedAt: new Date() })
          .where(
            and(
              eq(vendiMissionsTable.id, mission.id),
              eq(vendiMissionsTable.tenantId, input.tenantId),
            ),
          );
        return {
          ok: false,
          status: "failed" as const,
          missionId: mission.id,
          error,
          outputs: [...completed.values()],
          recoveryCount: 0,
        };
      }
    }

    const pending = existingEvents
      .filter((e) => e.type === "approval_required")
      .at(-1);
    const approved = new Set(
      mission.status === "paused_approval" ? input.approvedToolIds : [],
    );
    const outputs: Array<Record<string, unknown>> = existingEvents
      .filter(
        (e) =>
          e.type === "tool_result" &&
          e.status === "executed" &&
          e.output?.ok &&
          (isSearch(e.toolId ?? "") || e.output.fallbackKey),
      )
      .map((e) => ({ ...e.output, toolId: e.toolId, obtainedAt: e.createdAt }));
    const fallback = new Map<string, VendiMissionStep>();
    let recoveryCount = 0;
    const configurationSkips: Array<{ toolId: string; message: string }> = [];
    const maxRecoveries = 3;
    let adaptiveReplanCount = 0;
    const maxAdaptiveReplans = 3;

    for (let stepIndex = 0; stepIndex < plan.length; stepIndex++) {
      const previous = completed.get(stepIndex);
      if (previous) {
        const priorStep = plan[stepIndex]!;
        if (!isSearch(priorStep.toolId)) outputs.push(previous);
        else if (!(previous.data as { results?: unknown[] })?.results?.length)
          fallback.set(identity(priorStep.toolId, priorStep.input), priorStep);
        continue;
      }
      const step = plan[stepIndex]!;
      if (searchOnly) await refreshLease();
      const tool = getVendiTool(step.toolId);
      if (!tool) throw new Error("VENDI_TOOL_NOT_FOUND:" + step.toolId);

      const key = identity(tool.id, step.input);
      if (isSearch(tool.id) && hasResults.has(key)) continue;
      if (configurationSkips.length && !isSearch(tool.id)) break;
      const tries = attempts.get(key) ?? 0;
      const invalidQuery =
        isSearch(tool.id) &&
        (!norm(step.input.atividade) || !norm(step.input.localidade));
      const issue =
        (invalidQuery ? "INVALID_SEARCH" : "") ||
        blocked.get(tool.id) ||
        unavailable(tool.id) ||
        (tool.id === maps && blocked.has(places)
          ? "REVIEW_SOURCE_PERMISSION"
          : "") ||
        (interrupted.has(key) || (isSearch(tool.id) && tries >= 2)
          ? "REVIEW_PREVIOUS_ATTEMPT"
          : "");
      if (issue) {
        configurationSkips.push({ toolId: tool.id, message: issue });
        await appendEvent({
          tenantId: input.tenantId,
          missionId: mission.id,
          sequence: sequence++,
          type: "preflight",
          toolId: tool.id,
          status: "skipped",
          error: issue,
          output: { stepIndex },
        });
        if (!isSearch(tool.id)) break;
        if (!invalidQuery) fallback.set(key, step);
        continue;
      }
      if (
        (toolNeedsApproval(tool.risk, mission.riskPolicy) || tool.mutates) &&
        !(
          pending?.toolId === tool.id &&
          pending.output?.stepIndex === stepIndex &&
          isDeepStrictEqual(pending.input, step.input) &&
          approved.delete(tool.id)
        )
      ) {
        await appendEvent({
          tenantId: input.tenantId,
          missionId: mission.id,
          sequence: sequence++,
          type: "approval_required",
          toolId: tool.id,
          status: "pending",
          toolInput: step.input,
          output: { stepIndex, reason: step.reason, risk: tool.risk },
        });
        await db
          .update(vendiMissionsTable)
          .set({ status: "paused_approval", updatedAt: new Date() })
          .where(scope);

        const approvalMessage = `A missão "${mission.objective}" precisa da sua aprovação para executar ${tool.description || tool.id}. Motivo: ${step.reason || "ação de alto risco"}.`;
        await db.insert(notificationsTable).values({
          tenantId: input.tenantId,
          recipientUserId: mission.createdByUserId ?? null,
          type: "warning",
          category: "vendi_approval_required",
          title: "Vendi aguardando sua aprovação",
          message: approvalMessage,
        });

        if (mission.createdByUserId) {
          try {
            const [owner] = await db
              .select({ telefone: usersTable.telefone })
              .from(usersTable)
              .where(
                and(
                  eq(usersTable.id, mission.createdByUserId),
                  eq(usersTable.tenantId, input.tenantId),
                ),
              )
              .limit(1);
            if (owner?.telefone) {
              await sendDirectWhatsAppMessage(
                input.tenantId,
                owner.telefone,
                `⚠️ Vendi precisa da sua aprovação\n\n${approvalMessage}\n\nAbra a Central para aprovar ou rejeitar.`,
                logger,
              );
            }
          } catch (notificationError) {
            logger.warn(
              { notificationError, missionId: mission.id },
              "vendi: falha ao enviar aprovação por WhatsApp",
            );
          }
        }

        return {
          ok: false,
          status: "paused_approval" as const,
          missionId: mission.id,
          pending: {
            stepIndex,
            toolId: tool.id,
            risk: tool.risk,
            input: step.input,
            reason: step.reason,
          },
          outputs,
        };
      }

      await appendEvent({
        tenantId: input.tenantId,
        missionId: mission.id,
        sequence: sequence++,
        type: "tool_start",
        toolId: tool.id,
        status: "running",
        toolInput: step.input,
        output: {
          stepIndex,
          reason: step.reason,
          risk: tool.risk,
          attempt: tries + 1,
        },
      });
      const start = Date.now();
      attempts.set(key, tries + 1);

      try {
        const executed = await executeVendiTool(
          tool.id,
          {
            tenantId: input.tenantId,
            userId: mission.createdByUserId,
            missionId: mission.id,
          },
          step.input,
        );

        if (searchOnly) await refreshLease();
        const output = {
          stepIndex,
          toolId: tool.id,
          durationMs: Date.now() - start,
          obtainedAt: new Date().toISOString(),
          ok: executed.result.ok,
          data: executed.result.data,
          message: executed.result.message,
        };
        if (executed.result.ok) outputs.push(output);

        await appendEvent({
          tenantId: input.tenantId,
          missionId: mission.id,
          sequence: sequence++,
          type: "tool_result",
          toolId: tool.id,
          status: executed.result.ok ? "executed" : "failed",
          toolInput: step.input,
          output,
          evidence: executed.result.evidence,
        });

        if (!executed.result.ok)
          throw new Error(
            executed.result.message ?? "VENDI_TOOL_FAILED:" + tool.id,
          );

        if (isSearch(tool.id)) {
          hasResults.add(key);
          const data = output.data as Record<string, unknown> | undefined;
          if (!Array.isArray(data?.results) || !data.results.length)
            fallback.set(key, step);
          const token = data?.nextPageToken;
          if (
            tool.id === places &&
            !step.input.pageToken &&
            typeof token === "string" &&
            token &&
            Number(step.input.maxResults) > 20 &&
            plan.length < 10
          ) {
            plan.splice(stepIndex + 1, 0, {
              ...step,
              input: {
                ...step.input,
                pageToken: token,
                maxResults: Math.min(20, Number(step.input.maxResults) - 20),
              },
              reason: "Continuar pela página indicada pelo provedor",
            });
            await db
              .update(vendiMissionsTable)
              .set({
                plan: plan as Array<Record<string, unknown>>,
                updatedAt: searchOnly ? lease : new Date(),
              })
              .where(scope);
          }
          continue;
        }
        const hasUsefulObservation =
          !search &&
          !tool.mutates &&
          executed.result.data !== undefined &&
          stepIndex < plan.length - 1 &&
          adaptiveReplanCount < maxAdaptiveReplans;

        if (hasUsefulObservation) {
          try {
            adaptiveReplanCount++;
            const adaptive = await planVendiMission({
              tenantId: input.tenantId,
              objective: mission.objective,
              context: {
                ...(mission.context && typeof mission.context === "object"
                  ? mission.context
                  : {}),
                adaptiveExecution: {
                  attempt: adaptiveReplanCount,
                  maxAdaptiveReplans,
                  completedSteps: outputs.slice(-8),
                  latestObservation: {
                    toolId: tool.id,
                    stepIndex,
                    data: executed.result.data,
                    evidence: executed.result.evidence,
                  },
                  instruction: [
                    "Reavalie SOMENTE os próximos passos à luz dos dados reais observados.",
                    "Não repita passos já concluídos.",
                    "Prefira ações específicas para os IDs/itens encontrados.",
                    "Não aumente risco nem contorne aprovação humana.",
                    "Se o plano original restante já for adequado, mantenha-o semanticamente equivalente.",
                  ].join(" "),
                },
              },
            });

            const completedPrefix = plan.slice(0, stepIndex + 1);
            adaptive.steps = uniqueReads(
              adaptive.steps,
              completedPrefix.filter((_, i) =>
                outputs.some((o) => o.stepIndex === i && o.ok === true),
              ),
            );
            if (adaptive.usage) usage.push(adaptive.usage);
            if (adaptive.steps.length) {
              plan = [...completedPrefix, ...adaptive.steps];
              if (adaptive.successCriteria.length)
                currentSuccessCriteria = adaptive.successCriteria;

              await db
                .update(vendiMissionsTable)
                .set({
                  plan: plan as Array<Record<string, unknown>>,
                  successCriteria: currentSuccessCriteria,
                  updatedAt: new Date(),
                })
                .where(scope);

              await appendEvent({
                tenantId: input.tenantId,
                missionId: mission.id,
                sequence: sequence++,
                type: "adaptive_plan",
                status: "executed",
                toolId: tool.id,
                output: {
                  stepIndex,
                  usage: adaptive.usage,
                  adaptiveReplanCount,
                  remainingSteps: adaptive.steps.map((item) => item.toolId),
                },
                evidence: {
                  strategy: "observation_driven_replan",
                  sourceTool: tool.id,
                },
              });
            }
          } catch (adaptiveError: any) {
            await appendEvent({
              tenantId: input.tenantId,
              missionId: mission.id,
              sequence: sequence++,
              type: "adaptive_plan_error",
              status: "failed",
              toolId: tool.id,
              output: { stepIndex, adaptiveReplanCount },
              error: "VENDI_ADAPTIVE_PLAN_FAILED",
            });
          }
        }
      } catch (error: any) {
        if (error?.message === "VENDI_LEASE_LOST") throw error;
        const raw = String(error?.message ?? "");
        const kind = classify(raw);
        const message =
          /^Google Places API erro [0-9]{3}( [A-Z_]{1,48})?$/.test(raw)
            ? raw
            : "VENDI_TOOL_FAILED:" + kind;
        await appendEvent({
          tenantId: input.tenantId,
          missionId: mission.id,
          sequence: sequence++,
          type: "error",
          toolId: tool.id,
          status: "failed",
          toolInput: step.input,
          output: {
            stepIndex,
            recoveryCount,
            kind,
            durationMs: Date.now() - start,
          },
          error: message,
        });

        if (isSearch(tool.id)) {
          if (kind === "temporary" && tries === 0) {
            await new Promise((resolve) => setTimeout(resolve, 500));
            stepIndex--;
            continue;
          }
          blocked.set(tool.id, message);
          configurationSkips.push({ toolId: tool.id, message });
          fallback.set(key, step);
          continue;
        }
        if (kind === "configuration") {
          configurationSkips.push({ toolId: tool.id, message });
          break;
        }
        if (
          !tool.mutates &&
          !tool.externalEffect &&
          !search &&
          ["temporary", "unknown"].includes(kind) &&
          recoveryCount < maxRecoveries
        ) {
          recoveryCount++;
          try {
            const recovery = await planVendiMission({
              tenantId: input.tenantId,
              objective: mission.objective,
              context: {
                ...(mission.context && typeof mission.context === "object"
                  ? mission.context
                  : {}),
                recovery: {
                  attempt: recoveryCount,
                  maxRecoveries,
                  failedStep: {
                    stepIndex,
                    toolId: tool.id,
                    input: step.input,
                    reason: step.reason,
                  },
                  error: message,
                  completedOutputs: outputs.slice(-8),
                  instruction:
                    "Replaneje a partir da falha. Prefira uma ferramenta/caminho alternativo; não repita cegamente a mesma ação que acabou de falhar.",
                },
              },
            });

            const replacement = uniqueReads(
              recovery.steps,
              plan
                .slice(0, stepIndex)
                .filter((_, i) =>
                  outputs.some((o) => o.stepIndex === i && o.ok === true),
                ),
            );
            if (recovery.successCriteria.length)
              currentSuccessCriteria = recovery.successCriteria;
            if (recovery.usage) usage.push(recovery.usage);
            if (
              replacement.length &&
              replacement.every(
                (r) =>
                  !attempts.has(identity(r.toolId, r.input)) &&
                  !getVendiTool(r.toolId)?.mutates &&
                  !getVendiTool(r.toolId)?.externalEffect,
              )
            ) {
              plan = [...plan.slice(0, stepIndex), ...replacement];
              await db
                .update(vendiMissionsTable)
                .set({
                  plan: plan as Array<Record<string, unknown>>,
                  successCriteria: recovery.successCriteria.length
                    ? recovery.successCriteria
                    : currentSuccessCriteria,
                  status: "running",
                  lastError: message,
                  updatedAt: new Date(),
                })
                .where(scope);

              await appendEvent({
                tenantId: input.tenantId,
                missionId: mission.id,
                sequence: sequence++,
                type: "recovery_plan",
                status: "executed",
                output: {
                  failedStepIndex: stepIndex,
                  failedToolId: tool.id,
                  usage: recovery.usage,
                  recoveryAttempt: recoveryCount,
                  replacementSteps: replacement.map((item) => item.toolId),
                },
                evidence: {
                  strategy: "automatic_replan",
                  previousError: message,
                },
              });

              stepIndex--;
              continue;
            }
          } catch (recoveryError: any) {
            await appendEvent({
              tenantId: input.tenantId,
              missionId: mission.id,
              sequence: sequence++,
              type: "recovery_error",
              status: "failed",
              output: { stepIndex, recoveryAttempt: recoveryCount },
              error: "VENDI_RECOVERY_PLAN_FAILED",
            });
          }
        }

        await db
          .update(vendiMissionsTable)
          .set({
            status: "failed",
            lastError: message,
            result: { outputs, recoveryCount, maxRecoveries },
            updatedAt: new Date(),
          })
          .where(scope);
        return {
          ok: false,
          status: "failed" as const,
          missionId: mission.id,
          error: message,
          outputs,
          recoveryCount,
        };
      }
    }

    if (searchOnly) await refreshLease();
    const outstanding = [...fallback].filter(
      ([key, s]) =>
        !s.input.pageToken && !outputs.some((o) => o.fallbackKey === key),
    );
    if (outstanding.length) {
      const rows = await db
        .select({
          nomeEmpresa: leadsTable.empresa,
          endereco: leadsTable.endereco,
          telefone: leadsTable.telefone,
          siteOficial: leadsTable.websiteUrl,
          email: leadsTable.email,
          category: leadsTable.mercadoSegmento,
        })
        .from(leadsTable)
        .where(
          and(
            eq(leadsTable.tenantId, input.tenantId),
            isNull(leadsTable.excluidoEm),
            isNull(leadsTable.naoLeadTipo),
          ),
        )
        .orderBy(desc(leadsTable.createdAt))
        .limit(500);
      for (const [key, step] of outstanding) {
        const area = norm(step.input.localidade);
        const term = norm(step.input.atividade);
        const words = term
          .split(" ")
          .filter((w) => w.length > 2)
          .map((w) => w.replace(/s$/, "").replace(/^viagen$/, "viagem"));
        if (!words.length || !area) continue;
        const results = rows
          .filter(
            (r) =>
              r.nomeEmpresa &&
              matchesRegion(r.endereco, area) &&
              words.every((w) =>
                norm([r.nomeEmpresa, r.category].join(" "))
                  .replace(/viagens/g, "viagem")
                  .includes(w),
              ),
          )
          .slice(0, 20);
        const query = term + " em " + area;
        const output = {
          toolId: "crm.leads.list",
          ok: true,
          fallbackKey: key,
          obtainedAt: new Date().toISOString(),
          data: { query, results },
        };
        outputs.push(output);
        await appendEvent({
          tenantId: input.tenantId,
          missionId: mission.id,
          sequence: sequence++,
          type: "tool_result",
          status: "executed",
          toolId: output.toolId,
          output,
          evidence: {
            strategy: "tenant_crm_fallback",
            found: results.length,
            query,
          },
        });
      }
    }
    const found = companies(outputs);
    const valid = found.filter(
      (c) =>
        c.validation !== "CLOSED_TEMPORARILY" && (c.phone || c.site || c.email),
    );
    const statewide =
      /\b(estadual|estado|rio grande do sul)\b/.test(norm(mission.objective)) ||
      plan.some(
        (s) =>
          isSearch(s.toolId) &&
          /^(rs|rio grande do sul)$/.test(norm(s.input.localidade)),
      );
    const covered = Array.from(
      new Set(
        outputs.flatMap((o) => {
          const data = o.data as { query?: string } | undefined;
          return isSearch(String(o.toolId)) && o.ok && data?.query
            ? [data.query]
            : [];
        }),
      ),
    );
    const anySuccess = search
      ? found.length > 0
      : outputs.some(
          (o) =>
            o.ok === true &&
            (Array.isArray(o.data)
              ? o.data.length > 0
              : !!(o.data || o.message)),
        );
    const partial =
      configurationSkips.length > 0 ||
      (search &&
        (statewide ||
          fallback.size > 0 ||
          valid.length < found.length ||
          found.some(
            (c) =>
              !c.city ||
              !c.state ||
              !plan.some(
                (s) =>
                  isSearch(s.toolId) &&
                  matchesRegion(
                    [c.city, c.state].join(" "),
                    s.input.localidade,
                  ),
              ),
          )));
    const status = !anySuccess
      ? search
        ? "needs_intervention"
        : "failed"
      : partial
        ? "partial"
        : "completed";
    const aiCostUsd = usage.reduce((sum, u) => sum + (u?.costUsd ?? 0), 0);
    const result = {
      outputs,
      companies: found,
      validContacts: valid.length,
      covered,
      aiCalls: usage.length,
      aiCostUsd,
      aiCostPerContactUsd: valid.length ? aiCostUsd / valid.length : null,
      executedSteps: outputs.filter((o) => o.ok && !o.fallbackKey).length,
      recoveryCount,
      configurationSkips,
      adaptiveReplanCount,
      verification: {
        successCriteria: currentSuccessCriteria,
        statewide,
        allExecutedStepsSucceeded: status === "completed",
        evidenceCount: outputs.length,
      },
    };
    const error =
      configurationSkips[0]?.message ??
      (!anySuccess
        ? "Sem resultados verificáveis"
        : partial
          ? "Cobertura ou contatos incompletos"
          : null);
    await db
      .update(vendiMissionsTable)
      .set({
        status,
        result,
        lastError: error,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(scope);
    await appendEvent({
      tenantId: input.tenantId,
      missionId: mission.id,
      sequence: sequence++,
      type: "complete",
      status,
      output: { executedSteps: result.executedSteps, companies: found.length },
    });
    return {
      ok: status === "completed",
      status,
      missionId: mission.id,
      result,
      error,
    };
  } catch (error) {
    if (error instanceof Error && error.message === "VENDI_LEASE_LOST")
      throw error;
    await db
      .update(vendiMissionsTable)
      .set({
        status: "failed",
        lastError: "VENDI_EXECUTION_INTERRUPTED",
        updatedAt: new Date(),
      })
      .where(and(scope, eq(vendiMissionsTable.status, "running")));
    throw new Error("VENDI_EXECUTION_INTERRUPTED", { cause: error });
  }
}
