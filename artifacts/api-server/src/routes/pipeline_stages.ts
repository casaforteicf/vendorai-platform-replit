import { Router, type IRouter } from "express";
import { and, eq, asc, inArray } from "drizzle-orm";
import {
  db,
  pipelineStagesTable,
  SYSTEM_PIPELINE_STAGES,
  updatePipelineStageSchema,
  tenantUserFunctionsTable,
  tenantAgentConfigsTable,
  agentDefaultsTable,
  tenantsTable,
} from "@workspace/db";
import { z } from "zod/v4";
import { logger } from "../lib/logger.js";
import { pipelineStages } from "../lib/pipeline-progress.js";
import { planejarAcompanhamento } from "../services/orquestradorAcompanhamento.js";
import { invalidateStageAccessCache } from "../lib/crm-stage-access.js";
import {
  canManageCrmConfig,
  isProtectedStageKey,
  moveStageRecords,
  stageUsageCount,
  validateStageRemoval,
} from "../lib/crm-pipeline-config.js";
import { writeConfigurationAudit } from "../lib/configuration-audit.js";

const router: IRouter = Router();

export const PIPELINE_KEYS = [
  "comercial",
  "execucao",
  "suporte",
  "aquecimento",
  "parceiros",
  "scout",
] as const;
export type PipelineKey = (typeof PIPELINE_KEYS)[number];

type SystemStage = {
  key: string;
  label: string;
  color: string;
  bg: string;
  ordem: number;
  perguntas?: { id: string; texto: string }[];
  atividadePadraoTitulo?: string;
  atividadePadraoDescricao?: string;
  atividadePadraoPrazoMinutos?: number;
};

const simpleStage = (key: string, label: string, ordem: number): SystemStage => ({
  key,
  label,
  ordem,
  color: "text-slate-600",
  bg: "bg-slate-100",
});

// Fonte única: a lista/ordem/rótulo vem de `lib/pipeline-stages.json`.
// O pipeline comercial mantém a semente do pacote @workspace/db (perguntas e cores).
const systemStagesFrom = (
  pipeline: "execucao" | "suporte" | "aquecimento" | "parceiros" | "scout",
): SystemStage[] => pipelineStages(pipeline).map((stage, index) => simpleStage(stage.key, stage.label, index));

// Mantém exatamente as keys que cada pipeline real já usa hoje. A configuração
// de responsáveis governa o fluxo existente; não cria uma segunda pipeline.
export const SYSTEM_STAGES_BY_PIPELINE: Record<PipelineKey, SystemStage[]> = {
  comercial: SYSTEM_PIPELINE_STAGES,
  execucao: systemStagesFrom("execucao"),
  suporte: systemStagesFrom("suporte"),
  aquecimento: systemStagesFrom("aquecimento"),
  parceiros: systemStagesFrom("parceiros"),
  scout: systemStagesFrom("scout"),
};

const activityQuestionSchema = z.object({
  id: z.string().min(1).max(120),
  texto: z.string().trim().min(1).max(1000),
  tipo: z.enum(["texto", "texto_longo", "sim_nao", "numero", "data", "opcoes"]).default("texto"),
  opcoes: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
  quemResponde: z.enum(["cliente", "usuario", "ambos", "automatico"]).default("usuario"),
  obrigatoria: z.boolean().default(false),
  visivelCliente: z.boolean().default(false),
  entraRelatorio: z.boolean().default(true),
  editavelDepois: z.boolean().default(true),
  evidenciaExigida: z.enum(["nenhuma", "foto", "video", "audio", "documento", "midia"]).default("nenhuma"),
});

const activityTemplateSchema = z.object({
  id: z.string().min(1).max(120),
  titulo: z.string().trim().min(1).max(200),
  descricao: z.string().trim().max(2000).nullable().optional(),
  objetivo: z.string().trim().max(1000).nullable().optional(),
  resultadoEsperado: z.string().trim().max(1000).nullable().optional(),
  perguntas: z.array(activityQuestionSchema).max(50).default([]),
  tipo: z.enum(["ligacao", "whatsapp", "email", "visita", "tarefa", "reuniao"]).default("tarefa"),
  categoria: z.enum(["obrigatoria", "sugerida", "automatica"]),
  prazoMinutos: z.number().int().positive().max(525600).nullable().optional(),
  responsavel: z.enum(["deal_owner", "stage_agent", "unassigned"]).default("deal_owner"),
  prioridade: z.enum(["baixa", "normal", "alta", "urgente"]).default("normal"),
  bloqueiaAvanco: z.boolean().default(false),
  condicao: z.enum(["sempre", "sem_resposta_cliente", "sem_atividade_aberta"]).default("sempre"),
});

const pipelineStageEventSchema = z.object({
  id: z.string().min(1).max(120),
  nome: z.string().trim().min(1).max(200),
  ativo: z.boolean().default(true),
  gatilho: z.enum(["entrada", "atraso"]).default("entrada"),
  tipo: z.enum(["mensagem", "imagem", "documento", "playbook", "demanda"]),
  destinatario: z.enum(["cliente", "responsavel", "ambos"]).default("cliente"),
  canal: z.enum(["whatsapp", "notificacao"]).default("whatsapp"),
  mensagem: z.string().trim().max(8000).nullable().optional(),
  anexo: z.object({
    nome: z.string().trim().min(1).max(255),
    url: z.string().trim().min(1).max(4000),
    mimeType: z.string().trim().max(200).nullable().optional(),
  }).nullable().optional(),
  demanda: z.object({
    titulo: z.string().trim().min(1).max(200),
    descricao: z.string().trim().max(4000).nullable().optional(),
    prazoMinutos: z.number().int().positive().max(525600).nullable().optional(),
    prioridade: z.enum(["baixa", "normal", "alta", "urgente"]).default("normal"),
    bloqueiaAvanco: z.boolean().default(false),
  }).nullable().optional(),
}).superRefine((event, ctx) => {
  if (event.tipo === "demanda" && !event.demanda) {
    ctx.addIssue({ code: "custom", message: "Evento de demanda exige a configuração da demanda." });
  }
  if (["imagem", "documento", "playbook"].includes(event.tipo) && !event.anexo) {
    ctx.addIssue({ code: "custom", message: "Evento de mídia/documento/playbook exige um arquivo anexado." });
  }
  if (event.tipo === "mensagem" && !event.mensagem?.trim()) {
    ctx.addIssue({ code: "custom", message: "Evento de mensagem exige um texto." });
  }
});


const pipelineStageAIActionSchema = z.enum([
  "create_activity",
  "send_message",
  "advance_stage",
  "change_owner",
  "generate_proposal",
  "schedule_meeting",
  "create_checkout",
  "handoff_agent",
  "move_to_warming",
]);

const pipelineStageContentInteractionSchema = z.object({
  id: z.string().min(1).max(120),
  titulo: z.string().trim().min(1).max(200),
  ativo: z.boolean().default(true),
  objetivo: z.string().trim().max(1000).nullable().optional(),
  momento: z.enum(["entrada", "percentual", "final"]),
  percentualPrazo: z.number().int().min(0).max(100).nullable().optional(),
  canal: z.enum(["whatsapp", "email"]).default("whatsapp"),
  mensagem: z.string().trim().max(4000).nullable().optional(),
  assetIds: z.array(z.string().min(1)).max(20).default([]),
  selecaoConteudo: z.enum(["fixa", "ia_recomenda", "ia_autonoma"]).default("fixa"),
  requerAprovacao: z.boolean().default(false),
  enviarUmaVez: z.boolean().default(true),
  instrucoesIA: z.string().trim().max(4000).nullable().optional(),
}).superRefine((value, ctx) => {
  if (value.momento === "entrada" && value.percentualPrazo != null && value.percentualPrazo !== 0) {
    ctx.addIssue({ code: "custom", message: "Interação de entrada deve usar 0% do prazo." });
  }
  if (value.momento === "final" && value.percentualPrazo != null && value.percentualPrazo !== 100) {
    ctx.addIssue({ code: "custom", message: "Interação final deve usar 100% do prazo." });
  }
  if (value.momento === "percentual" && (value.percentualPrazo == null || value.percentualPrazo <= 0 || value.percentualPrazo >= 100)) {
    ctx.addIssue({ code: "custom", message: "Interação durante a etapa deve usar percentual entre 1 e 99." });
  }
});

const pipelineStageAICriterionSchema = z.object({
  field: z.string().trim().min(1).max(120),
  operator: z.enum(["exists", "eq", "neq", "gt", "gte", "lt", "lte", "contains"]).default("exists"),
  value: z.unknown().optional(),
  required: z.boolean().default(true),
});

const pipelineStageAIConfigSchema = z.object({
  mode: z.enum(["desativada", "assistida", "autonoma"]).default("desativada"),
  allowedActions: z.array(pipelineStageAIActionSchema).max(20).default([]),
  approvalRequiredActions: z.array(pipelineStageAIActionSchema).max(20).default([]),
  entryCriteria: z.array(pipelineStageAICriterionSchema).max(30).default([]),
  exitCriteria: z.array(pipelineStageAICriterionSchema).max(30).default([]),
  nextBestActionEnabled: z.boolean().default(true),
  instructions: z.string().trim().max(4000).nullable().optional(),
}).superRefine((value, ctx) => {
  for (const action of value.approvalRequiredActions) {
    if (!value.allowedActions.includes(action)) {
      ctx.addIssue({ code: "custom", message: `A ação ${action} exige aprovação, mas não está permitida na etapa.` });
    }
  }
});

const BUILTIN_FUNCTIONS = new Set([
  "vendedor",
  "representante_comercial",
  "financeiro",
  "suporte",
  "entrega",
  "administrador",
  "outro",
]);

function hasAccess(req: any, tenantId: string): boolean {
  return req.user?.platformRole === "super_admin" || req.user?.tenantId === tenantId;
}

function isAdmin(req: any, tenantId: string): boolean {
  return canManageCrmConfig(req, tenantId);
}

function parsePipeline(value: unknown): PipelineKey {
  return typeof value === "string" && PIPELINE_KEYS.includes(value as PipelineKey)
    ? (value as PipelineKey)
    : "comercial";
}

async function validateResponsibleFunctions(
  tenantId: string,
  values: string[] | undefined,
): Promise<{ values: string[] } | { error: string }> {
  if (!values) return { values: [] };

  const unique = [...new Set(values.map((value) => String(value).trim()).filter(Boolean))];
  if (unique.length > 50) {
    return { error: "Uma etapa pode ter no máximo 50 funções responsáveis." };
  }

  const customIds: string[] = [];
  for (const value of unique) {
    if (value.startsWith("builtin:")) {
      const builtin = value.slice("builtin:".length);
      if (!BUILTIN_FUNCTIONS.has(builtin)) {
        return { error: `Função padrão inválida: ${builtin}` };
      }
      continue;
    }

    if (value.startsWith("custom:")) {
      const id = value.slice("custom:".length);
      if (!id) return { error: "Referência de função personalizada inválida." };
      customIds.push(id);
      continue;
    }

    return { error: "Função responsável inválida. Use uma função cadastrada no tenant." };
  }

  if (customIds.length > 0) {
    const found = await db
      .select({ id: tenantUserFunctionsTable.id })
      .from(tenantUserFunctionsTable)
      .where(
        and(
          eq(tenantUserFunctionsTable.tenantId, tenantId),
          inArray(tenantUserFunctionsTable.id, customIds),
        ),
      );
    const foundIds = new Set(found.map((row) => row.id));
    const invalidId = customIds.find((id) => !foundIds.has(id));
    if (invalidId) {
      return { error: "Uma das funções selecionadas não pertence a esta empresa." };
    }
  }

  return { values: unique };
}

async function validateResponsibleAgent(
  tenantId: string,
  agentKey: string | null | undefined,
): Promise<{ value: string | null } | { error: string }> {
  if (agentKey === undefined || agentKey === null || String(agentKey).trim() === "") {
    return { value: null };
  }

  const key = String(agentKey).trim();
  const [agent] = await db
    .select({
      agentKey: agentDefaultsTable.agentKey,
      tenantActive: tenantAgentConfigsTable.ativo,
    })
    .from(agentDefaultsTable)
    .leftJoin(
      tenantAgentConfigsTable,
      and(
        eq(tenantAgentConfigsTable.agentKey, agentDefaultsTable.agentKey),
        eq(tenantAgentConfigsTable.tenantId, tenantId),
      ),
    )
    .where(eq(agentDefaultsTable.agentKey, key));

  if (!agent) return { error: "Agente IA não encontrado." };
  if (agent.tenantActive !== true) {
    return { error: "O Agente IA precisa estar ativo nesta empresa antes de assumir uma etapa." };
  }

  return { value: key };
}

function slugifyStageKey(label: string): string {
  return label
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40) || "etapa";
}

async function listPipelineStages(tenantId: string, pipeline: PipelineKey) {
  return db
    .select()
    .from(pipelineStagesTable)
    .where(
      and(
        eq(pipelineStagesTable.tenantId, tenantId),
        eq(pipelineStagesTable.pipeline, pipeline),
      ),
    )
    .orderBy(asc(pipelineStagesTable.ordem));
}

async function systemStagesForTenant(tenantId: string, pipeline: PipelineKey): Promise<SystemStage[]> {
  const defaults = SYSTEM_STAGES_BY_PIPELINE[pipeline];
  if (pipeline !== "comercial") return defaults;

  const [tenant] = await db
    .select({ confirmarEstoqueAntesFinanceiro: tenantsTable.confirmarEstoqueAntesFinanceiro })
    .from(tenantsTable)
    .where(eq(tenantsTable.id, tenantId));

  // Conferência de estoque é uma etapa opcional. Quando o tenant não usa
  // essa trava, ela não deve aparecer no funil nem na gestão de etapas.
  if (!tenant?.confirmarEstoqueAntesFinanceiro) {
    return defaults.filter((stage) => stage.key !== "conferencia_estoque");
  }

  return defaults;
}

async function ensureSystemStages(tenantId: string, pipeline: PipelineKey) {
  let stages = await listPipelineStages(tenantId, pipeline);
  const desiredSystemStages = await systemStagesForTenant(tenantId, pipeline);
  const desiredKeys = new Set(desiredSystemStages.map((stage) => stage.key));

  // Linhas antigas continuam preservadas no banco para não perder histórico,
  // mas etapas opcionais desativadas não são expostas ao tenant.
  const visibleStages = () =>
    stages.filter((stage) => !stage.isSystem || desiredKeys.has(stage.key));

  const existingKeys = new Set(stages.map((stage) => stage.key));
  const missing = desiredSystemStages.filter((stage) => !existingKeys.has(stage.key));
  if (missing.length === 0) return visibleStages();

  try {
    await db
      .insert(pipelineStagesTable)
      .values(
        missing.map((stage) => ({
          ...stage,
          tenantId,
          pipeline,
          isSystem: true,
        })),
      );
  } catch (err) {
    // Duas abas podem semear ao mesmo tempo. A unicidade
    // (tenant_id, pipeline, key) protege contra duplicidade.
    logger.warn({ err, tenantId, pipeline }, "pipeline-stages: falha ao semear; buscando de novo");
  }

  stages = await listPipelineStages(tenantId, pipeline);
  return visibleStages();
}

router.post("/tenants/:tenantId/leads/:leadId/acompanhamento/planejar", async (req, res) => {
  // tenant-audit: reviewed route tenant is immediately checked by hasAccess before any tenant-scoped operation
  const tenantId = String(req.params.tenantId);
  const leadId = String(req.params.leadId);
  if (!hasAccess(req, tenantId)) return res.status(403).json({ error: "Forbidden" });

  const bodySchema = z.object({
    dealId: z.string().min(1).nullable().optional(),
    motivoDisparo: z.string().max(2000).optional(),
  });
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(422).json({ error: "Parâmetros inválidos." });

  try {
    const plano = await planejarAcompanhamento({
      tenantId,
      leadId,
      dealId: parsed.data.dealId ?? null,
      motivoDisparo: parsed.data.motivoDisparo ?? "prévia manual da próxima ação",
      modoPadrao: "somente_sugestao",
      log: req.log ?? logger,
    });
    res.setHeader("Cache-Control", "no-store");
    return res.json({ plano, executado: false });
  } catch (error) {
    req.log?.error({ error, tenantId, leadId }, "acompanhamento: falha ao planejar");
    return res.status(500).json({ error: "Não foi possível planejar o acompanhamento agora." });
  }
});

// GET — lista/configura apenas a pipeline solicitada. Sem query mantém
// `comercial`, preservando todos os consumidores antigos da API.
router.get("/tenants/:tenantId/pipeline-stages", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!hasAccess(req, tenantId)) return res.status(403).json({ error: "Forbidden" });

  const pipeline = parsePipeline(req.query.pipeline);
  try {
    const stages = await ensureSystemStages(tenantId, pipeline);
    res.setHeader("Cache-Control", "no-store");
    return res.json(stages);
  } catch (error) {
    // Preserve the real failure: do not hide a database/migration problem by
    // returning an empty pipeline. Correlate client failures with server logs.
    const requestId = String(req.headers["x-request-id"] ?? req.id ?? "unavailable");
    (req.log ?? logger).error(
      { err: error, tenantId, pipeline, requestId },
      "pipeline-stages: failed to list or seed stages",
    );
    return res.status(500).json({
      error: "Não foi possível carregar as etapas do pipeline.",
      code: "PIPELINE_STAGES_LOAD_FAILED",
      requestId,
    });
  }
});

router.post("/tenants/:tenantId/pipeline-stages", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!hasAccess(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!isAdmin(req, tenantId)) return res.status(403).json({ error: "Apenas administradores podem criar etapas." });

  const pipeline = parsePipeline(req.query.pipeline);
  const bodySchema = z.object({
    label: z.string().min(1),
    color: z.string().optional(),
    bg: z.string().optional(),
    slaMinutos: z.number().int().positive().nullable().optional(),
    responsaveisFuncoes: z.array(z.string()).optional(),
    responsavelAgenteKey: z.string().min(1).nullable().optional(),
    atividadePadraoTitulo: z.string().trim().max(200).nullable().optional(),
    atividadePadraoDescricao: z.string().trim().max(2000).nullable().optional(),
    atividadePadraoPrazoMinutos: z.number().int().positive().nullable().optional(),
    atividadesPadrao: z.array(activityTemplateSchema).max(30).optional(),
    interacoesConteudo: z.array(pipelineStageContentInteractionSchema).max(30).optional(),
    eventos: z.array(pipelineStageEventSchema).max(50).optional(),
    aiConfig: pipelineStageAIConfigSchema.optional(),
  });
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });

  const validatedFunctions = await validateResponsibleFunctions(tenantId, parsed.data.responsaveisFuncoes);
  if ("error" in validatedFunctions) {
    return res.status(422).json({ error: validatedFunctions.error });
  }

  const validatedAgent = await validateResponsibleAgent(tenantId, parsed.data.responsavelAgenteKey);
  if ("error" in validatedAgent) {
    return res.status(422).json({ error: validatedAgent.error });
  }

  const existing = await ensureSystemStages(tenantId, pipeline);
  let key = slugifyStageKey(parsed.data.label);
  const usedKeys = new Set(existing.map((s) => s.key));
  if (usedKeys.has(key)) {
    let n = 2;
    while (usedKeys.has(`${key}_${n}`)) n++;
    key = `${key}_${n}`;
  }

  const maxOrdem = existing.reduce((max, s) => Math.max(max, s.ordem), -1);
  const [created] = await db
    .insert(pipelineStagesTable)
    .values({
      tenantId,
      pipeline,
      key,
      label: parsed.data.label,
      color: parsed.data.color ?? "text-gray-600",
      bg: parsed.data.bg ?? "bg-gray-100",
      ordem: maxOrdem + 1,
      isSystem: false,
      slaMinutos: parsed.data.slaMinutos ?? null,
      responsaveisFuncoes: validatedFunctions.values,
      responsavelAgenteKey: validatedAgent.value,
      atividadePadraoTitulo: parsed.data.atividadePadraoTitulo ?? null,
      atividadePadraoDescricao: parsed.data.atividadePadraoDescricao ?? null,
      atividadePadraoPrazoMinutos: parsed.data.atividadePadraoPrazoMinutos ?? null,
      atividadesPadrao: parsed.data.atividadesPadrao ?? [],
      interacoesConteudo: parsed.data.interacoesConteudo ?? [],
      eventos: parsed.data.eventos ?? [],
      aiConfig: parsed.data.aiConfig ?? undefined,
    })
    .returning();

  await writeConfigurationAudit({
    tenantId,
    action: "criar",
    entity: "crm_pipeline_stage",
    entityId: created.id,
    after: created,
    actor: { userId: req.user?.sub ?? null, ip: String(req.headers["x-forwarded-for"] ?? req.ip ?? "") || null },
  });

  return res.status(201).json(created);
});

router.patch("/tenants/:tenantId/pipeline-stages/:id", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!hasAccess(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!isAdmin(req, tenantId)) return res.status(403).json({ error: "Apenas administradores podem editar etapas." });

  const parsed = updatePipelineStageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });
  // Evita gravar uma etapa sem nome ou uma ordem inválida. A edição deve
  // manter as chaves internas, mas precisa validar os campos visíveis.
  if (parsed.data.label !== undefined && !parsed.data.label.trim()) {
    return res.status(422).json({ error: "O nome da etapa não pode ficar vazio." });
  }
  if (parsed.data.ordem !== undefined && (!Number.isInteger(parsed.data.ordem) || parsed.data.ordem < 0)) {
    return res.status(422).json({ error: "A ordem da etapa deve ser um número inteiro não negativo." });
  }
  if (parsed.data.label !== undefined) parsed.data.label = parsed.data.label.trim();

  const [stageBefore] = await db
    .select()
    .from(pipelineStagesTable)
    .where(and(eq(pipelineStagesTable.id, String(req.params.id)), eq(pipelineStagesTable.tenantId, tenantId)));
  if (!stageBefore) return res.status(404).json({ error: "Etapa não encontrada neste tenant." });

  // Edits may not erase the visible stage label; a blank label makes the
  // pipeline appear broken even though its underlying key still exists.
  if (parsed.data.label !== undefined) {
    const label = parsed.data.label.trim();
    if (!label || label.length > 120) {
      return res.status(422).json({ error: "O nome da etapa deve ter entre 1 e 120 caracteres." });
    }
    parsed.data.label = label;
  }

  if (parsed.data.atividadesPadrao !== undefined) {
    const templates = z.array(activityTemplateSchema).max(30).safeParse(parsed.data.atividadesPadrao);
    if (!templates.success) return res.status(422).json({ error: templates.error.message });
    parsed.data.atividadesPadrao = templates.data;
  }
  // atividadesPadrao validated templates

  if (parsed.data.interacoesConteudo !== undefined) {
    const interactions = z.array(pipelineStageContentInteractionSchema).max(30).safeParse(parsed.data.interacoesConteudo);
    if (!interactions.success) return res.status(422).json({ error: interactions.error.message });
    parsed.data.interacoesConteudo = interactions.data;
  }

  if (parsed.data.eventos !== undefined) {
    const events = z.array(pipelineStageEventSchema).max(50).safeParse(parsed.data.eventos);
    if (!events.success) return res.status(422).json({ error: events.error.message });
    parsed.data.eventos = events.data;
  }

  if (parsed.data.aiConfig !== undefined) {
    const aiConfig = pipelineStageAIConfigSchema.safeParse(parsed.data.aiConfig);
    if (!aiConfig.success) return res.status(422).json({ error: aiConfig.error.message });
    parsed.data.aiConfig = aiConfig.data;
  }
  // aiConfig validated config

  let responsaveisFuncoes = parsed.data.responsaveisFuncoes;
  if (responsaveisFuncoes !== undefined) {
    const validatedFunctions = await validateResponsibleFunctions(tenantId, responsaveisFuncoes);
    if ("error" in validatedFunctions) {
      return res.status(422).json({ error: validatedFunctions.error });
    }
    responsaveisFuncoes = validatedFunctions.values;
  }

  let responsavelAgenteKey = parsed.data.responsavelAgenteKey;
  if (responsavelAgenteKey !== undefined) {
    const validatedAgent = await validateResponsibleAgent(tenantId, responsavelAgenteKey);
    if ("error" in validatedAgent) {
      return res.status(422).json({ error: validatedAgent.error });
    }
    responsavelAgenteKey = validatedAgent.value;
  }

  const [updated] = await db
    .update(pipelineStagesTable)
    .set({ ...parsed.data, responsaveisFuncoes, responsavelAgenteKey, updatedAt: new Date() })
    .where(and(eq(pipelineStagesTable.id, String(req.params.id)), eq(pipelineStagesTable.tenantId, tenantId)))
    .returning();

  if (!updated) return res.status(404).json({ error: "Etapa não encontrada." });
  await writeConfigurationAudit({
    tenantId,
    action: "atualizar",
    entity: "crm_pipeline_stage",
    entityId: updated.id,
    before: stageBefore,
    after: updated,
    actor: { userId: req.user?.sub ?? null, ip: String(req.headers["x-forwarded-for"] ?? req.ip ?? "") || null },
  });
  // CRM-ACESSO-ETAPAS: mudar as funções responsáveis muda quem enxerga a fila
  // desta etapa. Sem invalidar, o cache de 60s de cada usuário seguraria a
  // configuração antiga.
  if (responsaveisFuncoes !== undefined) invalidateStageAccessCache(tenantId);
  return res.json(updated);
});


/**
 * Impacto de retirar a etapa: quantos registros seriam movidos e quais etapas
 * ativas podem recebê-los (mesma pipeline, exceto a própria e as terminais).
 */
router.get("/tenants/:tenantId/pipeline-stages/:id/impacto", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!hasAccess(req, tenantId)) return res.status(403).json({ error: "Forbidden" });

  const [stage] = await db
    .select()
    .from(pipelineStagesTable)
    .where(and(eq(pipelineStagesTable.id, String(req.params.id)), eq(pipelineStagesTable.tenantId, tenantId)));
  if (!stage) return res.status(404).json({ error: "Etapa não encontrada neste tenant." });

  const pipeline = stage.pipeline as PipelineKey;
  const negocios = await stageUsageCount(tenantId, pipeline, stage.key);
  const siblings = await db
    .select({ id: pipelineStagesTable.id, key: pipelineStagesTable.key, label: pipelineStagesTable.label })
    .from(pipelineStagesTable)
    .where(and(eq(pipelineStagesTable.tenantId, tenantId), eq(pipelineStagesTable.pipeline, pipeline)))
    .orderBy(asc(pipelineStagesTable.ordem));
  const destinos = siblings
    .filter((row) => row.key !== stage.key && !isProtectedStageKey(pipeline, row.key))
    .map((row) => ({ ...row, terminal: false }));

  return res.json({
    etapa: { id: stage.id, key: stage.key, label: stage.label, isSystem: stage.isSystem },
    impacto: { negocios },
    terminalProtegida: isProtectedStageKey(pipeline, stage.key),
    destinos,
  });
});

const deleteStageBodySchema = z.object({
  destinoKey: z.string().trim().min(1).max(80).optional(),
  confirmar: z.boolean().optional(),
}).optional();

/**
 * Retira a etapa. Com registros vinculados, exige uma etapa de destino da mesma
 * pipeline e move os registros na MESMA transação da remoção. `ganho`/`perdido`
 * são protegidas: a semântica de ganho/perdido não pode desaparecer.
 */
router.delete("/tenants/:tenantId/pipeline-stages/:id", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!hasAccess(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!isAdmin(req, tenantId)) return res.status(403).json({ error: "Apenas administradores podem retirar etapas." });

  const parsedBody = deleteStageBodySchema.safeParse(req.body ?? {});
  if (!parsedBody.success) return res.status(422).json({ error: parsedBody.error.message });

  const [stage] = await db
    .select()
    .from(pipelineStagesTable)
    .where(and(eq(pipelineStagesTable.id, String(req.params.id)), eq(pipelineStagesTable.tenantId, tenantId)));
  if (!stage) return res.status(404).json({ error: "Etapa não encontrada neste tenant." });

  const pipeline = stage.pipeline as PipelineKey;
  const negocios = await stageUsageCount(tenantId, pipeline, stage.key);
  const siblings = await db
    .select({ id: pipelineStagesTable.id, key: pipelineStagesTable.key, label: pipelineStagesTable.label })
    .from(pipelineStagesTable)
    .where(and(eq(pipelineStagesTable.tenantId, tenantId), eq(pipelineStagesTable.pipeline, pipeline)))
    .orderBy(asc(pipelineStagesTable.ordem));
  const destinos = siblings.filter((row) => row.key !== stage.key && !isProtectedStageKey(pipeline, row.key));

  const decision = validateStageRemoval({
    stageKey: stage.key,
    stageLabel: stage.label,
    pipeline,
    isSystem: stage.isSystem,
    negocios,
    destinos,
    destinoKey: parsedBody.data?.destinoKey ?? null,
  });
  if (!decision.ok) {
    const status = decision.code === "PIPELINE_TERMINAL_STAGE_PROTECTED" || decision.code === "PIPELINE_ENTRY_STAGE_PROTECTED" || decision.code === "PIPELINE_SYSTEM_STAGE_PROTECTED"
      ? 403
      : negocios > 0 && !parsedBody.data?.destinoKey
        ? 409
        : 422;
    return res.status(status).json({
      error: decision.error,
      code: decision.code,
      impacto: { negocios },
      destinos,
    });
  }

  const destinoKey = decision.destinoKey;
  if (destinoKey && parsedBody.data?.confirmar !== true) {
    const destino = destinos.find((row) => row.key === destinoKey)!;
    return res.status(409).json({
      error: `Confirme a movimentação de ${negocios} registro(s) para “${destino.label}” e a retirada da etapa.`,
      code: "PIPELINE_STAGE_CONFIRMATION_REQUIRED",
      impacto: { negocios },
      destino: { key: destino.key, label: destino.label },
    });
  }

  let movidos = 0;
  await db.transaction(async (tx) => {
    if (destinoKey) {
      movidos = await moveStageRecords(tx, tenantId, pipeline, stage.key, destinoKey);
    }
    await tx.delete(pipelineStagesTable)
      .where(and(eq(pipelineStagesTable.id, stage.id), eq(pipelineStagesTable.tenantId, tenantId)));
  });

  invalidateStageAccessCache(tenantId);
  await writeConfigurationAudit({
    tenantId,
    action: "excluir",
    entity: "crm_pipeline_stage",
    entityId: stage.id,
    before: stage,
    after: destinoKey ? { destinoKey, movidos } : { movidos: 0 },
    actor: { userId: req.user?.sub ?? null, ip: String(req.headers["x-forwarded-for"] ?? req.ip ?? "") || null },
  });

  return res.json({ success: true, movidos, destinoKey });
});

/** Reordena etapas em uma transação (repetir a mesma lista é idempotente). */
router.post("/tenants/:tenantId/pipeline-stages/reorder", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!hasAccess(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!isAdmin(req, tenantId)) return res.status(403).json({ error: "Apenas administradores podem reordenar etapas." });

  const parsed = z.object({
    pipeline: z.string().trim().min(1),
    ids: z.array(z.string().min(1)).min(1).max(60),
  }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(422).json({ error: parsed.error.message });

  const pipeline = parsePipeline(parsed.data.pipeline);
  const rows = await db
    .select({ id: pipelineStagesTable.id, ordem: pipelineStagesTable.ordem })
    .from(pipelineStagesTable)
    .where(and(eq(pipelineStagesTable.tenantId, tenantId), eq(pipelineStagesTable.pipeline, pipeline)));
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (parsed.data.ids.some((id) => !byId.has(id))) {
    return res.status(422).json({ error: "A ordenação contém etapa de outro tenant ou pipeline." });
  }
  if (parsed.data.ids.length !== rows.length) {
    return res.status(422).json({
      error: "Envie todas as etapas da pipeline para reordenar sem deixar posições ambíguas.",
      code: "PIPELINE_STAGE_REORDER_INCOMPLETE",
    });
  }

  await db.transaction(async (tx) => {
    for (let index = 0; index < parsed.data.ids.length; index += 1) {
      await tx.update(pipelineStagesTable)
        .set({ ordem: index, updatedAt: new Date() })
        .where(and(eq(pipelineStagesTable.id, parsed.data.ids[index]), eq(pipelineStagesTable.tenantId, tenantId)));
    }
  });

  await writeConfigurationAudit({
    tenantId,
    action: "atualizar",
    entity: "crm_pipeline_stage_order",
    after: parsed.data.ids.map((id, index) => ({ id, etapa: byId.get(id), ordem: index })),
    actor: { userId: req.user?.sub ?? null, ip: String(req.headers["x-forwarded-for"] ?? req.ip ?? "") || null },
  });

  return res.json({ success: true, total: parsed.data.ids.length });
});

export default router;

