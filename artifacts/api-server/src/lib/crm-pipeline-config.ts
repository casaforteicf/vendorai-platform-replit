import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import {
  db,
  crmPipelinesTable,
  dealsTable,
  pipelineStagesTable,
  scoutOportunidadesTable,
  workCardsTable,
} from "@workspace/db";
import {
  CRM_PIPELINE_CATALOG,
  CRM_PIPELINE_ENTRY_STAGE,
  CRM_PIPELINE_KEYS,
  crmPipelineDefaultLabel,
  crmPipelineTerminalStages,
  isCrmPipelineKey,
  isProtectedCrmStage,
  type CrmPipelineKey,
} from "@workspace/vendor-brain/crm-pipelines";

/**
 * Configuração do CRM é exclusiva do administrador do tenant.
 *
 * Super admin da plataforma NÃO altera pipeline/etapa de um tenant: ele pode
 * ler (hasAccess), mas a configuração pertence ao tenant. Vale a função
 * `administrador` do próprio tenant e o papel `tenant_admin`.
 */
export function canManageCrmConfig(req: any, tenantId?: string): boolean {
  const user = req.user ?? {};
  if (tenantId && user.tenantId !== tenantId) return false;
  return user.platformRole === "tenant_admin" || user.userFunction === "administrador";
}

export function canAccessTenant(req: any, tenantId: string): boolean {
  return req.user?.platformRole === "super_admin" || req.user?.tenantId === tenantId;
}

const TERMINAL_STAGES = new Set(["ganho", "perdido"]);

export function isTerminalStageKey(key: string): boolean {
  return TERMINAL_STAGES.has(key);
}

/** Protegida = etapa de entrada ou terminal/semântica da pipeline. */
export function isProtectedStageKey(pipeline: CrmPipelineKey, key: string): boolean {
  return isProtectedCrmStage(pipeline, key);
}

/** Pipelines que já têm configuração/uso e precisam aparecer para o tenant. */
async function configuredPipelineKeys(tenantId: string): Promise<string[]> {
  const [stages, cards, scouts] = await Promise.all([
    db.selectDistinct({ pipeline: pipelineStagesTable.pipeline })
      .from(pipelineStagesTable)
      .where(eq(pipelineStagesTable.tenantId, tenantId)),
    db.selectDistinct({ pipeline: workCardsTable.pipeline })
      .from(workCardsTable)
      .where(eq(workCardsTable.tenantId, tenantId)),
    db.select({ id: scoutOportunidadesTable.id })
      .from(scoutOportunidadesTable)
      .where(eq(scoutOportunidadesTable.tenantId, tenantId))
      .limit(1),
  ]);
  const keys = new Set<string>(stages.map((row) => String(row.pipeline)));
  for (const row of cards) keys.add(String(row.pipeline));
  // Relacionamento usa a própria tabela de deals; quem já configurou etapas
  // dessas pipelines foi coberto por `pipeline_stages`.
  if (scouts.length > 0) keys.add("scout");
  return Array.from(keys).filter(isCrmPipelineKey);
}

/**
 * Garante as linhas de pipeline do tenant sem sobrescrever personalizações.
 *
 * - Tenant novo (sem nenhuma etapa cadastrada) recebe o padrão completo do CRM.
 * - Tenant existente recebe as pipelines que já usa; as demais ficam
 *   disponíveis para "Criar pipeline" em Gerenciar pipelines.
 */
export async function ensureTenantPipelines(tenantId: string) {
  const existing = await db
    .select()
    .from(crmPipelinesTable)
    .where(eq(crmPipelinesTable.tenantId, tenantId));

  const used = await configuredPipelineKeys(tenantId);
  const seedAll = existing.length === 0 && used.length === 0;
  const desired = new Set<string>(seedAll ? CRM_PIPELINE_KEYS : used);
  // Depois da primeira configuração, qualquer pipeline que apareça em etapas
  // (inclusive criada por versões anteriores) precisa existir na lista.
  for (const row of existing) {
    if (row.key) desired.add(row.key);
  }
  const missing = Array.from(desired).filter(
    (key) => isCrmPipelineKey(key) && !existing.some((row) => row.key === key),
  );

  if (missing.length > 0) {
    const maxOrdem = existing.reduce((max, row) => Math.max(max, row.ordem), -1);
    const ordered = CRM_PIPELINE_KEYS.filter((key) => missing.includes(key));
    await db.insert(crmPipelinesTable).values(
      ordered.map((key, index) => ({
        tenantId,
        key,
        label: crmPipelineDefaultLabel(key),
        ordem: maxOrdem + 1 + index,
        isSystem: true,
      })),
    ).onConflictDoNothing();
  }

  return db
    .select()
    .from(crmPipelinesTable)
    .where(eq(crmPipelinesTable.tenantId, tenantId))
    .orderBy(crmPipelinesTable.ordem, crmPipelinesTable.createdAt);
}

async function pipelineStageKeys(tenantId: string, pipeline: CrmPipelineKey): Promise<string[]> {
  const rows = await db
    .select({ key: pipelineStagesTable.key })
    .from(pipelineStagesTable)
    .where(and(eq(pipelineStagesTable.tenantId, tenantId), eq(pipelineStagesTable.pipeline, pipeline)));
  return rows.map((row) => String(row.key));
}

/** Quantidade de registros vinculados à etapa (não só "existe 1"). */
export async function stageUsageCount(
  tenantId: string,
  pipeline: CrmPipelineKey,
  stageKey: string,
): Promise<number> {
  if (pipeline === "execucao" || pipeline === "suporte") {
    const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(workCardsTable).where(and(
      eq(workCardsTable.tenantId, tenantId),
      eq(workCardsTable.pipeline, pipeline),
      eq(workCardsTable.etapa, stageKey),
    ));
    return Number(row?.total ?? 0);
  }
  if (pipeline === "aquecimento" || pipeline === "parceiros") {
    const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(dealsTable).where(and(
      eq(dealsTable.tenantId, tenantId),
      eq(dealsTable.relationshipStage, stageKey),
    ));
    return Number(row?.total ?? 0);
  }
  if (pipeline === "scout") {
    const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(scoutOportunidadesTable).where(and(
      eq(scoutOportunidadesTable.tenantId, tenantId),
      eq(scoutOportunidadesTable.pipelineStage, stageKey),
    ));
    return Number(row?.total ?? 0);
  }
  const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(dealsTable).where(and(
    eq(dealsTable.tenantId, tenantId),
    eq(dealsTable.etapa, stageKey),
  ));
  return Number(row?.total ?? 0);
}

/**
 * Move os registros de uma etapa para outra na MESMA pipeline. Usado dentro da
 * transação de retirada da etapa; os vínculos (deal, card, oportunidade) e o
 * histórico são preservados — muda apenas a etapa.
 */
export async function moveStageRecords(
  tx: any,
  tenantId: string,
  pipeline: CrmPipelineKey,
  fromKey: string,
  toKey: string,
): Promise<number> {
  if (pipeline === "execucao" || pipeline === "suporte") {
    const rows = await tx.update(workCardsTable)
      .set({ etapa: toKey, updatedAt: new Date() })
      .where(and(
        eq(workCardsTable.tenantId, tenantId),
        eq(workCardsTable.pipeline, pipeline),
        eq(workCardsTable.etapa, fromKey),
      ))
      .returning({ id: workCardsTable.id });
    return rows.length;
  }
  if (pipeline === "aquecimento" || pipeline === "parceiros") {
    const rows = await tx.update(dealsTable)
      .set({ relationshipStage: toKey, updatedAt: new Date() })
      .where(and(
        eq(dealsTable.tenantId, tenantId),
        eq(dealsTable.relationshipStage, fromKey),
      ))
      .returning({ id: dealsTable.id });
    return rows.length;
  }
  if (pipeline === "scout") {
    const rows = await tx.update(scoutOportunidadesTable)
      .set({ pipelineStage: toKey })
      .where(and(
        eq(scoutOportunidadesTable.tenantId, tenantId),
        eq(scoutOportunidadesTable.pipelineStage, fromKey),
      ))
      .returning({ id: scoutOportunidadesTable.id });
    return rows.length;
  }
  const rows = await tx.update(dealsTable)
    .set({ etapa: toKey, updatedAt: new Date() })
    .where(and(
      eq(dealsTable.tenantId, tenantId),
      eq(dealsTable.etapa, fromKey),
    ))
    .returning({ id: dealsTable.id });
  return rows.length;
}

export type PipelineUsage = {
  negocios: number;
  negociosAtivos: number;
  etapas: number;
};

/** Impacto de arquivar/remover: quantos negócios existem e quantos estão ativos. */
export async function pipelineUsage(
  tenantId: string,
  pipeline: CrmPipelineKey,
): Promise<PipelineUsage> {
  const stageKeys = await pipelineStageKeys(tenantId, pipeline);
  const stageCount = stageKeys.length;

  if (pipeline === "comercial") {
    const [total] = await db.select({ total: sql<number>`count(*)::int` }).from(dealsTable)
      .where(and(eq(dealsTable.tenantId, tenantId), isNull(dealsTable.archivedAt)));
    const [active] = await db.select({ total: sql<number>`count(*)::int` }).from(dealsTable)
      .where(and(
        eq(dealsTable.tenantId, tenantId),
        isNull(dealsTable.archivedAt),
        notInArray(dealsTable.etapa, ["ganho", "perdido"]),
      ));
    return { negocios: Number(total?.total ?? 0), negociosAtivos: Number(active?.total ?? 0), etapas: stageCount };
  }
  if (pipeline === "execucao" || pipeline === "suporte") {
    const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(workCardsTable)
      .where(and(eq(workCardsTable.tenantId, tenantId), eq(workCardsTable.pipeline, pipeline)));
    const total = Number(row?.total ?? 0);
    return { negocios: total, negociosAtivos: total, etapas: stageCount };
  }
  if (pipeline === "scout") {
    const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(scoutOportunidadesTable)
      .where(eq(scoutOportunidadesTable.tenantId, tenantId));
    const total = Number(row?.total ?? 0);
    return { negocios: total, negociosAtivos: total, etapas: stageCount };
  }
  // aquecimento / parceiros: negócios ativos são os que estão em alguma etapa
  // desta pipeline via relationshipStage.
  if (stageKeys.length === 0) return { negocios: 0, negociosAtivos: 0, etapas: 0 };
  const [row] = await db.select({ total: sql<number>`count(*)::int` }).from(dealsTable)
    .where(and(
      eq(dealsTable.tenantId, tenantId),
      inArray(dealsTable.relationshipStage, stageKeys),
    ));
  const total = Number(row?.total ?? 0);
  return { negocios: total, negociosAtivos: total, etapas: stageCount };
}

export const CRM_PIPELINE_CATALOG_FOR_API = CRM_PIPELINE_CATALOG;

export type StageRemovalDecision =
  | { ok: true; destinoKey: string | null }
  | { ok: false; code: string; error: string };

/**
 * Regras puras de retirada de etapa, compartilhadas pela rota e pelos testes:
 * ganho/perdido são protegidas; com registros vinculados o destino precisa ser
 * uma etapa ativa da mesma pipeline (e nunca ganho/perdido, para não mudar o
 * resultado sem registro de fechamento).
 */
export function validateStageRemoval(input: {
  stageKey: string;
  stageLabel?: string;
  pipeline?: CrmPipelineKey;
  isSystem?: boolean;
  negocios: number;
  destinos: Array<{ key: string; label: string }>;
  destinoKey?: string | null;
}): StageRemovalDecision {
  if (input.pipeline && CRM_PIPELINE_ENTRY_STAGE[input.pipeline] === input.stageKey) {
    return {
      ok: false,
      code: "PIPELINE_ENTRY_STAGE_PROTECTED",
      error: "Esta é a etapa de entrada da pipeline: novos negócios nascem nela. Renomeie ou mantenha a etapa; para trocar a entrada, crie a etapa desejada e ajuste o fluxo antes.",
    };
  }
  const terminalSet = input.pipeline ? crmPipelineTerminalStages(input.pipeline) : TERMINAL_STAGES;
  if (terminalSet.has(input.stageKey)) {
    return {
      ok: false,
      code: "PIPELINE_TERMINAL_STAGE_PROTECTED",
      error: "Esta etapa sustenta cálculos, relatórios ou automações do CRM (ganho/perdido/entrega/encerramento) e não pode ser retirada. Você pode renomeá-la.",
    };
  }
  if (input.isSystem) {
    return {
      ok: false,
      code: "PIPELINE_SYSTEM_STAGE_PROTECTED",
      error: "Etapas padrão do sistema não podem ser retiradas: elas mantêm as chaves usadas por automações e relatórios. Renomeie ou reordene; a retirada vale para etapas criadas pelo tenant.",
    };
  }

  if (input.negocios <= 0) return { ok: true, destinoKey: null };

  const destino = input.destinos.find((item) => item.key === input.destinoKey);
  if (!destino) {
    return {
      ok: false,
      code: "PIPELINE_STAGE_INVALID_DESTINATION",
      error: "Escolha uma etapa ativa de destino na mesma pipeline para mover os registros antes de retirar.",
    };
  }
  if ((input.pipeline ? crmPipelineTerminalStages(input.pipeline) : TERMINAL_STAGES).has(destino.key)) {
    return {
      ok: false,
      code: "PIPELINE_STAGE_TERMINAL_DESTINATION",
      error: "A etapa de destino não pode ser ganho/perdido — isso mudaria o resultado dos negócios sem registro de fechamento.",
    };
  }
  return { ok: true, destinoKey: destino.key };
}
