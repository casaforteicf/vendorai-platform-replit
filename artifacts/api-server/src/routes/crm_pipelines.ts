import { Router, type IRouter } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, crmPipelinesTable } from "@workspace/db";
import { z } from "zod/v4";
import {
  CRM_PIPELINE_CATALOG,
  crmPipelineDefaultLabel,
  isCrmPipelineKey,
} from "@workspace/vendor-brain/crm-pipelines";
import {
  canAccessTenant,
  canManageCrmConfig,
  ensureTenantPipelines,
  pipelineUsage,
} from "../lib/crm-pipeline-config.js";
import { writeConfigurationAudit } from "../lib/configuration-audit.js";

const router: IRouter = Router();

const pipelineKeySchema = z.string().trim().min(1).max(40);

function actor(req: any) {
  return {
    userId: req.user?.sub ?? req.user?.id ?? null,
    ip: String(req.headers["x-forwarded-for"] ?? req.ip ?? "") || null,
  };
}

function forbidden(res: any) {
  return res.status(403).json({
    error: "Somente Administradores ou perfis com gestão do CRM podem alterar pipelines.",
    code: "CRM_CONFIG_PERMISSION_REQUIRED",
  });
}

/**
 * Lista as pipelines do tenant com o impacto de cada uma.
 * `catalogo` traz os módulos ainda não provisionados (usados em "Criar pipeline").
 */
router.get("/tenants/:tenantId/crm/pipelines", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!canAccessTenant(req, tenantId)) return res.status(403).json({ error: "Forbidden" });

  try {
    const rows = await ensureTenantPipelines(tenantId);
    const includeArchived = String(req.query.incluirArquivadas ?? "") === "1";
    const visible = rows.filter((row) => includeArchived || !row.archivedAt);

    const pipelines = await Promise.all(visible.map(async (row) => {
      const usage = isCrmPipelineKey(row.key)
        ? await pipelineUsage(tenantId, row.key)
        : { negocios: 0, negociosAtivos: 0, etapas: 0 };
      return {
        id: row.id,
        key: row.key,
        label: row.label,
        ordem: row.ordem,
        isSystem: row.isSystem,
        archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
        versao: row.versao,
        ...usage,
      };
    }));

    const existentes = new Set(rows.map((row) => row.key));
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      pipelines,
      catalogo: CRM_PIPELINE_CATALOG,
      disponiveis: CRM_PIPELINE_CATALOG.filter((entry) => !existentes.has(entry.key)),
      podeGerenciar: canManageCrmConfig(req, tenantId),
    });
  } catch (error) {
    (req.log ?? console).error({ err: error, tenantId }, "crm-pipelines: falha ao listar pipelines");
    return res.status(500).json({ error: "Não foi possível carregar as pipelines do CRM." });
  }
});

/** Cria a pipeline a partir de um módulo ainda não provisionado no tenant. */
router.post("/tenants/:tenantId/crm/pipelines", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!canAccessTenant(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!canManageCrmConfig(req, tenantId)) return forbidden(res);

  const body = z.object({
    key: pipelineKeySchema,
    label: z.string().trim().min(1).max(60).optional(),
    versao: z.number().int().optional(),
  }).safeParse(req.body ?? {});
  if (!body.success) return res.status(422).json({ error: body.error.message });

  const { key } = body.data;
  if (!isCrmPipelineKey(key)) {
    return res.status(422).json({
      error: "Pipeline inválida. Escolha um dos módulos disponíveis.",
      code: "CRM_PIPELINE_UNKNOWN_KEY",
    });
  }

  const existing = await db
    .select({ id: crmPipelinesTable.id, archivedAt: crmPipelinesTable.archivedAt })
    .from(crmPipelinesTable)
    .where(and(eq(crmPipelinesTable.tenantId, tenantId), eq(crmPipelinesTable.key, key)))
    .limit(1);
  if (existing.length > 0) {
    return res.status(409).json({
      error: existing[0].archivedAt
        ? "Esta pipeline existe arquivada. Use Restaurar em vez de criar outra."
        : "Esta pipeline já está cadastrada neste tenant.",
      code: "CRM_PIPELINE_ALREADY_EXISTS",
      pipelineId: existing[0].id,
    });
  }

  const [max] = await db
    .select({ maxOrdem: sql<number>`coalesce(max(${crmPipelinesTable.ordem}), -1)` })
    .from(crmPipelinesTable)
    .where(eq(crmPipelinesTable.tenantId, tenantId));

  const [created] = await db.insert(crmPipelinesTable).values({
    tenantId,
    key,
    label: body.data.label ?? crmPipelineDefaultLabel(key),
    ordem: Number(max?.maxOrdem ?? -1) + 1,
    isSystem: true,
  }).onConflictDoNothing().returning();
  if (!created) {
    return res.status(409).json({
      error: "Esta pipeline já foi criada por outra sessão. Recarregue a lista.",
      code: "CRM_PIPELINE_ALREADY_EXISTS",
    });
  }

  await writeConfigurationAudit({
    tenantId,
    action: "criar",
    entity: "crm_pipeline",
    entityId: created.id,
    after: created,
    actor: actor(req),
  });

  const usage = await pipelineUsage(tenantId, key);
  return res.status(201).json({ ...created, ...usage });
});

const patchBodySchema = z.object({
  label: z.string().trim().min(1).max(60).optional(),
  ordem: z.number().int().min(0).max(99).optional(),
  arquivado: z.boolean().optional(),
  confirmar: z.boolean().optional(),
  versao: z.number().int().positive().optional(),
});

/** Renomeia, reordena, arquiva e restaura. Nunca altera a `key` estável. */
router.patch("/tenants/:tenantId/crm/pipelines/:id", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!canAccessTenant(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!canManageCrmConfig(req, tenantId)) return forbidden(res);

  const parsed = patchBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });
  if (Object.keys(parsed.data).filter((key) => key !== "versao" && key !== "confirmar").length === 0) {
    return res.status(422).json({ error: "Nenhuma alteração informada." });
  }

  const [current] = await db
    .select()
    .from(crmPipelinesTable)
    .where(and(eq(crmPipelinesTable.id, String(req.params.id)), eq(crmPipelinesTable.tenantId, tenantId)))
    .limit(1);
  if (!current) return res.status(404).json({ error: "Pipeline não encontrada neste tenant." });

  if (parsed.data.versao !== undefined && parsed.data.versao !== current.versao) {
    return res.status(409).json({
      error: "A configuração foi alterada em outra sessão. Recarregue antes de salvar.",
      code: "CRM_PIPELINE_VERSION_CONFLICT",
      versaoAtual: current.versao,
    });
  }

  const next: Record<string, unknown> = { updatedAt: new Date(), versao: current.versao + 1 };
  if (parsed.data.label !== undefined) next.label = parsed.data.label;
  if (parsed.data.ordem !== undefined) next.ordem = parsed.data.ordem;

  let usage: Awaited<ReturnType<typeof pipelineUsage>> | null = null;
  if (parsed.data.arquivado === true && !current.archivedAt) {
    usage = isCrmPipelineKey(current.key) ? await pipelineUsage(tenantId, current.key) : null;
    if (usage && usage.negociosAtivos > 0 && parsed.data.confirmar !== true) {
      return res.status(409).json({
        error: `Esta pipeline tem ${usage.negociosAtivos} negócio(s) ativo(s). Confirme o arquivamento para ocultá-la da navegação, preservando os registros e o histórico.`,
        code: "CRM_PIPELINE_HAS_ACTIVE_RECORDS",
        impacto: usage,
      });
    }
    next.archivedAt = new Date();
    next.archivedBy = req.user?.sub ?? null;
  }
  if (parsed.data.arquivado === false) {
    next.archivedAt = null;
    next.archivedBy = null;
  }

  const [updated] = await db
    .update(crmPipelinesTable)
    .set(next)
    .where(and(eq(crmPipelinesTable.id, current.id), eq(crmPipelinesTable.tenantId, tenantId)))
    .returning();

  await writeConfigurationAudit({
    tenantId,
    action: "atualizar",
    entity: "crm_pipeline",
    entityId: current.id,
    before: current,
    after: updated,
    actor: actor(req),
  });

  return res.json({ ...updated, ...(usage ?? {}) });
});

/** Reordena em uma única transação; repetir a mesma lista é idempotente. */
router.post("/tenants/:tenantId/crm/pipelines/reorder", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!canAccessTenant(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!canManageCrmConfig(req, tenantId)) return forbidden(res);

  const parsed = z.object({ ids: z.array(z.string().min(1)).min(1).max(20) }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });

  const rows = await db
    .select({ id: crmPipelinesTable.id, key: crmPipelinesTable.key, ordem: crmPipelinesTable.ordem, versao: crmPipelinesTable.versao })
    .from(crmPipelinesTable)
    .where(eq(crmPipelinesTable.tenantId, tenantId));
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (parsed.data.ids.some((id) => !byId.has(id))) {
    return res.status(422).json({ error: "A lista de ordenação contém pipeline de outro tenant." });
  }
  if (parsed.data.ids.length !== rows.length) {
    return res.status(422).json({
      error: "Envie a lista completa de pipelines deste tenant para reordenar sem deixar posições ambíguas.",
      code: "CRM_PIPELINE_REORDER_INCOMPLETE",
    });
  }

  const before = parsed.data.ids.map((id) => ({ id, ordem: byId.get(id)!.ordem }));
  await db.transaction(async (tx) => {
    for (let index = 0; index < parsed.data.ids.length; index += 1) {
      const id = parsed.data.ids[index];
      await tx.update(crmPipelinesTable)
        .set({ ordem: index, versao: byId.get(id)!.versao + 1, updatedAt: new Date() })
        .where(and(eq(crmPipelinesTable.id, id), eq(crmPipelinesTable.tenantId, tenantId)));
    }
  });

  await writeConfigurationAudit({
    tenantId,
    action: "atualizar",
    entity: "crm_pipeline_order",
    after: parsed.data.ids.map((id, index) => ({ id, key: byId.get(id)!.key, ordem: index })),
    before,
    actor: actor(req),
  });

  const updated = await db
    .select()
    .from(crmPipelinesTable)
    .where(eq(crmPipelinesTable.tenantId, tenantId))
    .orderBy(crmPipelinesTable.ordem);
  return res.json({ pipelines: updated });
});

export default router;
