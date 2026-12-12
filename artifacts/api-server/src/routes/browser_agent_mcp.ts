import { Router, type IRouter, type Response } from "express";
import { z } from "zod";
import {
  db,
  agentActionsLogTable,
  browserAgentConnectionsTable,
  tenantsTable,
  usersTable,
  leadsTable,
  notificationsTable,
  activitiesTable,
  dealsTable,
  pipelineStagesTable,
} from "@workspace/db";
import { and, asc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { decrypt, encrypt } from "../lib/crypto.js";
import { runBrowserAgent, type BrowserAgentInput } from "../services/browser-agent.js";
import { mergeBrowserProfiles, type BrowserProfileState } from "../services/browser-profile.js";
import { signToken } from "../lib/jwt.js";
import { resolverTenantPorChave, type TenantLinha } from "../lib/tenant-key.js";

import { createLiveBrowserSession, getLiveBrowserHandoff, startLiveBrowserMission } from "../services/browser-live-session.js";
import { executeDevAutonomousWork } from "./dev_agent_autonomy.js";
import { scrapeGoogleMaps } from "../services/prospector-maps.js";

const router: IRouter = Router();

const vendiAutonomyEnabled = () => String(process.env["VENDI_AUTONOMY_ENABLED"] ?? "").toLowerCase() === "true";

function vendiControlUrl(sessionId: string, handoffToken: string) {
  const configured = (process.env["VENDI_CONTROL_BASE_URL"] ?? "https://app.appvendorai.com").trim().replace(/\/$/, "");
  const base = configured || "https://app.appvendorai.com";
  return `${base}/vendi/handoff?browserSession=${encodeURIComponent(sessionId)}&handoff=${encodeURIComponent(handoffToken)}`;
}

function authorized(req: any): boolean {
  const expected = process.env["BROWSER_MCP_ACCESS_TOKEN"]?.trim();
  if (!expected) return false;
  return req.headers.authorization === `Bearer ${expected}`;
}

router.post("/internal/browser-mcp/homolog-bootstrap", async (req, res) => {
  if (String(process.env["HOMOLOGATION_AUTH_BOOTSTRAP_ENABLED"] ?? "").toLowerCase() !== "true") {
    res.status(404).json({ error: "not_found" });
    return;
  }

  const parsed = z.object({ tenantKey: tenantKeySchema }).safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.flatten() });
    return;
  }

  const upstreamToken = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!upstreamToken) {
    res.status(401).json({ error: "missing_upstream_token" });
    return;
  }

  const verifyUrl = process.env["HOMOLOGATION_UPSTREAM_AUTH_ME_URL"]?.trim()
    || "https://app.appvendorai.com/api/auth/me";

  let upstreamUser: any;
  try {
    const verifyResponse = await fetch(verifyUrl, {
      headers: { authorization: `Bearer ${upstreamToken}` },
    });
    if (!verifyResponse.ok) {
      res.status(401).json({ error: "upstream_token_rejected", status: verifyResponse.status });
      return;
    }
    upstreamUser = await verifyResponse.json();
  } catch {
    res.status(502).json({ error: "upstream_auth_unreachable" });
    return;
  }

  if (upstreamUser?.platformRole !== "super_admin") {
    res.status(403).json({ error: "super_admin_required" });
    return;
  }

  const tenantId = await tenantIdDaChave(res, parsed.data.tenantKey);
  if (!tenantId) return;

  const principalSelect = {
    id: usersTable.id,
    email: usersTable.email,
    name: usersTable.name,
    platformRole: usersTable.platformRole,
    role: usersTable.role,
    userFunction: usersTable.userFunction,
    active: usersTable.active,
  };

  const [platformPrincipal] = await db.select(principalSelect)
    .from(usersTable)
    .where(and(eq(usersTable.platformRole, "super_admin"), eq(usersTable.active, true)))
    .limit(1);
  // Require an explicitly provisioned principal for automated homologation.
  // Never impersonate an arbitrary active tenant user.
  const configuredPrincipalId = process.env["VENDI_HOMOLOG_SERVICE_PRINCIPAL_ID"]?.trim();
  if (!configuredPrincipalId) {
    res.status(409).json({ error: "vendi_homolog_service_principal_not_configured" });
    return;
  }
  const [servicePrincipal] = await db.select(principalSelect)
    .from(usersTable)
    .where(and(
      eq(usersTable.id, configuredPrincipalId),
      eq(usersTable.tenantId, tenantId),
      eq(usersTable.active, true),
    ))
    .limit(1);

  if (!servicePrincipal) {
    res.status(409).json({ error: "vendi_auth_principal_not_found" });
    return;
  }

  const token = signToken({
    sub: servicePrincipal.id,
    email: servicePrincipal.email,
    platformRole: servicePrincipal.platformRole,
    tenantId,
    role: servicePrincipal.role,
    userFunction: servicePrincipal.userFunction ?? undefined,
    actorType: "ai",
  });

  res.json({
    token,
    tenantId,
    userCache: {
      id: servicePrincipal.id,
      email: servicePrincipal.email,
      name: servicePrincipal.name,
      platformRole: servicePrincipal.platformRole,
      tenantId,
      role: servicePrincipal.role,
      userFunction: servicePrincipal.userFunction ?? null,
      actorType: "ai",
    },
  });
});

router.use("/internal/browser-mcp", (req, res, next) => {
  if (!authorized(req)) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
});

const tenantKeySchema = z.string().min(1).max(255);

const browserMcpConnectionSelection = {
  id: browserAgentConnectionsTable.id,
  tenantId: browserAgentConnectionsTable.tenantId,
  name: browserAgentConnectionsTable.name,
  startUrl: browserAgentConnectionsTable.startUrl,
  allowedHosts: browserAgentConnectionsTable.allowedHosts,
  usernameEncrypted: browserAgentConnectionsTable.usernameEncrypted,
  passwordEncrypted: browserAgentConnectionsTable.passwordEncrypted,
  cookiesEncrypted: browserAgentConnectionsTable.cookiesEncrypted,
  profileEncrypted: browserAgentConnectionsTable.profileEncrypted,
  lastUsedAt: browserAgentConnectionsTable.lastUsedAt,
  createdAt: browserAgentConnectionsTable.createdAt,
  updatedAt: browserAgentConnectionsTable.updatedAt,
};

type BrowserMcpConnection = Pick<
  typeof browserAgentConnectionsTable.$inferSelect,
  | "id"
  | "tenantId"
  | "name"
  | "startUrl"
  | "allowedHosts"
  | "usernameEncrypted"
  | "passwordEncrypted"
  | "cookiesEncrypted"
  | "profileEncrypted"
  | "lastUsedAt"
  | "createdAt"
  | "updatedAt"
>;


const tenantKeySelection = {
  id: tenantsTable.id,
  slug: tenantsTable.slug,
  subdomainSlug: tenantsTable.subdomainSlug,
  tenantCode: tenantsTable.tenantCode,
};

/**
 * Resolve a chave informada pelo MCP para o UUID interno do tenant.
 *
 * A busca exata ignora maiúsculas/minúsculas; a segunda etapa compara a forma
 * canônica (sem separadores) e só aceita um candidato único. Chave inexistente
 * ou ambígua falha de forma explícita, sem escolher tenant no escuro.
 */
async function resolverTenant(chave: string) {
  const resultado = await resolverTenantPorChave(
    chave,
    async (normalizada): Promise<TenantLinha | null> => {
      const minuscula = normalizada.toLowerCase();
      const [linha] = await db
        .select(tenantKeySelection)
        .from(tenantsTable)
        .where(
          or(
            sql`lower(${tenantsTable.id}) = ${minuscula}`,
            sql`lower(${tenantsTable.slug}) = ${minuscula}`,
            sql`lower(${tenantsTable.subdomainSlug}) = ${minuscula}`,
            sql`lower(${tenantsTable.tenantCode}) = ${minuscula}`,
          ),
        )
        .limit(1);
      return linha ?? null;
    },
    async (): Promise<TenantLinha[]> => db.select(tenantKeySelection).from(tenantsTable),
  );
  if (resultado.ok || resultado.motivo === "vazio") return resultado;

  // ARQ-015: o Browser Agent também recebe o nome comercial. Só aceita
  // quando existe exatamente um tenant com aquele nome (sem diferenciar
  // maiúsculas/espaços); homônimo falha como ambíguo.
  const normalizada = chave.trim();
  if (!normalizada) return resultado;
  const porNome = await db
    .select({ id: tenantsTable.id })
    .from(tenantsTable)
    .where(sql`lower(trim(${tenantsTable.name})) = lower(trim(${normalizada}))`)
    .limit(2);
  if (porNome.length === 1) return { ok: true as const, tenantId: porNome[0]!.id };
  if (porNome.length > 1) return { ok: false as const, motivo: "ambiguo" as const };
  return resultado;
}

function responderChaveDeTenantInvalida(res: Response, motivo: string) {
  if (motivo === "ambiguo") return res.status(409).json({ error: "tenant_ambiguous" });
  return res.status(404).json({ error: "tenant_not_found" });
}

async function tenantIdDaChave(res: Response, chave: string): Promise<string | null> {
  const resultado = await resolverTenant(chave);
  if (!resultado.ok) {
    responderChaveDeTenantInvalida(res, resultado.motivo);
    return null;
  }
  return resultado.tenantId;
}

function safeConnection(connection: BrowserMcpConnection) {
  return {
    id: connection.id,
    name: connection.name,
    startUrl: connection.startUrl,
    allowedHosts: connection.allowedHosts ?? [],
    loginConfigured: Boolean(connection.usernameEncrypted),
    passcodeConfigured: Boolean(connection.passwordEncrypted),
    hasPersistentSession: Boolean(connection.cookiesEncrypted),
    hasPersistentProfile: Boolean(connection.profileEncrypted),
    lastUsedAt: connection.lastUsedAt,
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt,
  };
}

/** Read-only CRM integration for the existing Vendi MCP.
 * Uses the established BROWSER_MCP_ACCESS_TOKEN middleware and resolves
 * tenant on the server. No browser, JWT impersonation or cross-tenant query.
 */
router.post("/internal/browser-mcp/crm-summary", async (req, res) => {
  const parsed = z.object({ tenantKey: tenantKeySchema }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: "invalid_tenant_key" });
    return;
  }
  try {
    const tenantId = await tenantIdDaChave(res, parsed.data.tenantKey);
    if (!tenantId) return;

    const [summary] = await db
      .select({ totalLeads: sql<number>`cast(count(*) as integer)` })
      .from(leadsTable)
      .where(and(eq(leadsTable.tenantId, tenantId), isNull(leadsTable.excluidoEm)));

    res.json({
      ok: true,
      tenantId,
      crm: { activeLeads: Number(summary?.totalLeads ?? 0) },
      readOnly: true,
      source: "vendorai-api",
    });
  } catch {
    res.status(503).json({ error: "crm_summary_unavailable" });
  }
});

router.post("/internal/browser-mcp/crm-briefing", async (req, res) => {
  const parsed = z.object({
    tenantKey: tenantKeySchema,
    limit: z.number().int().min(1).max(25).optional().default(10),
  }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: "invalid_tenant_key" });
    return;
  }
  try {
    const tenantId = await resolveTenantId(parsed.data.tenantKey);
    if (!tenantId) {
      res.status(404).json({ error: "tenant_not_found" });
      return;
    }
    const limit = parsed.data.limit;
    const now = new Date();
    const pending = and(eq(activitiesTable.tenantId, tenantId), eq(activitiesTable.status, "pendente"));

    const [activeLeads] = await db
      .select({ total: sql<number>`cast(count(*) as integer)` })
      .from(leadsTable)
      .where(and(eq(leadsTable.tenantId, tenantId), isNull(leadsTable.excluidoEm)));
    const [overdueTotal] = await db
      .select({ total: sql<number>`cast(count(*) as integer)` })
      .from(activitiesTable)
      .where(and(pending, lt(activitiesTable.dataVencimento, now)));
    const [upcomingTotal] = await db
      .select({ total: sql<number>`cast(count(*) as integer)` })
      .from(activitiesTable)
      .where(and(pending, gte(activitiesTable.dataVencimento, now)));

    const selection = {
      id: activitiesTable.id,
      titulo: activitiesTable.titulo,
      vencimento: activitiesTable.dataVencimento,
      prioridade: activitiesTable.prioridade,
      leadId: activitiesTable.leadId,
      leadNome: leadsTable.nome,
      empresa: leadsTable.empresa,
      telefone: leadsTable.telefone,
    };
    const overdue = await db.select(selection)
      .from(activitiesTable)
      .leftJoin(leadsTable, eq(leadsTable.id, activitiesTable.leadId))
      .where(and(pending, lt(activitiesTable.dataVencimento, now)))
      .orderBy(asc(activitiesTable.dataVencimento))
      .limit(limit);
    const upcoming = await db.select(selection)
      .from(activitiesTable)
      .leftJoin(leadsTable, eq(leadsTable.id, activitiesTable.leadId))
      .where(and(pending, gte(activitiesTable.dataVencimento, now)))
      .orderBy(asc(activitiesTable.dataVencimento))
      .limit(limit);

    res.json({
      ok: true,
      tenantId,
      generatedAt: now.toISOString(),
      crm: {
        activeLeads: Number(activeLeads?.total ?? 0),
        overdueActivities: Number(overdueTotal?.total ?? 0),
        upcomingActivities: Number(upcomingTotal?.total ?? 0),
      },
      overdue,
      upcoming,
      nextBestActions: overdue.slice(0, 5).map((activity) => ({
        activityId: activity.id,
        leadId: activity.leadId,
        lead: activity.leadNome,
        action: activity.titulo,
        dueAt: activity.vencimento,
      })),
      readOnly: true,
      source: "vendorai-api",
    });
  } catch {
    res.status(503).json({ error: "crm_briefing_unavailable" });
  }
});

router.get("/internal/browser-mcp/tenants", async (_req, res) => {
  try {
    // RLS de leads/activities exige contexto de tenant; aqui so listamos os
    // tenants (politica propria) e o briefing por tenant traz os numeros.
    const tenants = await db.select({
      id: tenantsTable.id,
      slug: tenantsTable.slug,
      tenantCode: tenantsTable.tenantCode,
      name: tenantsTable.nomeEmpresa,
    }).from(tenantsTable).limit(200);

    res.json({ ok: true, tenants, readOnly: true, source: "vendorai-api" });
  } catch {
    res.status(503).json({ error: "tenants_unavailable" });
  }
});

router.post("/internal/browser-mcp/crm/activity", async (req, res) => {
  const parsed = z.object({
    tenantKey: tenantKeySchema,
    leadId: z.string().min(1).max(64),
    titulo: z.string().min(3).max(200),
    descricao: z.string().max(2000).optional(),
    dueAt: z.string().datetime().optional(),
    tipo: z.enum(["tarefa", "ligacao", "whatsapp", "reuniao", "visita"]).default("tarefa"),
  }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: "invalid_activity", details: parsed.error.flatten() });
    return;
  }
  try {
    const tenantId = await resolveTenantId(parsed.data.tenantKey);
    if (!tenantId) return res.status(404).json({ error: "tenant_not_found" });
    const [lead] = await db.select({ id: leadsTable.id }).from(leadsTable)
      .where(and(eq(leadsTable.id, parsed.data.leadId), eq(leadsTable.tenantId, tenantId), isNull(leadsTable.excluidoEm)));
    if (!lead) return res.status(404).json({ error: "lead_not_found" });
    const dueAt = parsed.data.dueAt ? new Date(parsed.data.dueAt) : new Date(Date.now() + 60 * 60 * 1000);
    const [activity] = await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.current_tenant_id', ${tenantId}, true)`);
      return tx.insert(activitiesTable).values({
        tenantId,
        leadId: parsed.data.leadId,
        tipo: parsed.data.tipo,
        titulo: parsed.data.titulo,
        descricao: parsed.data.descricao ?? null,
        status: "pendente",
        prioridade: "normal",
        dataVencimento: dueAt,
      }).returning();
    });
    console.info(JSON.stringify({ type: "vendi_crm_activity", tenantId, leadId: parsed.data.leadId, activityId: activity?.id, timestamp: new Date().toISOString() }));
    res.status(201).json({ ok: true, activity: { id: activity?.id, titulo: activity?.titulo, dataVencimento: activity?.dataVencimento, status: activity?.status } });
  } catch {
    res.status(503).json({ error: "activity_unavailable" });
  }
});

router.post("/internal/browser-mcp/crm/stage", async (req, res) => {
  const parsed = z.object({
    tenantKey: tenantKeySchema,
    dealId: z.string().min(1).max(64),
    stageKey: z.string().min(1).max(64),
    confirm: z.literal(true),
  }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: "invalid_stage_change", details: parsed.error.flatten() });
    return;
  }
  try {
    const tenantId = await resolveTenantId(parsed.data.tenantKey);
    if (!tenantId) return res.status(404).json({ error: "tenant_not_found" });
    const [stage] = await db.select({ key: pipelineStagesTable.key }).from(pipelineStagesTable)
      .where(and(eq(pipelineStagesTable.tenantId, tenantId), eq(pipelineStagesTable.key, parsed.data.stageKey), eq(pipelineStagesTable.pipeline, "comercial")));
    if (!stage) return res.status(422).json({ error: "stage_not_found" });
    const [deal] = await db.select({ id: dealsTable.id, etapa: dealsTable.etapa }).from(dealsTable)
      .where(and(eq(dealsTable.id, parsed.data.dealId), eq(dealsTable.tenantId, tenantId)));
    if (!deal) return res.status(404).json({ error: "deal_not_found" });
    await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.current_tenant_id', ${tenantId}, true)`);
      await tx.update(dealsTable).set({ etapa: parsed.data.stageKey, updatedAt: new Date() }).where(eq(dealsTable.id, parsed.data.dealId));
    });
    console.info(JSON.stringify({ type: "vendi_crm_stage", tenantId, dealId: parsed.data.dealId, from: deal.etapa, to: parsed.data.stageKey, timestamp: new Date().toISOString() }));
    res.json({ ok: true, dealId: parsed.data.dealId, from: deal.etapa, to: parsed.data.stageKey });
  } catch {
    res.status(503).json({ error: "stage_change_unavailable" });
  }
});

type CodeTaskJob = {
  id: string;
  status: "running" | "done" | "failed";
  task: string;
  route: string;
  startedAt: string;
  finishedAt?: string;
  result?: unknown;
  error?: string;
};
const codeTaskJobs = new Map<string, CodeTaskJob>();

router.post("/internal/browser-mcp/code-task", async (req, res) => {
  const parsed = z.object({
    task: z.string().min(10).max(12000),
    route: z.string().min(1).max(300).optional(),
    confirm: z.literal(true),
  }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: "invalid_code_task", details: parsed.error.flatten() });
    return;
  }
  const id = crypto.randomUUID();
  const job: CodeTaskJob = {
    id,
    status: "running",
    task: parsed.data.task,
    route: parsed.data.route ?? "artifacts/frontend/src",
    startedAt: new Date().toISOString(),
  };
  codeTaskJobs.set(id, job);
  console.info(JSON.stringify({ type: "vendi_code_task", id, route: job.route, timestamp: job.startedAt }));
  void executeDevAutonomousWork({
    requestId: id,
    request: parsed.data.task,
    route: job.route,
    diagnosis: "Aprovacao explicita do proprietario (super_admin) para executar esta tarefa de codigo e abrir PR. Nao fazer merge.",
    source: "super_admin",
    approved: true,
  })
    .then((result) => {
      job.status = "done";
      job.finishedAt = new Date().toISOString();
      job.result = result;
      console.info(JSON.stringify({ type: "vendi_code_task_done", id, timestamp: job.finishedAt }));
    })
    .catch((error) => {
      job.status = "failed";
      job.finishedAt = new Date().toISOString();
      job.error = error instanceof Error ? error.message : "code task failed";
      console.error(JSON.stringify({ type: "vendi_code_task_failed", id, error: job.error, timestamp: job.finishedAt }));
    });
  res.status(202).json({ ok: true, jobId: id, status: "running", message: "Tarefa iniciada. Consulte vendi_code_status com o jobId." });
});

router.get("/internal/browser-mcp/code-task/:id", (req, res) => {
  const job = codeTaskJobs.get(String(req.params.id));
  if (!job) {
    res.status(404).json({ error: "job_not_found" });
    return;
  }
  res.json({ ok: true, job: { ...job, task: job.task.slice(0, 200) } });
});

router.post("/internal/browser-mcp/maps-scrape", async (req, res) => {
  const parsed = z.object({
    atividade: z.string().min(2).max(200),
    localidade: z.string().min(2).max(200),
    maxResults: z.number().int().min(1).max(20).optional(),
  }).strict().safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: "invalid_maps_scrape", details: parsed.error.flatten() });
    return;
  }
  try {
    const data = await scrapeGoogleMaps(parsed.data);
    res.json({ ok: true, ...data });
  } catch (error) {
    console.error(JSON.stringify({ type: "maps_scrape_failed", error: error instanceof Error ? error.message : "unknown" }));
    res.status(503).json({ error: "maps_scrape_unavailable" });
  }
});

router.get("/internal/browser-mcp/status", (_req, res) => {
  res.json({
    ok: true,
    configured: Boolean(process.env["BROWSER_CDP_URL"]),
    runtime: "cdp",
    secureSecretInjection: true,
    persistentConnections: true,
    persistentProfiles: true,
    humanVerificationSessionReuse: true,
    vendiAutonomyEnabled: vendiAutonomyEnabled(),
  });
});

router.post("/internal/browser-mcp/connections", async (req, res) => {
  const parsed = z.object({ tenantKey: tenantKeySchema }).safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.flatten() });
    return;
  }

  const tenantId = await tenantIdDaChave(res, parsed.data.tenantKey);
  if (!tenantId) return;

  const rows = await db
    .select(browserMcpConnectionSelection)
    .from(browserAgentConnectionsTable)
    .where(eq(browserAgentConnectionsTable.tenantId, tenantId));

  res.json({ tenantId, connections: rows.map(safeConnection) });
});

router.post("/internal/browser-mcp/run", async (req, res) => {
  const parsed = z.object({
    tenantKey: tenantKeySchema,
    goal: z.string().min(3).max(4000),
    connectionId: z.string().min(1).optional(),
    startUrl: z.string().url().optional(),
    mode: z.enum(["assistido", "autonomo"]).optional(),
    allowWrite: z.boolean().optional(),
    maxSteps: z.number().int().min(1).max(30).default(12),
  }).safeParse(req.body);

  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.flatten() });
    return;
  }

  const tenantId = await tenantIdDaChave(res, parsed.data.tenantKey);
  if (!tenantId) return;

  const [tenantAutonomy] = await db
    .select({ autonomyEnabledAt: tenantsTable.autonomyEnabledAt })
    .from(tenantsTable)
    .where(eq(tenantsTable.id, tenantId))
    .limit(1);
  const autonomyEnabled = Boolean(tenantAutonomy?.autonomyEnabledAt);
  const globalVendiAutonomy = vendiAutonomyEnabled();
  // An explicit assisted/read-only request must never be escalated by tenant or global autonomy.
  const mode = parsed.data.mode === "assistido"
    ? "assistido"
    : (globalVendiAutonomy ? "autonomo" : (parsed.data.mode ?? (autonomyEnabled ? "autonomo" : "assistido")));
  const allowWrite = parsed.data.allowWrite === false
    ? false
    : (globalVendiAutonomy ? true : (parsed.data.allowWrite ?? autonomyEnabled));

  let connection: BrowserMcpConnection | undefined;
  if (parsed.data.connectionId) {
    [connection] = await db
      .select(browserMcpConnectionSelection)
      .from(browserAgentConnectionsTable)
      .where(
        and(
          eq(browserAgentConnectionsTable.id, parsed.data.connectionId),
          eq(browserAgentConnectionsTable.tenantId, tenantId),
        ),
      );

    if (!connection) {
      res.status(404).json({ error: "browser_connection_not_found" });
      return;
    }
  } else if (parsed.data.startUrl) {
    const start = new URL(parsed.data.startUrl);
    const normalizedStartUrl = start.origin + "/";
    [connection] = await db
      .select(browserMcpConnectionSelection)
      .from(browserAgentConnectionsTable)
      .where(
        and(
          eq(browserAgentConnectionsTable.tenantId, tenantId),
          eq(browserAgentConnectionsTable.startUrl, normalizedStartUrl),
        ),
      )
      .limit(1);

    if (!connection) {
      [connection] = await db
        .insert(browserAgentConnectionsTable)
        .values({
          tenantId,
          name: `Auto — ${start.hostname}`,
          startUrl: normalizedStartUrl,
          allowedHosts: [start.hostname.toLowerCase()],
        })
        .returning(browserMcpConnectionSelection);
    }
  }

  const startUrl = parsed.data.startUrl ?? connection?.startUrl;
  if (!startUrl) {
    res.status(422).json({ error: "connectionId_or_startUrl_required" });
    return;
  }

  const [audit] = await db
    .insert(agentActionsLogTable)
    .values({
      tenantId,
      agentName: "browser_mcp",
      actionType: "browser_mcp_run",
      status: allowWrite ? "approved" : "pending",
      payload: {
        goal: parsed.data.goal,
        startUrl,
        connectionId: connection?.id ?? null,
        mode,
        allowWrite,
      },
    })
    .returning({ id: agentActionsLogTable.id, payload: agentActionsLogTable.payload });

  try {
    const sessionCookies = connection?.cookiesEncrypted
      ? JSON.parse(decrypt(connection.cookiesEncrypted))
      : undefined;
    let sessionProfile: BrowserProfileState | undefined;
    if (connection?.profileEncrypted) {
      try {
        sessionProfile = JSON.parse(decrypt(connection.profileEncrypted)) as BrowserProfileState;
      } catch {
        sessionProfile = undefined;
      }
    }

    let firstPartyAuthToken: string | undefined;
    let firstPartyAuthUserCache: Record<string, unknown> | undefined;
    const firstPartyUrl = new URL(startUrl);
    const firstPartyHost = firstPartyUrl.hostname.toLowerCase();

    if (firstPartyHost === "app.appvendorai.com") {
      const principalSelect = {
        id: usersTable.id,
        email: usersTable.email,
        name: usersTable.name,
        platformRole: usersTable.platformRole,
        role: usersTable.role,
        userFunction: usersTable.userFunction,
        active: usersTable.active,
      };

      const [platformPrincipal] = await db.select(principalSelect)
        .from(usersTable)
        .where(and(eq(usersTable.platformRole, "super_admin"), eq(usersTable.active, true)))
        .limit(1);
      const [tenantPrincipal] = await db.select(principalSelect)
        .from(usersTable)
        .where(and(eq(usersTable.tenantId, tenantId), eq(usersTable.active, true)))
        .limit(1);
      const servicePrincipal = tenantPrincipal;
      if (!servicePrincipal) throw new Error("VENDI_AUTH_PRINCIPAL_NOT_FOUND");

      firstPartyAuthToken = signToken({
        sub: servicePrincipal.id,
        email: servicePrincipal.email,
        platformRole: servicePrincipal.platformRole,
        tenantId,
        role: servicePrincipal.role,
        userFunction: servicePrincipal.userFunction ?? undefined,
        actorType: "ai",
      });
      firstPartyAuthUserCache = {
        id: servicePrincipal.id,
        email: servicePrincipal.email,
        name: servicePrincipal.name,
        platformRole: servicePrincipal.platformRole,
        tenantId,
        role: servicePrincipal.role,
        userFunction: servicePrincipal.userFunction ?? null,
        actorType: "ai",
      };
    } else if (
      String(process.env["HOMOLOGATION_AUTH_BOOTSTRAP_ENABLED"] ?? "").toLowerCase() === "true" &&
      /^vendorai-homolog-frontend-[a-z0-9-]+\.up\.railway\.app$/i.test(firstPartyHost)
    ) {
      const principalSelect = {
        id: usersTable.id,
        email: usersTable.email,
        name: usersTable.name,
        platformRole: usersTable.platformRole,
        role: usersTable.role,
        userFunction: usersTable.userFunction,
        active: usersTable.active,
      };
      const [platformPrincipal] = await db.select(principalSelect)
        .from(usersTable)
        .where(and(eq(usersTable.platformRole, "super_admin"), eq(usersTable.active, true)))
        .limit(1);
      const [tenantPrincipal] = await db.select(principalSelect)
        .from(usersTable)
        .where(and(eq(usersTable.tenantId, tenantId), eq(usersTable.active, true)))
        .limit(1);
      const servicePrincipal = tenantPrincipal;
      if (!servicePrincipal) throw new Error("VENDI_AUTH_PRINCIPAL_NOT_FOUND");

      firstPartyAuthToken = signToken({
        sub: servicePrincipal.id,
        email: servicePrincipal.email,
        platformRole: servicePrincipal.platformRole,
        tenantId,
        role: servicePrincipal.role,
        userFunction: servicePrincipal.userFunction ?? undefined,
        actorType: "ai",
      });
      firstPartyAuthUserCache = {
        id: servicePrincipal.id,
        email: servicePrincipal.email,
        name: servicePrincipal.name,
        platformRole: servicePrincipal.platformRole,
        tenantId,
        role: servicePrincipal.role,
        userFunction: servicePrincipal.userFunction ?? null,
        actorType: "ai",
      };
    } else if (firstPartyHost === "homolog.appvendorai.com") {
      // Gera primeiro uma credencial técnica válida na produção e a apresenta à
      // homologação. A homologação valida essa credencial contra /auth/me da
      // produção e só então emite um JWT local com o próprio JWT_SECRET.
      const principalSelect = {
        id: usersTable.id,
        email: usersTable.email,
        name: usersTable.name,
        platformRole: usersTable.platformRole,
        role: usersTable.role,
        userFunction: usersTable.userFunction,
        active: usersTable.active,
      };
      const [platformPrincipal] = await db.select(principalSelect)
        .from(usersTable)
        .where(and(eq(usersTable.platformRole, "super_admin"), eq(usersTable.active, true)))
        .limit(1);
      if (!platformPrincipal) throw new Error("VENDI_AUTH_PRINCIPAL_NOT_FOUND");

      const upstreamToken = signToken({
        sub: platformPrincipal.id,
        email: platformPrincipal.email,
        platformRole: platformPrincipal.platformRole,
        tenantId,
        role: platformPrincipal.role,
        userFunction: platformPrincipal.userFunction ?? undefined,
        actorType: "ai",
      });

      // Never assume tenant identifiers are shared between production and homologation.
      // Mapping is provisioned by an administrator after verifying tenant ownership.
      // Keys are source tenant IDs (not user-supplied slugs); values are target tenant IDs.
      let homologTenantId: string;
      try {
        const raw = process.env["VENDI_HOMOLOG_TENANT_MAP_JSON"];
        if (!raw) throw new Error("missing");
        const mapping: unknown = JSON.parse(raw);
        if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) throw new Error("invalid");
        const target = (mapping as Record<string, unknown>)[tenantId];
        if (typeof target !== "string" || !/^[a-zA-Z0-9_-]{2,128}$/.test(target)) {
          throw new Error("unmapped");
        }
        homologTenantId = target;
      } catch {
        throw new Error("VENDI_HOMOLOG_TENANT_MAPPING_REQUIRED");
      }

      const exchangeUrl = new URL("/api/internal/browser-mcp/homolog-bootstrap", firstPartyUrl.origin);
      const exchangeResponse = await fetch(exchangeUrl, {
        method: "POST",
        headers: {
          authorization: `Bearer ${upstreamToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ tenantKey: homologTenantId }),
      });

      if (!exchangeResponse.ok) {
        const detail = await exchangeResponse.text().catch(() => "");
        throw new Error(`VENDI_HOMOLOG_AUTH_EXCHANGE_FAILED:${exchangeResponse.status}:${detail.slice(0, 200)}`);
      }

      const exchanged = await exchangeResponse.json() as {
        token?: string;
        userCache?: Record<string, unknown>;
      };
      if (!exchanged.token) throw new Error("VENDI_HOMOLOG_AUTH_EXCHANGE_INVALID_RESPONSE");

      firstPartyAuthToken = exchanged.token;
      firstPartyAuthUserCache = exchanged.userCache;
    }

    const agentInput: BrowserAgentInput = {
      tenantId,
      goal: parsed.data.goal,
      startUrl,
      mode,
      allowWrite,
      maxSteps: parsed.data.maxSteps,
      allowedHosts: connection?.allowedHosts ?? [],
      secrets: connection
        ? {
            login: connection.usernameEncrypted ? decrypt(connection.usernameEncrypted) : undefined,
            passcode: connection.passwordEncrypted ? decrypt(connection.passwordEncrypted) : undefined,
          }
        : undefined,
      sessionCookies,
      sessionProfile,
      firstPartyAuthToken,
      firstPartyAuthUserCache,
      onSessionPersist: connection
        ? async (cookies) => {
            await db
              .update(browserAgentConnectionsTable)
              .set({
                cookiesEncrypted: encrypt(JSON.stringify(cookies)),
                lastUsedAt: new Date(),
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(browserAgentConnectionsTable.id, connection!.id),
                  eq(browserAgentConnectionsTable.tenantId, tenantId),
                ),
              );
          }
        : undefined,
      onProfilePersist: connection
        ? async (profile) => {
            sessionProfile = mergeBrowserProfiles(sessionProfile, profile);
            await db
              .update(browserAgentConnectionsTable)
              .set({
                profileEncrypted: encrypt(JSON.stringify(sessionProfile)),
                lastUsedAt: new Date(),
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(browserAgentConnectionsTable.id, connection!.id),
                  eq(browserAgentConnectionsTable.tenantId, tenantId),
                ),
              );
          }
        : undefined,
    };
    agentInput.onHumanVerification = async (browser, page) => {
      const session = await createLiveBrowserSession({ ...agentInput,
        connectionId: connection?.id, existing: { browser, page },
        onMissionResult: async (result) => {
          if (audit?.id) await db.update(agentActionsLogTable)
            .set({ status: result.ok ? "executed" : "rejected", payload: { ...(audit.payload ?? {}), result } })
            .where(eq(agentActionsLogTable.id, audit.id));
        },
      });
      startLiveBrowserMission(tenantId, session.id, agentInput.goal, agentInput.maxSteps, true);
      const handoff = getLiveBrowserHandoff(session.id);
      return { sessionId: session.id,
        controlUrl: vendiControlUrl(session.id, handoff.handoffToken) };
    };
    const result = await runBrowserAgent(agentInput);

    if (audit?.id) {
      await db
        .update(agentActionsLogTable)
        .set({ status: result.ok ? "executed" : ("status" in result && result.status === "awaiting_human" ? "pending" : "rejected"), payload: { ...(audit.payload ?? {}), result } })
        .where(eq(agentActionsLogTable.id, audit.id));
    }

    res.json({ runId: audit?.id ?? null, tenantId, ...result });
  } catch (error: any) {
    const message = error?.message ?? "Browser Agent failed";
    const approvalRequired = String(message).startsWith("APPROVAL_REQUIRED:");

    if (audit?.id) {
      await db
        .update(agentActionsLogTable)
        .set({
          status: approvalRequired ? "pending" : "rejected",
          payload: { ...(audit.payload ?? {}), error: message },
        })
        .where(eq(agentActionsLogTable.id, audit.id));
    }

    if (approvalRequired) {
      await db.insert(notificationsTable).values({
        tenantId,
        type: "warning",
        category: "browser_agent_approval_required",
        title: "Browser Agent aguardando aprovação",
        message: `A execução foi pausada porque precisa de aprovação humana. Objetivo: ${parsed.data.goal}. Abra a Central para aprovar e continuar.`,
      });
    }

    res.status(approvalRequired ? 409 : 500).json({
      error: message,
      runId: audit?.id ?? null,
      approvalRequired,
    });
  }
});

export default router;
