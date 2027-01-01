import { Router } from "express";
import { and, eq, or, sql } from "drizzle-orm";
import { z } from "zod/v4";
import { requireSameTenanOrSuperAdmin } from "../middlewares/auth.js";
import {
  db,
  dealsTable,
  notificationsTable,
  leadsTable,
  usersTable,
  tenantsTable,
  pipelineStagesTable,
  activitiesTable,
  tenantUserFunctionsTable,
  tenantCommercialPartnershipsTable,
  dealTenantParticipationsTable,
  intercompanyCommissionsTable,
  intercompanyCommissionPaymentsTable,
  erpTitulosTable,
  erpPagamentosTable,
} from "@workspace/db";
import { resolveCanonicalDealValue } from "../lib/deal-value.js";
import { resolveStagePermissions } from "../lib/partnership-permissions.js";

const router = Router();

const DEFAULT_PARTNER_PERMISSIONS = [
  "view_lead",
  "view_contacts",
  "create_activities",
  "move_pipeline",
  "create_proposal",
  "send_proposal",
  "negotiate",
  "close_deal",
  "assign_partner_user",
  "view_partner_progress",
  "open_support",
];

function isSuperAdmin(req: any) {
  return req.user?.platformRole === "super_admin";
}

function canManageOwnerTenant(req: any, tenantId: string) {
  return isSuperAdmin(req) || (
    req.user?.tenantId === tenantId &&
    (
      req.user?.platformRole === "tenant_admin" ||
      req.user?.userFunction === "administrador"
    )
  );
}

function currentTenantId(req: any) {
  return String(req.user?.tenantId ?? "");
}

function money(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function commissionAmount(baseAmount: number, type: "percent" | "fixed", percent: number, fixedAmount?: number | null) {
  if (type === "fixed") return Math.max(0, fixedAmount ?? 0);
  return Math.max(0, baseAmount * (percent / 100));
}

async function validatePartnerUsers(partnerTenantId: string, userIds: string[]) {
  if (userIds.length === 0) return true;
  const rows = await db.select({ id: usersTable.id }).from(usersTable)
    .where(and(eq(usersTable.tenantId, partnerTenantId), eq(usersTable.active, true)));
  const ids = new Set(rows.map((row) => row.id));
  return userIds.every((id) => ids.has(id));
}

async function assertParticipationAccess(req: any, participationId: string) {
  const [participation] = await db.select().from(dealTenantParticipationsTable)
    .where(eq(dealTenantParticipationsTable.id, participationId)).limit(1);
  if (!participation || participation.status !== "active") return { error: "NOT_FOUND" as const };

  if (isSuperAdmin(req)) return { participation };

  const tenantId = currentTenantId(req);
  if (tenantId !== participation.ownerTenantId && tenantId !== participation.partnerTenantId) {
    return { error: "FORBIDDEN" as const };
  }

  if (tenantId === participation.partnerTenantId) {
    const [partnership] = participation.partnershipId
      ? await db.select().from(tenantCommercialPartnershipsTable)
          .where(eq(tenantCommercialPartnershipsTable.id, participation.partnershipId)).limit(1)
      : [null];

    const isAdmin = req.user?.platformRole === "tenant_admin" || req.user?.userFunction === "administrador";
    const currentUserId = String(req.user?.sub ?? "");

    // authorizedUserIds pertence semanticamente ao tenant cadastrado como
    // partner na parceria. Quando o negócio nasceu nesse lado e foi enviado
    // no sentido inverso, não aplique essa lista aos usuários da outra empresa.
    if (partnership?.partnerTenantId === tenantId) {
      const authorized = partnership.authorizedUserIds ?? [];
      if (!isAdmin && authorized.length > 0 && !authorized.includes(currentUserId)) {
        return { error: "FORBIDDEN" as const };
      }
    }

    // Em qualquer sentido, se o trabalho foi atribuído a uma pessoa específica,
    // só ela (ou admin) pode operar o card.
    if (!isAdmin && participation.operationalUserId && participation.operationalUserId !== currentUserId) {
      return { error: "FORBIDDEN" as const };
    }
  }

  return { participation };
}

const createPartnershipSchema = z.object({
  partnerTenantId: z.string().min(1),
  relationshipType: z.string().trim().min(2).max(80).default("representante_comercial"),
  defaultCommissionPercent: z.coerce.number().min(0).max(100).default(15),
  defaultPermissions: z.array(z.string()).max(100).default(DEFAULT_PARTNER_PERMISSIONS),
  stagePermissions: z.record(z.string().trim().min(1).max(120), z.array(z.string()).max(100)).default({}),
  authorizedUserIds: z.array(z.string()).max(200).default([]),
  distributionMode: z.enum(["partner_queue", "manual_user", "round_robin", "least_loaded", "territory"]).default("partner_queue"),
  notes: z.string().trim().max(4000).nullable().optional(),
});

router.get("/tenants/:tenantId/commercial-partnerships", requireSameTenanOrSuperAdmin(), async (req, res) => {
  // tenant-audit: reviewed protected by requireSameTenanOrSuperAdmin before tenant data access
  const tenantId = String(req.params.tenantId);
  if (!isSuperAdmin(req) && currentTenantId(req) !== tenantId) {
    return res.status(403).json({ error: "FORBIDDEN" });
  }

  const rows = await db
    .select({
      partnership: tenantCommercialPartnershipsTable,
      ownerName: tenantsTable.name,
    })
    .from(tenantCommercialPartnershipsTable)
    .leftJoin(tenantsTable, eq(tenantsTable.id, tenantCommercialPartnershipsTable.ownerTenantId))
    .where(or(
      eq(tenantCommercialPartnershipsTable.ownerTenantId, tenantId),
      eq(tenantCommercialPartnershipsTable.partnerTenantId, tenantId),
    ));

  const enriched = await Promise.all(rows.map(async ({ partnership, ownerName }) => {
    const [partner] = await db.select({ name: tenantsTable.name, tenantCode: tenantsTable.tenantCode })
      .from(tenantsTable).where(eq(tenantsTable.id, partnership.partnerTenantId)).limit(1);
    return { ...partnership, ownerName, partnerName: partner?.name ?? null, partnerTenantCode: partner?.tenantCode ?? null };
  }));

  return res.json(enriched);
});

router.post("/tenants/:tenantId/commercial-partnerships", requireSameTenanOrSuperAdmin(), async (req, res) => {
  // tenant-audit: reviewed protected by requireSameTenanOrSuperAdmin before tenant data access
  const ownerTenantId = String(req.params.tenantId);
  if (!canManageOwnerTenant(req, ownerTenantId)) return res.status(403).json({ error: "FORBIDDEN" });

  const parsed = createPartnershipSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });
  if (parsed.data.partnerTenantId === ownerTenantId) {
    return res.status(422).json({ error: "A empresa representante deve ser diferente da empresa representada." });
  }

  const [partner] = await db.select({ id: tenantsTable.id, status: tenantsTable.status })
    .from(tenantsTable).where(eq(tenantsTable.id, parsed.data.partnerTenantId)).limit(1);
  if (!partner || partner.status !== "active") {
    return res.status(404).json({ error: "Empresa representante não encontrada ou inativa." });
  }

  if (!(await validatePartnerUsers(parsed.data.partnerTenantId, parsed.data.authorizedUserIds))) {
    return res.status(422).json({ error: "Um ou mais usuários autorizados não pertencem à empresa representante ou estão inativos." });
  }

  const [existing] = await db.select().from(tenantCommercialPartnershipsTable)
    .where(and(
      eq(tenantCommercialPartnershipsTable.ownerTenantId, ownerTenantId),
      eq(tenantCommercialPartnershipsTable.partnerTenantId, parsed.data.partnerTenantId),
      eq(tenantCommercialPartnershipsTable.relationshipType, parsed.data.relationshipType),
    )).limit(1);

  if (existing?.status === "active") {
    return res.status(409).json({ error: "Esta representação já está cadastrada." });
  }

  if (existing) {
    const [reactivated] = await db.update(tenantCommercialPartnershipsTable).set({
      status: "active",
      defaultCommissionPercent: String(parsed.data.defaultCommissionPercent),
      defaultPermissions: [...new Set(parsed.data.defaultPermissions)],
      stagePermissions: parsed.data.stagePermissions,
      authorizedUserIds: [...new Set(parsed.data.authorizedUserIds)],
      distributionMode: parsed.data.distributionMode,
      notes: parsed.data.notes ?? null,
      updatedAt: new Date(),
    }).where(eq(tenantCommercialPartnershipsTable.id, existing.id)).returning();

    return res.status(200).json(reactivated);
  }

  const [created] = await db.insert(tenantCommercialPartnershipsTable).values({
    ownerTenantId,
    partnerTenantId: parsed.data.partnerTenantId,
    relationshipType: parsed.data.relationshipType,
    status: "active",
    defaultCommissionPercent: String(parsed.data.defaultCommissionPercent),
    defaultPermissions: [...new Set(parsed.data.defaultPermissions)],
    stagePermissions: parsed.data.stagePermissions,
    authorizedUserIds: [...new Set(parsed.data.authorizedUserIds)],
    distributionMode: parsed.data.distributionMode,
    notes: parsed.data.notes ?? null,
    createdByUserId: req.user?.sub ?? null,
  }).returning();

  return res.status(201).json(created);
});

const updatePartnershipSchema = createPartnershipSchema
  .omit({ partnerTenantId: true })
  .partial()
  .extend({ status: z.enum(["active", "inactive"]).optional() });

router.patch("/commercial-partnerships/:partnershipId", async (req, res) => {
  const partnershipId = String(req.params.partnershipId);
  const [existing] = await db.select().from(tenantCommercialPartnershipsTable)
    .where(eq(tenantCommercialPartnershipsTable.id, partnershipId)).limit(1);
  if (!existing) return res.status(404).json({ error: "Representação não encontrada." });
  if (!canManageOwnerTenant(req, existing.ownerTenantId)) return res.status(403).json({ error: "FORBIDDEN" });

  const parsed = updatePartnershipSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });

  if (parsed.data.authorizedUserIds && !(await validatePartnerUsers(existing.partnerTenantId, parsed.data.authorizedUserIds))) {
    return res.status(422).json({ error: "Um ou mais usuários autorizados não pertencem à empresa representante ou estão inativos." });
  }

  const [updated] = await db.update(tenantCommercialPartnershipsTable).set({
    ...(parsed.data.relationshipType !== undefined ? { relationshipType: parsed.data.relationshipType } : {}),
    ...(parsed.data.defaultCommissionPercent !== undefined ? { defaultCommissionPercent: String(parsed.data.defaultCommissionPercent) } : {}),
    ...(parsed.data.defaultPermissions !== undefined ? { defaultPermissions: [...new Set(parsed.data.defaultPermissions)] } : {}),
    ...(parsed.data.stagePermissions !== undefined ? { stagePermissions: parsed.data.stagePermissions } : {}),
    ...(parsed.data.authorizedUserIds !== undefined ? { authorizedUserIds: [...new Set(parsed.data.authorizedUserIds)] } : {}),
    ...(parsed.data.distributionMode !== undefined ? { distributionMode: parsed.data.distributionMode } : {}),
    ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
    ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
    updatedAt: new Date(),
  }).where(eq(tenantCommercialPartnershipsTable.id, partnershipId)).returning();

  return res.json(updated);
});

const shareDealSchema = z.object({
  partnershipId: z.string().min(1),
  role: z.enum(["responsible", "participant"]).default("responsible"),
  operationalUserId: z.string().min(1).nullable().optional(),
  functionId: z.string().min(1).nullable().optional(),
  pipeline: z.enum(["comercial", "aquecimento", "parceiros", "execucao", "suporte"]).default("comercial"),
  stage: z.string().trim().min(1).max(120).optional(),
  permissions: z.array(z.string()).max(100).optional(),
  commissionType: z.enum(["percent", "fixed"]).default("percent"),
  commissionPercent: z.coerce.number().min(0).max(100).optional(),
  commissionFixedAmount: z.coerce.number().min(0).nullable().optional(),
});

const SHARED_PIPELINES = ["comercial", "aquecimento", "parceiros", "execucao", "suporte"] as const;

function normalizeStageLabel(value: string | null | undefined) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function userMatchesResponsibleFunctions(
  user: { active?: boolean | null; platformRole?: string | null; userFunction?: string | null; customFunctionId?: string | null },
  responsibleFunctions: string[] | null | undefined,
) {
  if (user.active !== true) return false;
  if (user.platformRole === "super_admin" || user.platformRole === "tenant_admin" || user.userFunction === "administrador") return true;
  const configured = responsibleFunctions ?? [];
  if (configured.length === 0) return true;
  const refs = new Set<string>();
  if (user.userFunction) refs.add(`builtin:${user.userFunction}`);
  if (user.customFunctionId) refs.add(`custom:${user.customFunctionId}`);
  return configured.some((value) => refs.has(value));
}

async function resolveStageForTenant(input: {
  tenantId: string;
  pipeline: typeof SHARED_PIPELINES[number];
  requestedStage?: string | null;
  sourceStage?: string | null;
  sourceLabel?: string | null;
}) {
  const stages = await db.select({
    id: pipelineStagesTable.id,
    key: pipelineStagesTable.key,
    label: pipelineStagesTable.label,
    ordem: pipelineStagesTable.ordem,
    slaMinutos: pipelineStagesTable.slaMinutos,
    responsaveisFuncoes: pipelineStagesTable.responsaveisFuncoes,
  }).from(pipelineStagesTable).where(and(
    eq(pipelineStagesTable.tenantId, input.tenantId),
    eq(pipelineStagesTable.pipeline, input.pipeline),
  ));

  const ordered = [...stages].sort((a, b) => a.ordem - b.ordem);
  if (input.requestedStage) {
    return ordered.find((stage) => stage.key === input.requestedStage) ?? null;
  }

  const byKey = input.sourceStage
    ? ordered.find((stage) => stage.key === input.sourceStage)
    : null;
  if (byKey) return byKey;

  const normalizedSource = normalizeStageLabel(input.sourceLabel || input.sourceStage);
  if (normalizedSource) {
    const byLabel = ordered.find((stage) => normalizeStageLabel(stage.label) === normalizedSource);
    if (byLabel) return byLabel;
  }

  return null;
}

async function resolveOperationalUser(input: {
  tenantId: string;
  requestedUserId?: string | null;
  responsibleFunctions?: string[] | null;
}) {
  const users = await db.select({
    id: usersTable.id,
    active: usersTable.active,
    platformRole: usersTable.platformRole,
    userFunction: usersTable.userFunction,
    customFunctionId: usersTable.customFunctionId,
  }).from(usersTable).where(eq(usersTable.tenantId, input.tenantId));

  if (input.requestedUserId) {
    const requested = users.find((user) => user.id === input.requestedUserId);
    if (requested && userMatchesResponsibleFunctions(requested, input.responsibleFunctions)) return requested.id;
  }

  return users.find((user) => userMatchesResponsibleFunctions(user, input.responsibleFunctions))?.id ?? null;
}

router.post("/deals/:dealId/share-with-partner", async (req, res) => {
  const dealId = String(req.params.dealId);
  const [deal] = await db.select().from(dealsTable).where(eq(dealsTable.id, dealId)).limit(1);
  if (!deal) return res.status(404).json({ error: "Negócio não encontrado." });
  if (!canManageOwnerTenant(req, deal.tenantId)) return res.status(403).json({ error: "FORBIDDEN" });

  const parsed = shareDealSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });

  const [partnership] = await db.select().from(tenantCommercialPartnershipsTable)
    .where(and(
      eq(tenantCommercialPartnershipsTable.id, parsed.data.partnershipId),
      eq(tenantCommercialPartnershipsTable.ownerTenantId, deal.tenantId),
      eq(tenantCommercialPartnershipsTable.status, "active"),
    )).limit(1);
  if (!partnership) return res.status(422).json({ error: "Representação ativa não encontrada para este negócio." });

  if (parsed.data.operationalUserId) {
    const ok = await validatePartnerUsers(partnership.partnerTenantId, [parsed.data.operationalUserId]);
    if (!ok) return res.status(422).json({ error: "O responsável operacional precisa pertencer à empresa representante." });
  }

  const [ownerTenantForFinance] = await db.select({ name: tenantsTable.name })
    .from(tenantsTable).where(eq(tenantsTable.id, deal.tenantId)).limit(1);
  const [partnerTenantForFinance] = await db.select({ name: tenantsTable.name })
    .from(tenantsTable).where(eq(tenantsTable.id, partnership.partnerTenantId)).limit(1);
  const ownerTenantNameForFinance = ownerTenantForFinance?.name ?? deal.tenantId;
  const partnerTenantNameForFinance = partnerTenantForFinance?.name ?? partnership.partnerTenantId;

  const commissionPercent = parsed.data.commissionPercent ?? Number(partnership.defaultCommissionPercent ?? 15);
  const baseAmount = await resolveCanonicalDealValue(deal.id, deal.tenantId);
  const fixedAmount = parsed.data.commissionFixedAmount ?? null;
  const amount = commissionAmount(baseAmount, parsed.data.commissionType, commissionPercent, fixedAmount);
  const permissions = [...new Set(parsed.data.permissions ?? partnership.defaultPermissions ?? DEFAULT_PARTNER_PERMISSIONS)];

  const result = await db.transaction(async (tx) => {
    // Only one company can be the primary responsible at a time. Previous
    // representatives remain participants so their history/commission is preserved.
    if (parsed.data.role === "responsible") {
      await tx.update(dealTenantParticipationsTable).set({
        role: "participant",
        updatedAt: new Date(),
      }).where(and(
        eq(dealTenantParticipationsTable.dealId, dealId),
        eq(dealTenantParticipationsTable.status, "active"),
        eq(dealTenantParticipationsTable.role, "responsible"),
      ));
    }

    const [current] = await tx.select().from(dealTenantParticipationsTable)
      .where(and(
        eq(dealTenantParticipationsTable.dealId, dealId),
        eq(dealTenantParticipationsTable.partnerTenantId, partnership.partnerTenantId),
      )).limit(1);

    const participation = current
      ? (await tx.update(dealTenantParticipationsTable).set({
          partnershipId: partnership.id,
          role: parsed.data.role,
          status: "active",
          operationalUserId: parsed.data.operationalUserId ?? null,
          functionId: parsed.data.functionId ?? current.functionId ?? null,
          pipeline: parsed.data.pipeline,
          stage: parsed.data.stage ?? current.stage ?? deal.etapa,
          stageEnteredAt: new Date(),
          permissions,
          commissionType: parsed.data.commissionType,
          commissionPercent: String(commissionPercent),
          commissionFixedAmount: fixedAmount === null ? null : String(fixedAmount),
          endedAt: null,
          updatedAt: new Date(),
        }).where(eq(dealTenantParticipationsTable.id, current.id)).returning())[0]
      : (await tx.insert(dealTenantParticipationsTable).values({
          dealId,
          ownerTenantId: deal.tenantId,
          partnerTenantId: partnership.partnerTenantId,
          partnershipId: partnership.id,
          role: parsed.data.role,
          status: "active",
          operationalUserId: parsed.data.operationalUserId ?? null,
          functionId: parsed.data.functionId ?? null,
          pipeline: parsed.data.pipeline,
          stage: parsed.data.stage ?? deal.etapa,
          stageEnteredAt: new Date(),
          permissions,
          commissionType: parsed.data.commissionType,
          commissionPercent: String(commissionPercent),
          commissionFixedAmount: fixedAmount === null ? null : String(fixedAmount),
          sharedByUserId: req.user?.sub ?? null,
        }).returning())[0];

    if (!participation) throw new Error("Failed to create deal participation");

    const [existingCommission] = await tx.select().from(intercompanyCommissionsTable)
      .where(eq(intercompanyCommissionsTable.participationId, participation.id)).limit(1);

    const commission = existingCommission
      ? (await tx.update(intercompanyCommissionsTable).set({
          commissionType: parsed.data.commissionType,
          percent: String(commissionPercent),
          fixedAmount: fixedAmount === null ? null : String(fixedAmount),
          baseAmount: String(baseAmount.toFixed(2)),
          amount: String(amount.toFixed(2)),
          adjustedByUserId: req.user?.sub ?? null,
          updatedAt: new Date(),
        }).where(eq(intercompanyCommissionsTable.id, existingCommission.id)).returning())[0]
      : (await tx.insert(intercompanyCommissionsTable).values({
          dealId,
          participationId: participation.id,
          payerTenantId: deal.tenantId,
          beneficiaryTenantId: partnership.partnerTenantId,
          commissionType: parsed.data.commissionType,
          percent: String(commissionPercent),
          fixedAmount: fixedAmount === null ? null : String(fixedAmount),
          baseAmount: String(baseAmount.toFixed(2)),
          amount: String(amount.toFixed(2)),
          status: "prevista",
          adjustedByUserId: req.user?.sub ?? null,
        }).returning())[0];

    // Financeiro/fluxo de caixa nasce junto com a comissão prevista, não só
    // na primeira baixa. Os dois títulos compartilham a mesma origem lógica.
    let commissionWithFinance = commission;
    let payerTitleId = commission.payerTitleId;
    let beneficiaryTitleId = commission.beneficiaryTitleId;
    const dueAt = commission.dueAt ?? deal.dataFechamentoPrevista ?? new Date();

    if (!payerTitleId) {
      const [payerTitle] = await tx.insert(erpTitulosTable).values({
        tenantId: deal.tenantId,
        tipo: "pagar",
        categoria: "despesa",
        descricao: `Comissão de representação • ${deal.titulo}`,
        pessoa: partnerTenantNameForFinance,
        valorOriginal: String(amount.toFixed(2)),
        valorPago: String(money(commission.paidAmount).toFixed(2)),
        vencimento: dueAt,
        status: money(commission.paidAmount) >= amount && amount > 0 ? "pago" : "pendente",
        origemTipo: "intercompany_commission",
        origemId: commission.id,
        observacoes: "Comissão inter-tenant prevista a partir do negócio compartilhado.",
      }).returning();
      payerTitleId = payerTitle?.id ?? null;
    }

    if (!beneficiaryTitleId) {
      const [beneficiaryTitle] = await tx.insert(erpTitulosTable).values({
        tenantId: partnership.partnerTenantId,
        tipo: "receber",
        categoria: "receita",
        descricao: `Comissão de representação • ${deal.titulo}`,
        pessoa: ownerTenantNameForFinance,
        valorOriginal: String(amount.toFixed(2)),
        valorPago: String(money(commission.paidAmount).toFixed(2)),
        vencimento: dueAt,
        status: money(commission.paidAmount) >= amount && amount > 0 ? "pago" : "pendente",
        origemTipo: "intercompany_commission",
        origemId: commission.id,
        observacoes: "Comissão inter-tenant prevista a partir do negócio compartilhado.",
      }).returning();
      beneficiaryTitleId = beneficiaryTitle?.id ?? null;
    }

    if (payerTitleId !== commission.payerTitleId || beneficiaryTitleId !== commission.beneficiaryTitleId) {
      const [synced] = await tx.update(intercompanyCommissionsTable).set({
        payerTitleId,
        beneficiaryTitleId,
        dueAt,
        updatedAt: new Date(),
      }).where(eq(intercompanyCommissionsTable.id, commission.id)).returning();
      if (synced) commissionWithFinance = synced;
    }

    return { participation, commission: commissionWithFinance };
  });

  return res.status(201).json(result);
});

// Encaminhamento em cadeia: empresa de origem ou participante com permissão
// pode solicitar trabalho a uma terceira empresa com parceria ativa direta.
// Não altera a origem canônica nem transfere comissões automaticamente.
const downstreamHandoffSchema = z.object({
  partnershipId: z.string().min(1),
  targetPipeline: z.enum(SHARED_PIPELINES).default("comercial"),
  targetStage: z.string().trim().min(1).max(120).optional(),
  operationalUserId: z.string().min(1).optional(),
  note: z.string().trim().min(3).max(2000),
});

router.post("/deals/:dealId/forward-to-company", async (req, res) => {
  const parsed = downstreamHandoffSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });
  const senderTenantId = currentTenantId(req);
  if (!senderTenantId) return res.status(403).json({ error: "Empresa atual não identificada." });
  const [deal] = await db.select().from(dealsTable)
    .where(eq(dealsTable.id, String(req.params.dealId))).limit(1);
  if (!deal) return res.status(404).json({ error: "Negócio não encontrado." });

  const senderIsOrigin = senderTenantId === deal.tenantId;
  let senderParticipation: typeof dealTenantParticipationsTable.$inferSelect | undefined;
  if (!senderIsOrigin) {
    [senderParticipation] = await db.select().from(dealTenantParticipationsTable)
      .where(and(
        eq(dealTenantParticipationsTable.dealId, deal.id),
        eq(dealTenantParticipationsTable.partnerTenantId, senderTenantId),
        eq(dealTenantParticipationsTable.status, "active"),
      )).limit(1);
    if (!senderParticipation) return res.status(403).json({ error: "Empresa sem participação ativa neste negócio." });
    const access = await assertParticipationAccess(req, senderParticipation.id);
    if (access.error) return res.status(403).json({ error: "Usuário sem acesso ao negócio compartilhado." });
    if (!senderParticipation.permissions?.includes("move_pipeline"))
      return res.status(403).json({ error: "Encaminhamento não permitido para esta participação." });
  } else if (!canManageOwnerTenant(req, deal.tenantId)) {
    return res.status(403).json({ error: "Somente administradores da origem podem encaminhar por este fluxo." });
  }

  const [partnership] = await db.select().from(tenantCommercialPartnershipsTable)
    .where(and(
      eq(tenantCommercialPartnershipsTable.id, parsed.data.partnershipId),
      eq(tenantCommercialPartnershipsTable.ownerTenantId, senderTenantId),
      eq(tenantCommercialPartnershipsTable.status, "active"),
    )).limit(1);
  if (!partnership || partnership.partnerTenantId === senderTenantId || partnership.partnerTenantId === deal.tenantId)
    return res.status(422).json({ error: "Selecione parceria ativa de saída para uma terceira empresa." });

  const destinationTenantId = partnership.partnerTenantId;
  const sourceStage = senderParticipation?.stage ?? deal.etapa;
  const stage = await resolveStageForTenant({
    tenantId: destinationTenantId,
    pipeline: parsed.data.targetPipeline,
    requestedStage: parsed.data.targetStage,
    sourceStage,
  });
  if (!stage) return res.status(409).json({
    error: "STAGE_MAPPING_REQUIRED",
    message: "Defina uma etapa existente na pipeline da empresa de destino.",
  });
  const operationalUserId = await resolveOperationalUser({
    tenantId: destinationTenantId,
    requestedUserId: parsed.data.operationalUserId,
    responsibleFunctions: stage.responsaveisFuncoes,
  });
  if (!operationalUserId) return res.status(422).json({ error: "STAGE_RESPONSIBLE_REQUIRED" });
  if (partnership.authorizedUserIds?.length && !partnership.authorizedUserIds.includes(operationalUserId))
    return res.status(403).json({ error: "Responsável não autorizado na parceria." });

  const [existing] = await db.select().from(dealTenantParticipationsTable)
    .where(and(
      eq(dealTenantParticipationsTable.dealId, deal.id),
      eq(dealTenantParticipationsTable.partnerTenantId, destinationTenantId),
    )).limit(1);
  if (existing) return res.status(409).json({
    error: "PARTICIPATION_EXISTS",
    message: "A empresa de destino já participou deste negócio. Use o fluxo de devolução/reativação para preservar o histórico.",
  });

  const now = new Date();
  const stageDueAt = stage.slaMinutos ? new Date(now.getTime() + stage.slaMinutos * 60000) : null;
  const created = await db.transaction(async (tx) => {
    const [participation] = await tx.insert(dealTenantParticipationsTable).values({
    dealId: deal.id,
    ownerTenantId: deal.tenantId,
    partnerTenantId: destinationTenantId,
    partnershipId: partnership.id,
    role: "participant",
    status: "active",
    operationalUserId,
    pipeline: parsed.data.targetPipeline,
    stage: stage.key,
    stageEnteredAt: now,
    stageDueAt,
    permissions: resolveStagePermissions(
      partnership.defaultPermissions ?? DEFAULT_PARTNER_PERMISSIONS,
      partnership.stagePermissions,
      stage.key,
    ),
    sharedByUserId: req.user?.sub ?? null,
    lastHandoffFromTenantId: senderTenantId,
    lastHandoffAt: now,
  }).returning();
    if (!participation) throw new Error("Falha ao registrar participação.");
    const [senderCompany] = await tx.select({ name: tenantsTable.name }).from(tenantsTable)
      .where(eq(tenantsTable.id, senderTenantId)).limit(1);
    await tx.insert(notificationsTable).values({
      tenantId: destinationTenantId,
      recipientUserId: operationalUserId,
      leadId: null,
      type: "info",
      category: "intercompany_handoff",
      title: "Nova solicitação de empresa parceira",
      message: [
        `Enviado por: ${senderCompany?.name ?? "Empresa parceira"}`,
        `Negócio: ${deal.titulo}`,
        `Solicitação: ${parsed.data.note}`,
        `Etapa: ${stage.label}`,
        "Próxima ação: conferir os dados compartilhados e registrar o atendimento.",
      ].join("\\n"),
    });
    return participation;
  });
  return res.status(201).json({
    dealId: deal.id,
    originTenantId: deal.tenantId,
    senderTenantId,
    destinationTenantId,
    participation: created,
    note: parsed.data.note,
    message: "Encaminhado sem alterar a origem do negócio.",
  });
});

const handoffCompanySchema = z.object({
  partnershipId: z.string().min(1),
  targetPipeline: z.enum(SHARED_PIPELINES).optional(),
  targetStage: z.string().trim().min(1).max(120).optional(),
  operationalUserId: z.string().min(1).nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
});

router.post("/deals/:dealId/handoff-company", async (req, res) => {
  const parsed = handoffCompanySchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });

  const dealId = String(req.params.dealId);
  const [deal] = await db.select().from(dealsTable).where(eq(dealsTable.id, dealId)).limit(1);
  if (!deal) return res.status(404).json({ error: "Negócio não encontrado." });

  const [partnership] = await db.select().from(tenantCommercialPartnershipsTable)
    .where(and(
      eq(tenantCommercialPartnershipsTable.id, parsed.data.partnershipId),
      eq(tenantCommercialPartnershipsTable.status, "active"),
    )).limit(1);
  if (!partnership) return res.status(404).json({ error: "Vínculo entre empresas não encontrado." });

  const companies = new Set([partnership.ownerTenantId, partnership.partnerTenantId]);
  if (!companies.has(deal.tenantId)) {
    return res.status(422).json({ error: "O negócio não pertence a nenhuma das empresas deste vínculo." });
  }

  const senderTenantId = currentTenantId(req);
  if (!isSuperAdmin(req) && !companies.has(senderTenantId)) {
    return res.status(403).json({ error: "FORBIDDEN" });
  }

  // A empresa que cadastrou o negócio é a origem canônica deste negócio,
  // independentemente do sentido cadastrado na parceria.
  const originTenantId = deal.tenantId;
  const participantTenantId = originTenantId === partnership.ownerTenantId
    ? partnership.partnerTenantId
    : partnership.ownerTenantId;

  if (!isSuperAdmin(req) && senderTenantId !== originTenantId && senderTenantId !== participantTenantId) {
    return res.status(403).json({ error: "FORBIDDEN" });
  }

  const [participation] = await db.select().from(dealTenantParticipationsTable)
    .where(and(
      eq(dealTenantParticipationsTable.dealId, dealId),
      eq(dealTenantParticipationsTable.partnerTenantId, participantTenantId),
    )).limit(1);

  // Se quem está enviando não é a origem, precisa existir participação ativa.
  if (!isSuperAdmin(req) && senderTenantId === participantTenantId && (!participation || participation.status !== "active")) {
    return res.status(403).json({ error: "Este negócio ainda não foi compartilhado com esta empresa." });
  }

  // A participação da empresa não autoriza automaticamente todos os seus usuários.
  // Reutilizar as regras de usuários autorizados e responsável operacional antes do handoff.
  if (!isSuperAdmin(req) && senderTenantId === participantTenantId && participation) {
    // O vínculo apresentado deve ser exatamente o vínculo ativo da participação:
    // outra parceria entre as mesmas empresas não concede acesso a este negócio.
    if (participation.partnershipId !== partnership.id) {
      return res.status(403).json({ error: "FORBIDDEN" });
    }
    const access = await assertParticipationAccess(req, participation.id);
    if (access.error) {
      return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ error: access.error });
    }
    if (!access.participation?.permissions?.includes("move_pipeline")) {
      return res.status(403).json({ error: "FORBIDDEN" });
    }
  }

  const destinationTenantId = senderTenantId === participantTenantId
    ? originTenantId
    : participantTenantId;

  const senderIsOrigin = senderTenantId === originTenantId || isSuperAdmin(req) && senderTenantId !== participantTenantId;
  const senderPipeline = senderIsOrigin
    ? "comercial"
    : ((participation?.pipeline as typeof SHARED_PIPELINES[number] | null) ?? "comercial");
  const senderStage = senderIsOrigin
    ? deal.etapa
    : (participation?.stage ?? deal.etapa);

  const [sourceStageConfig] = await db.select({ label: pipelineStagesTable.label })
    .from(pipelineStagesTable)
    .where(and(
      eq(pipelineStagesTable.tenantId, senderIsOrigin ? originTenantId : participantTenantId),
      eq(pipelineStagesTable.pipeline, senderPipeline),
      eq(pipelineStagesTable.key, senderStage),
    ))
    .limit(1);

  const targetPipeline = parsed.data.targetPipeline ?? senderPipeline;
  const targetStage = await resolveStageForTenant({
    tenantId: destinationTenantId,
    pipeline: targetPipeline,
    requestedStage: parsed.data.targetStage,
    sourceStage: senderStage,
    sourceLabel: sourceStageConfig?.label ?? senderStage,
  });

  if (!targetStage) {
    const available = await db.select({
      key: pipelineStagesTable.key,
      label: pipelineStagesTable.label,
      ordem: pipelineStagesTable.ordem,
    }).from(pipelineStagesTable).where(and(
      eq(pipelineStagesTable.tenantId, destinationTenantId),
      eq(pipelineStagesTable.pipeline, targetPipeline),
    ));
    return res.status(409).json({
      error: "STAGE_MAPPING_REQUIRED",
      message: "Não existe uma etapa equivalente configurada na empresa de destino. Selecione a etapa de entrada.",
      source: { pipeline: senderPipeline, stage: senderStage, label: sourceStageConfig?.label ?? senderStage },
      targetPipeline,
      availableStages: available.sort((a, b) => a.ordem - b.ordem),
    });
  }

  const operationalUserId = await resolveOperationalUser({
    tenantId: destinationTenantId,
    requestedUserId: parsed.data.operationalUserId ?? null,
    responsibleFunctions: targetStage.responsaveisFuncoes,
  });
  if (!operationalUserId) {
    return res.status(422).json({
      error: "STAGE_RESPONSIBLE_REQUIRED",
      message: "Não há usuário ativo compatível com a função responsável pela etapa de destino.",
    });
  }

  const now = new Date();
  const stageDueAt = targetStage.slaMinutos
    ? new Date(now.getTime() + targetStage.slaMinutos * 60 * 1000)
    : null;

  // A função externa é sempre procurada na empresa de origem, apontando para a
  // empresa participante. Isso preserva permissões/equipe sem transformar
  // usuários externos em usuários internos.
  const [externalFunction] = await db.select({ id: tenantUserFunctionsTable.id })
    .from(tenantUserFunctionsTable)
    .where(and(
      eq(tenantUserFunctionsTable.tenantId, originTenantId),
      eq(tenantUserFunctionsTable.kind, "external_company"),
      eq(tenantUserFunctionsTable.linkedTenantId, participantTenantId),
    ))
    .limit(1);

  let updatedParticipation = participation;

  if (destinationTenantId === participantTenantId) {
    const permissions = resolveStagePermissions(
      participation?.permissions?.length ? participation.permissions : (partnership.defaultPermissions ?? DEFAULT_PARTNER_PERMISSIONS),
      partnership.stagePermissions,
      targetStage.key,
    );

    if (participation) {
      [updatedParticipation] = await db.update(dealTenantParticipationsTable).set({
        partnershipId: partnership.id,
        status: "active",
        operationalUserId,
        functionId: externalFunction?.id ?? participation.functionId ?? null,
        pipeline: targetPipeline,
        stage: targetStage.key,
        stageEnteredAt: now,
        stageDueAt,
        lastHandoffFromTenantId: originTenantId,
        lastHandoffAt: now,
        permissions,
        endedAt: null,
        updatedAt: now,
      }).where(eq(dealTenantParticipationsTable.id, participation.id)).returning();
    } else {
      [updatedParticipation] = await db.insert(dealTenantParticipationsTable).values({
        dealId,
        ownerTenantId: originTenantId,
        partnerTenantId: participantTenantId,
        partnershipId: partnership.id,
        role: "participant",
        status: "active",
        operationalUserId,
        functionId: externalFunction?.id ?? null,
        pipeline: targetPipeline,
        stage: targetStage.key,
        stageEnteredAt: now,
        stageDueAt,
        lastHandoffFromTenantId: originTenantId,
        lastHandoffAt: now,
        permissions,
        sharedByUserId: req.user?.sub ?? null,
      }).returning();
    }

    if (externalFunction?.id && deal.leadId) {
      await db.update(leadsTable).set({
        representativeFunctionId: externalFunction.id,
        updatedAt: now,
      }).where(eq(leadsTable.id, deal.leadId));
    }
  } else {
    // Retorno para quem cadastrou: atualiza a posição da origem sem apagar a
    // participação da outra empresa, que continua disponível para consulta.
    if (targetPipeline !== "comercial") {
      return res.status(409).json({
        error: "OWNER_PIPELINE_TRANSFER_REQUIRED",
        message: "Para retornar a uma pipeline operacional da empresa de origem, conclua o handoff e use a movimentação de pipeline da própria empresa.",
      });
    }

    await db.update(dealsTable).set({
      etapa: targetStage.key,
      assignedTo: operationalUserId,
      updatedAt: now,
    }).where(eq(dealsTable.id, dealId));

    if (participation) {
      [updatedParticipation] = await db.update(dealTenantParticipationsTable).set({
        role: "participant",
        lastHandoffFromTenantId: participantTenantId,
        lastHandoffAt: now,
        updatedAt: now,
      }).where(eq(dealTenantParticipationsTable.id, participation.id)).returning();
    }
  }

  return res.json({
    dealId,
    shared: true,
    originTenantId,
    sourceTenantId: senderTenantId || originTenantId,
    destinationTenantId,
    destination: {
      pipeline: targetPipeline,
      stage: targetStage.key,
      stageLabel: targetStage.label,
      operationalUserId,
      stageDueAt,
      slaMinutes: targetStage.slaMinutos ?? null,
    },
    participation: updatedParticipation,
    note: parsed.data.note ?? null,
  });
});

// ─── Distribuição de leads para empresas parceiras ──────────────────────────
// A parceria comercial (vínculo entre tenants) e a função externa usada pelo
// motor de distribuição são registros distintos. O GET lista as parcerias
// ativas desta empresa como candidatas a receber o lead; o POST garante a
// função externa correspondente (idempotente) quando o lead é realmente
// enviado para a empresa parceira.

const PARTNER_LEAD_PERMISSION = "leads";

type PartnerLeadAssignmentRow = {
  id: string;
  partnerTenantId: string;
  partnerName: string | null;
  partnerTenantCode: string | null;
  relationshipType: string;
  distributionMode: string;
  functionId: string | null;
  leadAssignmentEnabled: boolean | null;
};

router.get("/tenants/:tenantId/lead-assignment/partners", requireSameTenanOrSuperAdmin(), async (req, res) => {
  // tenant-audit: reviewed protected by requireSameTenanOrSuperAdmin before tenant data access
  const tenantId = String(req.params.tenantId);
  if (!isSuperAdmin(req) && currentTenantId(req) !== tenantId) return res.status(403).json({ error: "FORBIDDEN" });

  const rows = await db
    .select({
      id: tenantCommercialPartnershipsTable.id,
      partnerTenantId: tenantCommercialPartnershipsTable.partnerTenantId,
      relationshipType: tenantCommercialPartnershipsTable.relationshipType,
      distributionMode: tenantCommercialPartnershipsTable.distributionMode,
      partnerName: tenantsTable.name,
      partnerTenantCode: tenantsTable.tenantCode,
      partnerStatus: tenantsTable.status,
    })
    .from(tenantCommercialPartnershipsTable)
    .innerJoin(tenantsTable, eq(tenantsTable.id, tenantCommercialPartnershipsTable.partnerTenantId))
    .where(and(
      eq(tenantCommercialPartnershipsTable.ownerTenantId, tenantId),
      eq(tenantCommercialPartnershipsTable.status, "active"),
    ));

  const functions = await db
    .select({
      id: tenantUserFunctionsTable.id,
      linkedTenantId: tenantUserFunctionsTable.linkedTenantId,
      permissions: tenantUserFunctionsTable.permissions,
      leadAssignmentEnabled: tenantUserFunctionsTable.leadAssignmentEnabled,
    })
    .from(tenantUserFunctionsTable)
    .where(and(
      eq(tenantUserFunctionsTable.tenantId, tenantId),
      eq(tenantUserFunctionsTable.kind, "external_company"),
    ));

  const partners: PartnerLeadAssignmentRow[] = rows
    .filter((row) => row.partnerStatus === "active")
    .map((row) => {
      const eligible = functions.find((fn) =>
        fn.linkedTenantId === row.partnerTenantId &&
        Array.isArray(fn.permissions) &&
        fn.permissions.includes(PARTNER_LEAD_PERMISSION) &&
        fn.leadAssignmentEnabled !== false,
      );
      return {
        id: row.id,
        partnerTenantId: row.partnerTenantId,
        partnerName: row.partnerName,
        partnerTenantCode: row.partnerTenantCode,
        relationshipType: row.relationshipType,
        distributionMode: row.distributionMode,
        functionId: eligible?.id ?? null,
        leadAssignmentEnabled: eligible?.leadAssignmentEnabled ?? null,
      };
    });

  return res.json(partners);
});

router.post("/tenants/:tenantId/lead-assignment/partners/:partnershipId", requireSameTenanOrSuperAdmin(), async (req, res) => {
  // tenant-audit: reviewed protected by canManageOwnerTenant (admin do tenant)
  const tenantId = String(req.params.tenantId);
  if (!canManageOwnerTenant(req, tenantId)) return res.status(403).json({ error: "FORBIDDEN" });

  const [partnership] = await db
    .select()
    .from(tenantCommercialPartnershipsTable)
    .where(and(
      eq(tenantCommercialPartnershipsTable.id, String(req.params.partnershipId)),
      eq(tenantCommercialPartnershipsTable.ownerTenantId, tenantId),
      eq(tenantCommercialPartnershipsTable.status, "active"),
    ))
    .limit(1);
  if (!partnership) {
    return res.status(404).json({
      error: "PARTNERSHIP_NOT_FOUND",
      message: "Empresa parceira não encontrada ou vínculo inativo.",
    });
  }

  const [partnerTenant] = await db
    .select({ id: tenantsTable.id, name: tenantsTable.name, tenantCode: tenantsTable.tenantCode, status: tenantsTable.status })
    .from(tenantsTable)
    .where(eq(tenantsTable.id, partnership.partnerTenantId))
    .limit(1);
  if (!partnerTenant || partnerTenant.status !== "active") {
    return res.status(422).json({
      error: "PARTNER_TENANT_INACTIVE",
      message: "A empresa parceira está inativa e não pode receber leads.",
    });
  }

  const functions = await db
    .select()
    .from(tenantUserFunctionsTable)
    .where(and(
      eq(tenantUserFunctionsTable.tenantId, tenantId),
      eq(tenantUserFunctionsTable.kind, "external_company"),
      eq(tenantUserFunctionsTable.linkedTenantId, partnerTenant.id),
    ));

  const existing = functions.find((fn) => Array.isArray(fn.permissions) && fn.permissions.includes(PARTNER_LEAD_PERMISSION))
    ?? functions[0];
  const now = new Date();

  if (existing) {
    const permissions = Array.isArray(existing.permissions) ? existing.permissions : [];
    const grantedLeadPermission = !permissions.includes(PARTNER_LEAD_PERMISSION);
    // leadAssignmentEnabled = false desliga a empresa até para escolha manual.
    // Como aqui o admin está enviando um lead explicitamente, o vínculo volta
    // a aceitar atribuição manual (null) sem entrar no rodízio automático.
    const reactivatedForManualAssignment = existing.leadAssignmentEnabled === false;

    if (grantedLeadPermission || reactivatedForManualAssignment) {
      const [updated] = await db
        .update(tenantUserFunctionsTable)
        .set({
          permissions: grantedLeadPermission ? [...permissions, PARTNER_LEAD_PERMISSION] : permissions,
          leadAssignmentEnabled: reactivatedForManualAssignment ? null : existing.leadAssignmentEnabled,
          updatedAt: now,
        })
        .where(eq(tenantUserFunctionsTable.id, existing.id))
        .returning();
      return res.json({
        functionId: updated.id,
        created: false,
        grantedLeadPermission,
        reactivatedForManualAssignment,
      });
    }

    return res.json({
      functionId: existing.id,
      created: false,
      grantedLeadPermission: false,
      reactivatedForManualAssignment: false,
    });
  }

  const fallbackName = (partnerTenant.name || partnerTenant.tenantCode || "Empresa parceira").trim().slice(0, 60);
  const [created] = await db
    .insert(tenantUserFunctionsTable)
    .values({
      tenantId,
      name: fallbackName,
      permissions: [PARTNER_LEAD_PERMISSION],
      kind: "external_company",
      linkedTenantId: partnerTenant.id,
      linkedTenantCode: partnerTenant.tenantCode,
      leadAccessScope: "assigned",
      representativeUserIds: Array.isArray(partnership.authorizedUserIds) ? partnership.authorizedUserIds : [],
      // null = pode ser escolhida manualmente, mas não entra no rodízio.
      leadAssignmentEnabled: null,
      leadAssignmentCities: [],
      leadAssignmentRegions: [],
      leadAssignmentSegments: [],
    })
    .returning();

  return res.status(201).json({
    functionId: created.id,
    created: true,
    grantedLeadPermission: true,
    reactivatedForManualAssignment: false,
  });
});

router.get("/tenants/:tenantId/representation-work", requireSameTenanOrSuperAdmin(), async (req, res) => {
  // tenant-audit: reviewed protected by requireSameTenanOrSuperAdmin before tenant data access
  const tenantId = String(req.params.tenantId);
  if (!isSuperAdmin(req) && currentTenantId(req) !== tenantId) return res.status(403).json({ error: "FORBIDDEN" });

  const rows = await db.select({
    participation: dealTenantParticipationsTable,
    deal: dealsTable,
    lead: {
      id: leadsTable.id,
      nome: leadsTable.nome,
      empresa: leadsTable.empresa,
      telefone: leadsTable.telefone,
      email: leadsTable.email,
    },
    functionName: tenantUserFunctionsTable.name,
    commission: intercompanyCommissionsTable,
    // Rótulo/SLA da etapa vêm da configuração da pipeline de quem executa.
    stageLabel: pipelineStagesTable.label,
    stageSlaMinutes: pipelineStagesTable.slaMinutos,
    originTenantName: tenantsTable.name,
  }).from(dealTenantParticipationsTable)
    .innerJoin(dealsTable, eq(dealsTable.id, dealTenantParticipationsTable.dealId))
    .leftJoin(leadsTable, eq(leadsTable.id, dealsTable.leadId))
    .leftJoin(tenantUserFunctionsTable, eq(tenantUserFunctionsTable.id, dealTenantParticipationsTable.functionId))
    .leftJoin(intercompanyCommissionsTable, eq(intercompanyCommissionsTable.participationId, dealTenantParticipationsTable.id))
    .leftJoin(pipelineStagesTable, and(
      eq(pipelineStagesTable.tenantId, dealTenantParticipationsTable.partnerTenantId),
      eq(pipelineStagesTable.pipeline, dealTenantParticipationsTable.pipeline),
      eq(pipelineStagesTable.key, dealTenantParticipationsTable.stage),
    ))
    .leftJoin(tenantsTable, eq(tenantsTable.id, dealTenantParticipationsTable.ownerTenantId))
    .where(and(
      eq(dealTenantParticipationsTable.partnerTenantId, tenantId),
      // ?status=all devolve também as participações encerradas (histórico).
      String(req.query.status ?? "active") === "all"
        ? undefined
        : eq(dealTenantParticipationsTable.status, "active"),
    ));

  const visible = [];
  for (const row of rows) {
    const access = await assertParticipationAccess(req, row.participation.id);
    if (!("error" in access)) visible.push(row);
  }
  return res.json(visible);
});

const assignSchema = z.object({ operationalUserId: z.string().min(1).nullable() });

router.patch("/representation-work/:participationId/assign", async (req, res) => {
  const participationId = String(req.params.participationId);
  const access = await assertParticipationAccess(req, participationId);
  if ("error" in access) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ error: access.error });

  const parsed = assignSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });

  const p = access.participation;
  if (!isSuperAdmin(req) && currentTenantId(req) !== p.partnerTenantId) return res.status(403).json({ error: "FORBIDDEN" });
  if (!p.permissions.includes("assign_partner_user")) return res.status(403).json({ error: "A parceria não permite redistribuição interna." });

  if (parsed.data.operationalUserId && !(await validatePartnerUsers(p.partnerTenantId, [parsed.data.operationalUserId]))) {
    return res.status(422).json({ error: "Usuário operacional inválido para a empresa representante." });
  }

  const [updated] = await db.update(dealTenantParticipationsTable).set({
    operationalUserId: parsed.data.operationalUserId,
    updatedAt: new Date(),
  }).where(eq(dealTenantParticipationsTable.id, p.id)).returning();

  return res.json(updated);
});

const stageSchema = z.object({
  etapa: z.string().trim().min(1).max(120),
  pipeline: z.enum(SHARED_PIPELINES).optional(),
  atividadeTitulo: z.string().trim().min(3).max(200).optional(),
  atividadeDescricao: z.string().trim().max(2000).optional(),
  observacaoPassagem: z.string().trim().max(2000).optional(),
});

router.patch("/representation-work/:participationId/stage", async (req, res) => {
  const participationId = String(req.params.participationId);
  const access = await assertParticipationAccess(req, participationId);
  if ("error" in access) return res.status(access.error === "NOT_FOUND" ? 404 : 403).json({ error: access.error });

  // A etapa da participação pertence ao tenant executor, não à empresa de origem.
  // O tenant de origem pode acompanhar o andamento, mas não movimentar o card externo.
  if (!isSuperAdmin(req) && currentTenantId(req) !== access.participation.partnerTenantId) {
    return res.status(403).json({ error: "FORBIDDEN" });
  }

  const parsed = stageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });
  if (!access.participation.permissions.includes("move_pipeline")) {
    return res.status(403).json({ error: "A representação não possui autonomia para movimentar a pipeline." });
  }

  const participation = access.participation;
  const pipeline = parsed.data.pipeline ?? (participation.pipeline as typeof SHARED_PIPELINES[number] | null) ?? "comercial";
  const [targetStage] = await db.select({
    key: pipelineStagesTable.key,
    label: pipelineStagesTable.label,
    slaMinutos: pipelineStagesTable.slaMinutos,
    responsaveisFuncoes: pipelineStagesTable.responsaveisFuncoes,
    atividadesPadrao: pipelineStagesTable.atividadesPadrao,
    atividadePadraoTitulo: pipelineStagesTable.atividadePadraoTitulo,
    atividadePadraoDescricao: pipelineStagesTable.atividadePadraoDescricao,
    atividadePadraoPrazoMinutos: pipelineStagesTable.atividadePadraoPrazoMinutos,
  }).from(pipelineStagesTable).where(and(
    eq(pipelineStagesTable.tenantId, participation.partnerTenantId),
    eq(pipelineStagesTable.pipeline, pipeline),
    eq(pipelineStagesTable.key, parsed.data.etapa),
  )).limit(1);

  if (!targetStage) {
    return res.status(422).json({ error: "A etapa escolhida não existe na pipeline desta empresa." });
  }

  const operationalUserId = await resolveOperationalUser({
    tenantId: participation.partnerTenantId,
    requestedUserId: participation.operationalUserId,
    responsibleFunctions: targetStage.responsaveisFuncoes,
  });
  if (!operationalUserId) {
    return res.status(422).json({
      error: "STAGE_RESPONSIBLE_REQUIRED",
      message: "Não há usuário ativo compatível com a função responsável pela etapa.",
    });
  }

  const now = new Date();
  const stageDueAt = targetStage.slaMinutos
    ? new Date(now.getTime() + targetStage.slaMinutos * 60 * 1000)
    : null;

  // Permissões podem variar por etapa (Fase 3): ao mover, reaplica a regra da
  // parceria para a etapa de destino.
  const [stagePartnership] = participation.partnershipId
    ? await db.select().from(tenantCommercialPartnershipsTable)
        .where(eq(tenantCommercialPartnershipsTable.id, participation.partnershipId)).limit(1)
    : [];
  const stagePermissions = stagePartnership
    ? resolveStagePermissions(stagePartnership.defaultPermissions, stagePartnership.stagePermissions, targetStage.key)
    : participation.permissions;

  // A empresa parceira movimenta somente a própria posição do negócio.
  // O estágio comercial da empresa originadora permanece intacto.
  const [updatedParticipation] = await db.update(dealTenantParticipationsTable).set({
    pipeline,
    stage: targetStage.key,
    operationalUserId,
    permissions: stagePermissions,
    stageEnteredAt: now,
    stageDueAt,
    updatedAt: now,
  }).where(eq(dealTenantParticipationsTable.id, participation.id)).returning();

  const [deal] = await db.select().from(dealsTable)
    .where(eq(dealsTable.id, participation.dealId)).limit(1);

  if (deal?.leadId) {
    const configuredTemplates = targetStage.atividadesPadrao ?? [];
    const fallback = targetStage.atividadePadraoTitulo?.trim()
      ? [{
          id: "legacy-default",
          titulo: targetStage.atividadePadraoTitulo.trim(),
          descricao: targetStage.atividadePadraoDescricao ?? null,
          prazoMinutos: targetStage.atividadePadraoPrazoMinutos ?? targetStage.slaMinutos ?? 24 * 60,
          tipo: "tarefa",
          categoria: "sugerida",
          responsavel: "deal_owner",
          prioridade: "normal",
          bloqueiaAvanco: false,
        }]
      : [];
    const templates = configuredTemplates.length > 0 ? configuredTemplates : fallback;

    if (templates.length > 0) {
      for (const template of templates) {
        const templateKey = template.id || template.titulo.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80);
        const [existingTask] = await db.select({ id: activitiesTable.id }).from(activitiesTable).where(and(
          eq(activitiesTable.tenantId, participation.partnerTenantId),
          eq(activitiesTable.dealId, participation.dealId),
          eq(activitiesTable.origemEtapaKey, targetStage.key),
          eq(activitiesTable.origemTemplateKey, templateKey),
        )).limit(1);
        if (existingTask) continue;

        const dueMinutes = template.prazoMinutos ?? targetStage.slaMinutos ?? 24 * 60;
        await db.insert(activitiesTable).values({
          tenantId: participation.partnerTenantId,
          leadId: deal.leadId,
          dealId: participation.dealId,
          tipo: template.tipo ?? "tarefa",
          titulo: `${template.titulo} — ${deal.titulo}`,
          descricao: template.descricao?.trim() || parsed.data.atividadeDescricao || `Atividade criada ao entrar em ${targetStage.label}.`,
          prioridade: template.prioridade ?? "normal",
          estadoExecucao: template.categoria === "automatica" ? "planejada_ia" : "planejada",
          categoriaExecucao: template.categoria ?? "sugerida",
          origem: "pipeline_stage",
          origemEtapaKey: targetStage.key,
          origemTemplateKey: templateKey,
          bloqueiaAvanco: Boolean(template.bloqueiaAvanco || template.categoria === "obrigatoria"),
          status: "planejado",
          responsavelId: operationalUserId,
          dataVencimento: new Date(now.getTime() + dueMinutes * 60 * 1000),
        });
      }
    } else if (parsed.data.atividadeTitulo) {
      await db.insert(activitiesTable).values({
        tenantId: participation.partnerTenantId,
        leadId: deal.leadId,
        dealId: participation.dealId,
        tipo: "tarefa",
        titulo: parsed.data.atividadeTitulo,
        descricao: parsed.data.atividadeDescricao ?? parsed.data.observacaoPassagem ?? null,
        origem: "pipeline_stage",
        origemEtapaKey: targetStage.key,
        origemTemplateKey: "shared-handoff",
        status: "planejado",
        responsavelId: operationalUserId,
        dataVencimento: stageDueAt ?? new Date(now.getTime() + 24 * 60 * 60 * 1000),
      });
    }
  }

  return res.json({
    deal,
    participation: updatedParticipation,
    destination: {
      pipeline,
      stage: targetStage.key,
      stageLabel: targetStage.label,
      operationalUserId,
      stageDueAt,
      slaMinutes: targetStage.slaMinutos ?? null,
    },
  });
});

const adjustCommissionSchema = z.object({
  commissionType: z.enum(["percent", "fixed"]),
  percent: z.coerce.number().min(0).max(100).default(15),
  fixedAmount: z.coerce.number().min(0).nullable().optional(),
  baseAmount: z.coerce.number().min(0).optional(),
  dueAt: z.coerce.date().nullable().optional(),
  reason: z.string().trim().min(2).max(2000),
});

router.patch("/intercompany-commissions/:commissionId", async (req, res) => {
  const commissionId = String(req.params.commissionId);
  const [commission] = await db.select().from(intercompanyCommissionsTable)
    .where(eq(intercompanyCommissionsTable.id, commissionId)).limit(1);
  if (!commission) return res.status(404).json({ error: "Comissão não encontrada." });
  if (!canManageOwnerTenant(req, commission.payerTenantId)) return res.status(403).json({ error: "FORBIDDEN" });

  const parsed = adjustCommissionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });

  const [deal] = await db.select({ id: dealsTable.id, tenantId: dealsTable.tenantId }).from(dealsTable)
    .where(eq(dealsTable.id, commission.dealId)).limit(1);
  const canonicalBaseAmount = deal
    ? await resolveCanonicalDealValue(deal.id, deal.tenantId)
    : money(commission.baseAmount);
  const baseAmount = parsed.data.baseAmount ?? canonicalBaseAmount;
  const amount = commissionAmount(baseAmount, parsed.data.commissionType, parsed.data.percent, parsed.data.fixedAmount ?? null);
  if (money(commission.paidAmount) > amount + 0.0001) {
    return res.status(409).json({ error: "A nova comissão não pode ser menor que o valor já pago." });
  }

  const [updated] = await db.update(intercompanyCommissionsTable).set({
    commissionType: parsed.data.commissionType,
    percent: String(parsed.data.percent),
    fixedAmount: parsed.data.fixedAmount == null ? null : String(parsed.data.fixedAmount),
    baseAmount: String(baseAmount.toFixed(2)),
    amount: String(amount.toFixed(2)),
    dueAt: parsed.data.dueAt ?? null,
    adjustedByUserId: req.user?.sub ?? null,
    adjustmentReason: parsed.data.reason,
    updatedAt: new Date(),
  }).where(eq(intercompanyCommissionsTable.id, commissionId)).returning();

  await db.update(dealTenantParticipationsTable).set({
    commissionType: parsed.data.commissionType,
    commissionPercent: String(parsed.data.percent),
    commissionFixedAmount: parsed.data.fixedAmount == null ? null : String(parsed.data.fixedAmount),
    updatedAt: new Date(),
  }).where(eq(dealTenantParticipationsTable.id, commission.participationId));

  // Keep both forecast titles synchronized with the negotiated amount.
  const paidAmount = money(commission.paidAmount);
  const titleStatus = paidAmount >= amount && amount > 0 ? "pago" : "pendente";
  if (commission.payerTitleId) {
    await db.update(erpTitulosTable).set({
      valorOriginal: String(amount.toFixed(2)),
      valorPago: String(paidAmount.toFixed(2)),
      vencimento: parsed.data.dueAt ?? commission.dueAt ?? new Date(),
      status: titleStatus,
      updatedAt: new Date(),
    }).where(and(eq(erpTitulosTable.id, commission.payerTitleId), eq(erpTitulosTable.tenantId, commission.payerTenantId)));
  }
  if (commission.beneficiaryTitleId) {
    await db.update(erpTitulosTable).set({
      valorOriginal: String(amount.toFixed(2)),
      valorPago: String(paidAmount.toFixed(2)),
      vencimento: parsed.data.dueAt ?? commission.dueAt ?? new Date(),
      status: titleStatus,
      updatedAt: new Date(),
    }).where(and(eq(erpTitulosTable.id, commission.beneficiaryTitleId), eq(erpTitulosTable.tenantId, commission.beneficiaryTenantId)));
  }

  return res.json(updated);
});

const paymentSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  amount: z.coerce.number().positive(),
  payerAccount: z.string().trim().min(1).max(200),
  beneficiaryAccount: z.string().trim().min(1).max(200),
  paymentMethod: z.string().trim().max(100).nullable().optional(),
  proofUrl: z.string().url().nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  paidAt: z.coerce.date().optional(),
});

router.post("/intercompany-commissions/:commissionId/payments", async (req, res) => {
  const commissionId = String(req.params.commissionId);
  const [commission] = await db.select().from(intercompanyCommissionsTable)
    .where(eq(intercompanyCommissionsTable.id, commissionId)).limit(1);
  if (!commission) return res.status(404).json({ error: "Comissão não encontrada." });
  if (!canManageOwnerTenant(req, commission.payerTenantId)) return res.status(403).json({ error: "FORBIDDEN" });

  const parsed = paymentSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });

  const [payerTenant] = await db.select({ name: tenantsTable.name }).from(tenantsTable)
    .where(eq(tenantsTable.id, commission.payerTenantId)).limit(1);
  const [beneficiaryTenant] = await db.select({ name: tenantsTable.name }).from(tenantsTable)
    .where(eq(tenantsTable.id, commission.beneficiaryTenantId)).limit(1);

  const paidAt = parsed.data.paidAt ?? new Date();
  const result = await db.transaction(async (tx) => {
    // Serializa pagamentos da mesma comissão; saldo e IDs devem ser relidos
    // dentro da transação após adquirir o lock da linha.
    await tx.execute(sql`SELECT id FROM intercompany_commissions WHERE id = ${commissionId} FOR UPDATE`);
    const [lockedCommission] = await tx.select().from(intercompanyCommissionsTable)
      .where(eq(intercompanyCommissionsTable.id, commissionId)).limit(1);
    if (!lockedCommission) return { error: "Comissão não encontrada.", status: 404 as const };

    if (parsed.data.idempotencyKey) {
      const [previous] = await tx.select().from(intercompanyCommissionPaymentsTable).where(and(
        eq(intercompanyCommissionPaymentsTable.commissionId, commissionId),
        eq(intercompanyCommissionPaymentsTable.idempotencyKey, parsed.data.idempotencyKey),
      )).limit(1);
      if (previous) {
        // Uma chave reutilizada com parâmetros diferentes não pode confirmar outro pagamento.
        if (
          Math.round(money(previous.amount) * 100) !== Math.round(parsed.data.amount * 100) ||
          previous.payerAccount !== parsed.data.payerAccount ||
          previous.beneficiaryAccount !== parsed.data.beneficiaryAccount ||
          (previous.paymentMethod ?? null) !== (parsed.data.paymentMethod ?? null) ||
          (previous.proofUrl ?? null) !== (parsed.data.proofUrl ?? null) ||
          (previous.notes ?? null) !== (parsed.data.notes ?? null) ||
          (parsed.data.paidAt !== undefined && previous.paidAt.getTime() !== parsed.data.paidAt.getTime())
        ) return { error: "IDEMPOTENCY_KEY_CONFLICT", status: 409 as const };
        return { replay: true as const, payment: previous, commission: lockedCommission };
      }
    }

    const total = money(lockedCommission.amount);
    const alreadyPaid = money(lockedCommission.paidAmount);
    const remaining = Math.max(0, total - alreadyPaid);
    if (parsed.data.amount > remaining + 0.0001) {
      return { error: `Pagamento excede o saldo da comissão. Saldo atual: R$ ${remaining.toFixed(2)}.`, status: 422 as const };
    }

    let payerTitleId = lockedCommission.payerTitleId;
    let beneficiaryTitleId = lockedCommission.beneficiaryTitleId;
    const dueAt = lockedCommission.dueAt ?? paidAt;

    if (!payerTitleId) {
      const [title] = await tx.insert(erpTitulosTable).values({
        tenantId: commission.payerTenantId,
        tipo: "pagar",
        categoria: "despesa",
        descricao: `Comissão intercompany • negócio ${commission.dealId}`,
        pessoa: beneficiaryTenant?.name ?? commission.beneficiaryTenantId,
        valorOriginal: String(total.toFixed(2)),
        valorPago: "0",
        vencimento: dueAt,
        status: "pendente",
        origemTipo: "intercompany_commission",
        origemId: commission.id,
        observacoes: "Comissão de representação comercial entre tenants.",
      }).returning();
      payerTitleId = title?.id ?? null;
    }

    if (!beneficiaryTitleId) {
      const [title] = await tx.insert(erpTitulosTable).values({
        tenantId: commission.beneficiaryTenantId,
        tipo: "receber",
        categoria: "receita",
        descricao: `Comissão intercompany • negócio ${commission.dealId}`,
        pessoa: payerTenant?.name ?? commission.payerTenantId,
        valorOriginal: String(total.toFixed(2)),
        valorPago: "0",
        vencimento: dueAt,
        status: "pendente",
        origemTipo: "intercompany_commission",
        origemId: commission.id,
        observacoes: "Comissão recebível de representação comercial entre tenants.",
      }).returning();
      beneficiaryTitleId = title?.id ?? null;
    }

    if (!payerTitleId || !beneficiaryTitleId) throw new Error("Failed to create ERP titles for intercompany commission");

    // Nunca lançar pagamentos em títulos de tenant diferente, mesmo se um ID
    // incorreto tiver sido gravado anteriormente na comissão.
    const [payerTitle] = await tx.select({ id: erpTitulosTable.id }).from(erpTitulosTable)
      .where(and(eq(erpTitulosTable.id, payerTitleId), eq(erpTitulosTable.tenantId, commission.payerTenantId), eq(erpTitulosTable.tipo, "pagar")))
      .limit(1);
    const [beneficiaryTitle] = await tx.select({ id: erpTitulosTable.id }).from(erpTitulosTable)
      .where(and(eq(erpTitulosTable.id, beneficiaryTitleId), eq(erpTitulosTable.tenantId, commission.beneficiaryTenantId), eq(erpTitulosTable.tipo, "receber")))
      .limit(1);
    if (!payerTitle || !beneficiaryTitle) {
      throw new Error("INTERCOMPANY_ERP_TITLE_TENANT_MISMATCH");
    }

    const [payerPayment] = await tx.insert(erpPagamentosTable).values({
      tenantId: commission.payerTenantId,
      tituloId: payerTitleId,
      valor: String(parsed.data.amount.toFixed(2)),
      forma: parsed.data.paymentMethod ?? null,
      contaBancaria: parsed.data.payerAccount,
      pagoEm: paidAt,
    }).returning();

    const [beneficiaryPayment] = await tx.insert(erpPagamentosTable).values({
      tenantId: commission.beneficiaryTenantId,
      tituloId: beneficiaryTitleId,
      valor: String(parsed.data.amount.toFixed(2)),
      forma: parsed.data.paymentMethod ?? null,
      contaBancaria: parsed.data.beneficiaryAccount,
      pagoEm: paidAt,
    }).returning();

    const newPaid = alreadyPaid + parsed.data.amount;
    const fullyPaid = newPaid >= total - 0.0001;
    const newStatus = fullyPaid ? "paga" : "parcialmente_paga";

    await tx.update(erpTitulosTable).set({
      valorPago: String(newPaid.toFixed(2)),
      status: fullyPaid ? "pago" : "pendente",
      pagoEm: fullyPaid ? paidAt : null,
      contaBancaria: parsed.data.payerAccount,
      updatedAt: new Date(),
    }).where(and(eq(erpTitulosTable.id, payerTitleId), eq(erpTitulosTable.tenantId, commission.payerTenantId)));

    await tx.update(erpTitulosTable).set({
      valorPago: String(newPaid.toFixed(2)),
      status: fullyPaid ? "pago" : "pendente",
      pagoEm: fullyPaid ? paidAt : null,
      contaBancaria: parsed.data.beneficiaryAccount,
      updatedAt: new Date(),
    }).where(and(eq(erpTitulosTable.id, beneficiaryTitleId), eq(erpTitulosTable.tenantId, commission.beneficiaryTenantId)));

    const [payment] = await tx.insert(intercompanyCommissionPaymentsTable).values({
      commissionId: commission.id,
      idempotencyKey: parsed.data.idempotencyKey ?? null,
      payerTenantId: commission.payerTenantId,
      beneficiaryTenantId: commission.beneficiaryTenantId,
      amount: String(parsed.data.amount.toFixed(2)),
      payerAccount: parsed.data.payerAccount,
      beneficiaryAccount: parsed.data.beneficiaryAccount,
      paymentMethod: parsed.data.paymentMethod ?? null,
      proofUrl: parsed.data.proofUrl ?? null,
      notes: parsed.data.notes ?? null,
      payerPaymentId: payerPayment?.id ?? null,
      beneficiaryPaymentId: beneficiaryPayment?.id ?? null,
      paidByUserId: req.user?.sub ?? null,
      paidAt,
    }).returning();

    const [updatedCommission] = await tx.update(intercompanyCommissionsTable).set({
      paidAmount: String(newPaid.toFixed(2)),
      status: newStatus,
      payerTitleId,
      beneficiaryTitleId,
      updatedAt: new Date(),
    }).where(eq(intercompanyCommissionsTable.id, commission.id)).returning();

    return { commission: updatedCommission, payment, payerTitleId, beneficiaryTitleId };
  });

  if ("error" in result) return res.status(result.status).json({ error: result.error });
  return res.status("replay" in result ? 200 : 201).json(result);
});

router.get("/tenants/:tenantId/intercompany-commissions", requireSameTenanOrSuperAdmin(), async (req, res) => {
  // tenant-audit: reviewed protected by requireSameTenanOrSuperAdmin before tenant data access
  const tenantId = String(req.params.tenantId);
  if (!isSuperAdmin(req) && currentTenantId(req) !== tenantId) return res.status(403).json({ error: "FORBIDDEN" });

  const rows = await db.select().from(intercompanyCommissionsTable).where(or(
    eq(intercompanyCommissionsTable.payerTenantId, tenantId),
    eq(intercompanyCommissionsTable.beneficiaryTenantId, tenantId),
  ));
  return res.json(rows);
});

router.get("/tenants/:tenantId/deal-participations", requireSameTenanOrSuperAdmin(), async (req, res) => {
  // tenant-audit: reviewed protected by requireSameTenanOrSuperAdmin before tenant data access
  const tenantId = String(req.params.tenantId);
  if (!isSuperAdmin(req) && currentTenantId(req) !== tenantId) return res.status(403).json({ error: "FORBIDDEN" });

  const rows = await db.select({
    participation: dealTenantParticipationsTable,
    commission: intercompanyCommissionsTable,
  }).from(dealTenantParticipationsTable)
    .leftJoin(intercompanyCommissionsTable, eq(intercompanyCommissionsTable.participationId, dealTenantParticipationsTable.id))
    .where(and(
      eq(dealTenantParticipationsTable.status, "active"),
      or(
        eq(dealTenantParticipationsTable.ownerTenantId, tenantId),
        eq(dealTenantParticipationsTable.partnerTenantId, tenantId),
      ),
    ));

  const enriched = [];
  for (const row of rows) {
    const [partner] = await db.select({ name: tenantsTable.name, tenantCode: tenantsTable.tenantCode })
      .from(tenantsTable).where(eq(tenantsTable.id, row.participation.partnerTenantId)).limit(1);
    const [operator] = row.participation.operationalUserId
      ? await db.select({ name: usersTable.name, email: usersTable.email })
          .from(usersTable).where(eq(usersTable.id, row.participation.operationalUserId)).limit(1)
      : [null];
    enriched.push({
      ...row.participation,
      partnerName: partner?.name ?? null,
      partnerTenantCode: partner?.tenantCode ?? null,
      operationalUserName: operator?.name ?? operator?.email ?? null,
      commission: row.commission ?? null,
    });
  }
  return res.json(enriched);
});

const partnershipStagesQuerySchema = z.object({
  pipeline: z.enum(SHARED_PIPELINES).default("comercial"),
  sourceStage: z.string().trim().min(1).max(120).optional(),
});

// Etapas do DESTINO de um vínculo, para o seletor do encaminhamento deixar de
// depender de texto livre ("digite proposta"). Devolve também a etapa sugerida
// pelo mapeamento automático (nome/chave equivalente) a partir da etapa atual.
router.get("/commercial-partnerships/:partnershipId/stages", async (req, res) => {
  const partnershipId = String(req.params.partnershipId);
  const [partnership] = await db.select().from(tenantCommercialPartnershipsTable)
    .where(eq(tenantCommercialPartnershipsTable.id, partnershipId)).limit(1);
  if (!partnership) return res.status(404).json({ error: "Vínculo entre empresas não encontrado." });

  const tenantId = currentTenantId(req);
  const isOwner = tenantId === partnership.ownerTenantId;
  const isPartner = tenantId === partnership.partnerTenantId;
  if (!isSuperAdmin(req) && !isOwner && !isPartner) return res.status(403).json({ error: "FORBIDDEN" });

  const parsed = partnershipStagesQuerySchema.safeParse(req.query ?? {});
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });

  // Quem envia precisa das etapas de quem recebe.
  const destinationTenantId = isOwner ? partnership.partnerTenantId : partnership.ownerTenantId;
  const stages = await db.select({
    key: pipelineStagesTable.key,
    label: pipelineStagesTable.label,
    ordem: pipelineStagesTable.ordem,
    slaMinutos: pipelineStagesTable.slaMinutos,
  }).from(pipelineStagesTable).where(and(
    eq(pipelineStagesTable.tenantId, destinationTenantId),
    eq(pipelineStagesTable.pipeline, parsed.data.pipeline),
  ));
  const ordered = [...stages].sort((a, b) => a.ordem - b.ordem);

  const suggested = parsed.data.sourceStage
    ? await resolveStageForTenant({
        tenantId: destinationTenantId,
        pipeline: parsed.data.pipeline,
        sourceStage: parsed.data.sourceStage,
      })
    : null;

  return res.json({
    pipeline: parsed.data.pipeline,
    destinationTenantId,
    stages: ordered,
    suggestedStageKey: suggested?.key ?? null,
    suggestedStageLabel: suggested?.label ?? null,
  });
});

router.get("/commercial-partnerships/:partnershipId/users", async (req, res) => {
  const partnershipId = String(req.params.partnershipId);
  const [partnership] = await db.select().from(tenantCommercialPartnershipsTable)
    .where(eq(tenantCommercialPartnershipsTable.id, partnershipId)).limit(1);
  if (!partnership) return res.status(404).json({ error: "Representação não encontrada." });

  const tenantId = currentTenantId(req);
  if (!isSuperAdmin(req) && tenantId !== partnership.ownerTenantId && tenantId !== partnership.partnerTenantId) {
    return res.status(403).json({ error: "FORBIDDEN" });
  }

  // A lista contém dados pessoais de usuários de outro tenant. Participar da
  // parceria não autoriza enumerar toda a equipe da empresa representante.
  if (!isSuperAdmin(req) && !canManageOwnerTenant(req, partnership.ownerTenantId)) {
    const isPartnerAdmin = tenantId === partnership.partnerTenantId &&
      (req.user?.platformRole === "tenant_admin" || req.user?.userFunction === "administrador");
    if (!isPartnerAdmin) return res.status(403).json({ error: "FORBIDDEN" });
  }

  const rows = await db.select({
    id: usersTable.id,
    name: usersTable.name,
    email: usersTable.email,
    active: usersTable.active,
    userFunction: usersTable.userFunction,
  }).from(usersTable).where(and(
    eq(usersTable.tenantId, partnership.partnerTenantId),
    eq(usersTable.active, true),
  ));

  const authorizedIds = partnership.authorizedUserIds ?? [];
  return res.json(authorizedIds.length > 0 ? rows.filter((user) => authorizedIds.includes(user.id)) : rows);
});

router.get("/intercompany-commissions/:commissionId/payments", async (req, res) => {
  const commissionId = String(req.params.commissionId);
  const [commission] = await db.select().from(intercompanyCommissionsTable)
    .where(eq(intercompanyCommissionsTable.id, commissionId)).limit(1);
  if (!commission) return res.status(404).json({ error: "Comissão não encontrada." });

  const tenantId = currentTenantId(req);
  if (!isSuperAdmin(req) && tenantId !== commission.payerTenantId && tenantId !== commission.beneficiaryTenantId) {
    return res.status(403).json({ error: "FORBIDDEN" });
  }

  const payments = await db.select().from(intercompanyCommissionPaymentsTable)
    .where(eq(intercompanyCommissionPaymentsTable.commissionId, commissionId));
  return res.json(payments);
});

export default router;
