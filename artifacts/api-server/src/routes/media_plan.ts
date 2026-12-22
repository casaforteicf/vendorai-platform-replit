import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { HOTEL_PHOTOS_REQUIRED, selectHotelLibraryPhotos, tenantUsesHotelPhotos } from "../services/marketing-hotel-media.js";
import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod/v4";
import { db, adCampaignsTable, adPerformanceSnapshotsTable, contentCalendarItemsTable, contentGenerationsTable, dealsTable, leadsTable, mediaPlansTable, type MediaPlanConteudo, type MediaPlanPeriod } from "@workspace/db";
import { generateMediaPlan, MediaPlanError } from "../services/media-plan.js";
import { alignMediaFunctionsInContent, enrichMediaPlanForPeriod } from "../services/media-plan-period.js";
import { MEDIA_FUNCTION_VERSION } from "../services/media-channel-functions.js";
import { ensureCampaignBrandCovers, generateCampaignCover } from "../services/media-plan-campaign-cover.js";
import { planApprovalErrorMessage, planApprovalIssues } from "../lib/media-plan-approval.js";

const router: IRouter = Router();

function canAccess(req: import("express").Request, tenantId: string): boolean {
  return req.user?.platformRole === "super_admin" || req.user?.tenantId === tenantId;
}

const periodDaysSchema = z.number().finite().positive().max(3650);
const flexiblePeriodSchema = z.object({
  inicioEm: z.string().datetime().optional(),
  fimEm: z.string().datetime().nullable().optional(),
  aberto: z.boolean().optional().default(false),
  duracaoValor: z.number().finite().positive().max(3650).optional(),
  duracaoUnidade: z.enum(["horas", "dias"]).optional(),
}).optional();
const budgetSchema = z.object({
  valor: z.number().finite().positive().max(1_000_000_000),
  tipo: z.enum(["total", "diario", "semanal", "mensal"]).default("total"),
  moeda: z.literal("BRL").default("BRL"),
  gestao: z.literal("ia_autonoma").default("ia_autonoma"),
  limiteRigido: z.literal(true).default(true),
}).optional();
const planningConfigSchema = z.object({
  objetivoPrincipal: z.string().trim().max(300).optional().default(""),
  produtoServicoPrioritario: z.string().trim().max(300).optional().default(""),
  publicoPrioritario: z.string().trim().max(500).optional().default(""),
  regiao: z.string().trim().max(250).optional().default(""),
  ofertaPrincipal: z.string().trim().max(500).optional().default(""),
  canaisPreferidos: z.array(z.string().trim().min(1).max(80)).max(15).optional().default([]),
  observacoes: z.string().trim().max(1500).optional().default(""),
});
type PlanningConfig = z.infer<typeof planningConfigSchema>;

const EMPTY_PLANNING_CONFIG: PlanningConfig = {
  objetivoPrincipal: "",
  produtoServicoPrioritario: "",
  publicoPrioritario: "",
  regiao: "",
  ofertaPrincipal: "",
  canaisPreferidos: [],
  observacoes: "",
};

const generateBodySchema = z.object({
  periodoDias: periodDaysSchema.optional().default(30),
  periodo: flexiblePeriodSchema,
  nomeCampanha: z.string().trim().max(200).optional(),
  ofertaCampanha: z.string().trim().max(500).optional(),
  orcamento: budgetSchema,
  configuracao: planningConfigSchema.optional().default(EMPTY_PLANNING_CONFIG),
});

function normalizedChannel(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

function operationalDays(periodoDias: number, periodo?: z.infer<typeof flexiblePeriodSchema>): number {
  if (periodo?.duracaoValor && periodo.duracaoUnidade) {
    return Math.max(1, Math.ceil(periodo.duracaoUnidade === "horas" ? periodo.duracaoValor / 24 : periodo.duracaoValor));
  }
  if (periodo?.inicioEm && periodo.fimEm) {
    const start = Date.parse(periodo.inicioEm);
    const end = Date.parse(periodo.fimEm);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      return Math.max(1, Math.ceil((end - start) / 86_400_000));
    }
  }
  return Math.max(1, Math.ceil(periodoDias));
}

function normalizedPeriod(periodo?: z.infer<typeof flexiblePeriodSchema>): MediaPlanPeriod | undefined {
  if (!periodo) return undefined;
  return {
    inicioEm: periodo.inicioEm,
    fimEm: periodo.aberto ? null : periodo.fimEm,
    aberto: Boolean(periodo.aberto),
    duracaoValor: periodo.duracaoValor,
    duracaoUnidade: periodo.duracaoUnidade,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function snapshotValue(snapshot: string, label: string): string {
  const prefix = `${label}:`;
  const line = snapshot.split(/\r?\n/).find((item) => item.trim().startsWith(prefix));
  return line ? line.trim().slice(prefix.length).trim() : "";
}

function derivePlanningContext(contextoUsado: unknown): PlanningConfig {
  const context = asRecord(contextoUsado);
  const snapshot = typeof context.profileSnapshot === "string" ? context.profileSnapshot : "";
  const business = snapshotValue(snapshot, "Negócio");
  const segment = snapshotValue(snapshot, "Segmento");
  const audience = snapshotValue(snapshot, "Público-alvo");
  const region = snapshotValue(snapshot, "Localização");
  const productList = snapshotValue(snapshot, "Produtos/serviços");
  const firstProduct = productList.split(",").map((item) => item.trim()).find(Boolean) ?? "";
  const product = firstProduct || segment;

  return {
    ...EMPTY_PLANNING_CONFIG,
    produtoServicoPrioritario: product,
    publicoPrioritario: audience || (segment ? `Pessoas interessadas em ${segment}` : ""),
    regiao: region,
    ofertaPrincipal: business ? `Falar com ${business}` : "",
  };
}

function readSavedPlanningConfig(contextoUsado: unknown): PlanningConfig {
  const context = asRecord(contextoUsado);
  const parsed = planningConfigSchema.safeParse(context.configuracaoPlanejamento ?? {});
  return parsed.success ? parsed.data : EMPTY_PLANNING_CONFIG;
}

function isGenericCampaignValue(value: string | undefined, kind: "product" | "audience" | "offer"): boolean {
  if (!value?.trim()) return true;
  const normalized = normalizedChannel(value);
  if (kind === "product") {
    return normalized.includes("produto ou servico prioritario") || normalized === "oferta principal" || normalized.includes("oferta prioritaria do negocio");
  }
  if (kind === "audience") {
    return normalized.includes("publico prioritario definido") || normalized.includes("publico prioritario do negocio");
  }
  return normalized.includes("oferta ou proximo passo")
    || normalized.includes("proximo passo comercial claro")
    || normalized.includes("proximo passo comercial definido");
}

function groundCampaignPlaceholders(conteudo: MediaPlanConteudo, contextoUsado: unknown): MediaPlanConteudo {
  if (!conteudo.campanhas?.length) return conteudo;
  const derived = derivePlanningContext(contextoUsado);
  const campanhas = conteudo.campanhas.map((campaign) => ({
    ...campaign,
    produtoServico: isGenericCampaignValue(campaign.produtoServico, "product") && derived.produtoServicoPrioritario
      ? derived.produtoServicoPrioritario
      : campaign.produtoServico,
    publico: isGenericCampaignValue(campaign.publico, "audience") && derived.publicoPrioritario
      ? derived.publicoPrioritario
      : campaign.publico,
    regiao: campaign.regiao || derived.regiao || undefined,
    oferta: isGenericCampaignValue(campaign.oferta, "offer") && derived.ofertaPrincipal
      ? derived.ofertaPrincipal
      : campaign.oferta,
  }));
  return alignMediaFunctionsInContent({ ...conteudo, campanhas });
}

function groundAndApplySavedConfig(conteudo: MediaPlanConteudo, contextoUsado: unknown): MediaPlanConteudo {
  const grounded = groundCampaignPlaceholders(conteudo, contextoUsado);
  return applyPlanningConfigurationToCampaigns(grounded, readSavedPlanningConfig(contextoUsado));
}

function planningConfigLines(config: PlanningConfig): string[] {
  return [
    config.objetivoPrincipal && `Objetivo principal do período: ${config.objetivoPrincipal}`,
    config.produtoServicoPrioritario && `Produto/serviço prioritário: ${config.produtoServicoPrioritario}`,
    config.publicoPrioritario && `Público prioritário: ${config.publicoPrioritario}`,
    config.regiao && `Região/área de atuação: ${config.regiao}`,
    config.ofertaPrincipal && `Oferta/CTA principal: ${config.ofertaPrincipal}`,
    config.canaisPreferidos.length > 0 && `Canais que o usuário pediu para priorizar: ${config.canaisPreferidos.join(", ")}`,
    config.observacoes && `Orientações e restrições adicionais: ${config.observacoes}`,
  ].filter((value): value is string => Boolean(value));
}

function applyPlanningConfigurationToBase(
  conteudo: MediaPlanConteudo,
  config: PlanningConfig,
): MediaPlanConteudo {
  const directions = planningConfigLines(config);
  if (directions.length === 0) return conteudo;

  const existingByChannel = new Map(
    (conteudo.canais ?? []).map((channel) => [normalizedChannel(channel.canal), channel] as const),
  );
  const preferred = config.canaisPreferidos.map((canal) => {
    const existing = existingByChannel.get(normalizedChannel(canal));
    if (existing) return { ...existing, prioridade: "alta" as const };
    return {
      canal,
      prioridade: "alta" as const,
      motivo: "Canal priorizado manualmente na configuração deste planejamento.",
      tiposCampanhaSugeridos: [],
      percentualOrcamento: 0,
    };
  });
  const preferredKeys = new Set(preferred.map((channel) => normalizedChannel(channel.canal)));
  const remaining = (conteudo.canais ?? []).filter((channel) => !preferredKeys.has(normalizedChannel(channel.canal)));

  return {
    ...conteudo,
    diagnostico: `${conteudo.diagnostico}\n\nDiretrizes definidas pelo usuário para este ciclo: ${directions.join(" | ")}`,
    canais: [...preferred, ...remaining],
  };
}

function applyPlanningConfigurationToCampaigns(
  conteudo: MediaPlanConteudo,
  config: PlanningConfig,
): MediaPlanConteudo {
  if (!conteudo.campanhas?.length) return conteudo;

  const campanhas = conteudo.campanhas.map((campaign) => ({
    ...campaign,
    produtoServico: config.produtoServicoPrioritario || campaign.produtoServico,
    publico: config.publicoPrioritario || campaign.publico,
    regiao: config.regiao || campaign.regiao,
    oferta: config.ofertaPrincipal || conteudo.ofertaCampanha || campaign.oferta,
    metaPrincipal: config.objetivoPrincipal
      ? `${config.objetivoPrincipal} · ${campaign.metaPrincipal}`
      : campaign.metaPrincipal,
  }));

  return alignMediaFunctionsInContent({ ...conteudo, campanhas });
}

function hasRequiredMultichannelCoverage(conteudo: MediaPlanConteudo): boolean {
  const campaigns = conteudo.campanhas ?? [];
  if (campaigns.length === 0) return false;
  const channels = new Set(campaigns.flatMap((campaign) => campaign.canais.map((channel) => normalizedChannel(channel.canal))));
  const values = Array.from(channels);
  const hasIntent = values.some((channel) => channel.includes("google") || channel.includes("search") || channel.includes("pesquisa"));
  const hasPaidSocial = values.some((channel) => channel.includes("meta ads") || channel.includes("facebook ads"));
  const hasDirect = values.some((channel) => channel.includes("whatsapp") || channel.includes("email") || channel.includes("e-mail"));
  const hasOwnedOrOrganic = values.some((channel) => channel.includes("instagram") || channel.includes("landing") || channel.includes("site") || channel.includes("blog") || channel.includes("seo"));
  return channels.size >= 4 && hasIntent && hasPaidSocial && hasDirect && hasOwnedOrOrganic;
}

router.post("/tenants/:tenantId/media-plan/gerar", async (req, res) => {
  const tenantId = resolveRouteTenant(req, "platform-admin");
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!canAccess(req, tenantId)) {
    res.status(403).json({ error: "Access denied to this tenant" });
    return;
  }
  const parsed = generateBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.message });
    return;
  }
  try {
    const { plan } = await generateMediaPlan(tenantId, req.user?.sub ?? null);
    const diasOperacionais = operationalDays(parsed.data.periodoDias, parsed.data.periodo);
    const configuredBase = applyPlanningConfigurationToBase(plan.conteudo, parsed.data.configuracao);
    const conteudoBase: MediaPlanConteudo = {
      ...configuredBase,
      periodoDias: diasOperacionais,
      periodo: normalizedPeriod(parsed.data.periodo),
      nomeCampanha: parsed.data.nomeCampanha,
      ofertaCampanha: parsed.data.ofertaCampanha,
      orcamento: parsed.data.orcamento,
    };
    const enriched = await enrichMediaPlanForPeriod(tenantId, conteudoBase, diasOperacionais);
    const grounded = groundCampaignPlaceholders(enriched, plan.contextoUsado);
    const conteudo = applyPlanningConfigurationToCampaigns(grounded, parsed.data.configuracao);
    const contextoUsado = {
      ...(plan.contextoUsado ?? {}),
      configuracaoPlanejamento: parsed.data.configuracao,
      configuracaoDerivada: derivePlanningContext(plan.contextoUsado),
      configuracaoResumo: planningConfigLines(parsed.data.configuracao),
      periodoPlanejamento: conteudo.periodo ?? { duracaoValor: diasOperacionais, duracaoUnidade: "dias" },
      orcamentoPlanejamento: conteudo.orcamento ?? null,
    };
    const [updated] = await db
      .update(mediaPlansTable)
      .set({ conteudo, contextoUsado })
      .where(eq(mediaPlansTable.id, plan.id))
      .returning();
    res.status(201).json(updated ?? { ...plan, conteudo, contextoUsado });
  } catch (err) {
    if (err instanceof MediaPlanError) {
      res.status(422).json({ error: err.message });
      return;
    }
    req.log.error({ err, tenantId }, "media-plan: falha ao gerar plano");
    res.status(500).json({ error: "Falha ao gerar o plano de mídia. Tente novamente." });
  }
});

/**
 * Atribuição comercial por campanha do Plano de Mídia.
 *
 * Fontes: leads com anúncio vinculado (ad_campaigns.segmentacao.marketingContext
 * .campaignId) ou com origin_campaign_id gravado na captura; negócios ganhos
 * via deals.lead_id. Nenhuma tabela nova: a atribuição é uma leitura do CRM.
 */
/**
 * Importação de leads do Google (Lead Form / planilha exportada).
 *
 * O Google não tem push equivalente ao `leadgen` da Meta; o caminho barato é
 * colar/exportar a planilha. Deduplica por telefone/e-mail, igual ao webhook,
 * e grava a atribuição de origem para o painel.
 */
router.post("/tenants/:tenantId/marketing/leads/import-google", async (req, res) => {
  const tenantId = resolveRouteTenant(req, "platform-admin");
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!canAccess(req, tenantId)) {
    res.status(403).json({ error: "Access denied to this tenant" });
    return;
  }

  const parsed = z.object({
    csv: z.string().max(400_000).optional(),
    linhas: z.array(z.object({
      nome: z.string().max(160).optional(),
      telefone: z.string().max(40).optional(),
      email: z.string().max(160).optional(),
      campanha: z.string().max(120).optional(),
      data: z.string().max(40).optional(),
    })).max(2000).optional(),
    campanhaPadrao: z.string().max(120).optional(),
  }).safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ error: "Dados inválidos para importação." });
    return;
  }

  // CSV: primeira linha de cabeçalho é opcional; aceita vírgula ou ponto e vírgula.
  const linhasDaPlanilha = parsed.data.linhas ?? (() => {
    const texto = String(parsed.data.csv ?? "").trim();
    if (!texto) return [];
    const linhas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!linhas.length) return [];
    const separador = linhas[0].includes(";") ? ";" : ",";
    const primeira = linhas[0].toLowerCase();
    const temCabecalho = /nome|name|telefone|phone|e-?mail/.test(primeira);
    return (temCabecalho ? linhas.slice(1) : linhas).map((linha) => {
      const [nome, telefone, email, campanha, data] = linha.split(separador).map((v) => v.replace(/^"|"$/g, "").trim());
      return { nome, telefone, email, campanha, data };
    });
  })();

  if (!linhasDaPlanilha.length) {
    res.status(422).json({ error: "Nenhuma linha para importar." });
    return;
  }

  const [plano] = await db
    .select({ conteudo: mediaPlansTable.conteudo })
    .from(mediaPlansTable)
    .where(eq(mediaPlansTable.tenantId, tenantId))
    .orderBy(desc(mediaPlansTable.createdAt))
    .limit(1);
  const campanhas = Array.isArray((plano?.conteudo as { campanhas?: unknown[] } | null)?.campanhas)
    ? ((plano?.conteudo as { campanhas: Array<Record<string, unknown>> }).campanhas ?? [])
    : [];

  let importados = 0;
  let duplicados = 0;
  let invalidos = 0;

  for (const linha of linhasDaPlanilha) {
    const telefone = (linha.telefone ?? "").replace(/[^\d+]/g, "") || null;
    const email = (linha.email ?? "").toLowerCase().trim() || null;
    const nome = (linha.nome ?? "").trim();
    if (!nome && !telefone && !email) { invalidos += 1; continue; }

    let existente: { id: string } | undefined;
    if (telefone) {
      [existente] = await db.select({ id: leadsTable.id }).from(leadsTable)
        .where(and(eq(leadsTable.tenantId, tenantId), eq(leadsTable.telefone, telefone))).limit(1);
    }
    if (!existente && email) {
      [existente] = await db.select({ id: leadsTable.id }).from(leadsTable)
        .where(and(eq(leadsTable.tenantId, tenantId), eq(leadsTable.email, email))).limit(1);
    }
    if (existente) { duplicados += 1; continue; }

    const nomeCampanha = (linha.campanha ?? parsed.data.campanhaPadrao ?? "").trim().toLowerCase();
    const campanha = campanhas.find((c) => String(c["nome"] ?? "").trim().toLowerCase() === nomeCampanha);

    await db.insert(leadsTable).values({
      tenantId,
      nome: nome || `Lead Google ${telefone ?? email}`,
      telefone,
      email,
      status: "novo",
      source: "google_lead_form",
      originSource: "google_lead_form",
      originCampaignId: campanha && typeof campanha["id"] === "string" ? campanha["id"] : (nomeCampanha || null),
      originCapturedAt: linha.data ? new Date(linha.data) : new Date(),
    });
    importados += 1;
  }

  res.json({ importados, duplicados, invalidos, total: linhasDaPlanilha.length });
});

router.get("/tenants/:tenantId/marketing/attribution", async (req, res) => {
  const tenantId = resolveRouteTenant(req, "platform-admin");
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!canAccess(req, tenantId)) return res.status(403).json({ error: "Forbidden" });

  const [plan] = await db
    .select({ id: mediaPlansTable.id, conteudo: mediaPlansTable.conteudo })
    .from(mediaPlansTable)
    .where(eq(mediaPlansTable.tenantId, tenantId))
    .orderBy(desc(mediaPlansTable.createdAt))
    .limit(1);

  const campaigns = Array.isArray((plan?.conteudo as { campanhas?: unknown[] } | null)?.campanhas)
    ? ((plan?.conteudo as { campanhas: Array<{ id: string; nome: string }> }).campanhas ?? [])
    : [];

  const rows = await db
    .select({
      campaignId: sql<string>`coalesce(${adCampaignsTable.segmentacao}->'marketingContext'->>'campaignId', ${leadsTable.originCampaignId})`,
      leads: sql<number>`count(distinct ${leadsTable.id})`,
      won: sql<number>`count(distinct ${dealsTable.id}) filter (where ${dealsTable.etapa} = 'ganho')`,
      revenue: sql<string>`coalesce(sum(${dealsTable.valor}) filter (where ${dealsTable.etapa} = 'ganho'), 0)`,
    })
    .from(leadsTable)
    .leftJoin(adCampaignsTable, and(
      eq(adCampaignsTable.id, leadsTable.adCampaignId),
      eq(adCampaignsTable.tenantId, leadsTable.tenantId),
    ))
    .leftJoin(dealsTable, and(
      eq(dealsTable.leadId, leadsTable.id),
      eq(dealsTable.tenantId, leadsTable.tenantId),
    ))
    .where(and(
      eq(leadsTable.tenantId, tenantId),
      or(isNotNull(leadsTable.adCampaignId), isNotNull(leadsTable.originCampaignId)),
    ))
    .groupBy(sql`1`);

  const costs = await db
    .select({
      campaignId: sql<string>`${adCampaignsTable.segmentacao}->'marketingContext'->>'campaignId'`,
      cost: sql<string>`coalesce(sum(${adPerformanceSnapshotsTable.custo}), 0)`,
    })
    .from(adCampaignsTable)
    .leftJoin(adPerformanceSnapshotsTable, eq(adPerformanceSnapshotsTable.campaignId, adCampaignsTable.id))
    .where(and(
      eq(adCampaignsTable.tenantId, tenantId),
      isNotNull(sql`${adCampaignsTable.segmentacao}->'marketingContext'->>'campaignId'`),
    ))
    .groupBy(sql`1`);

  const costByCampaign = new Map(costs.map((row) => [row.campaignId, Number(row.cost ?? 0)]));
  const names = new Map(campaigns.map((campaign) => [campaign.id, campaign.nome]));

  const attributed = rows
    .filter((row) => Boolean(row.campaignId))
    .map((row) => {
      const leads = Number(row.leads ?? 0);
      const won = Number(row.won ?? 0);
      const revenue = Number(row.revenue ?? 0);
      const cost = costByCampaign.get(row.campaignId) ?? 0;
      return {
        campaignId: row.campaignId,
        campaignName: names.get(row.campaignId) ?? row.campaignId,
        leads,
        won,
        revenue,
        cost,
        cpl: cost > 0 && leads > 0 ? Number((cost / leads).toFixed(2)) : null,
        roas: cost > 0 ? Number((revenue / cost).toFixed(2)) : null,
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.leads - a.leads);

  return res.json({
    mediaPlanId: plan?.id ?? null,
    campaigns: attributed,
    hasLinkedCampaigns: campaigns.length > 0,
    note: attributed.length === 0
      ? "Nenhum lead ainda está vinculado a uma campanha do plano. A atribuição aparece quando um lead chega por anúncio/LP com campanha identificada."
      : null,
  });
});

router.get("/tenants/:tenantId/media-plan", async (req, res) => {
  const tenantId = resolveRouteTenant(req, "platform-admin");
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!canAccess(req, tenantId)) {
    res.status(403).json({ error: "Access denied to this tenant" });
    return;
  }
  const [latest] = await db
    .select()
    .from(mediaPlansTable)
    .where(eq(mediaPlansTable.tenantId, tenantId))
    .orderBy(desc(mediaPlansTable.createdAt))
    .limit(1);

  if (!latest) {
    res.json(null);
    return;
  }

  if ((latest.conteudo.campanhas?.length ?? 0) > 0) {
    const conteudo = groundAndApplySavedConfig(latest.conteudo, latest.contextoUsado);
    const changed = conteudo.versaoFuncoesMidia !== latest.conteudo.versaoFuncoesMidia
      || JSON.stringify(conteudo) !== JSON.stringify(latest.conteudo);
    if (changed || latest.conteudo.versaoFuncoesMidia !== MEDIA_FUNCTION_VERSION) {
      const [updated] = await db
        .update(mediaPlansTable)
        .set({ conteudo })
        .where(eq(mediaPlansTable.id, latest.id))
        .returning();
      res.json(updated ?? { ...latest, conteudo });
      return;
    }
  }

  res.json(latest);
});

const completeBodySchema = z.object({
  periodoDias: periodDaysSchema.optional(),
});

router.post("/tenants/:tenantId/media-plan/:planId/completar", async (req, res) => {
  const tenantId = resolveRouteTenant(req, "platform-admin");
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!canAccess(req, tenantId)) {
    res.status(403).json({ error: "Access denied to this tenant" });
    return;
  }
  const parsed = completeBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(mediaPlansTable)
    .where(eq(mediaPlansTable.id, String(req.params.planId)))
    .limit(1);
  if (!existing || existing.tenantId !== tenantId) {
    res.status(404).json({ error: "Plano de mídia não encontrado" });
    return;
  }

  try {
    if (hasRequiredMultichannelCoverage(existing.conteudo)) {
      const conteudo = groundAndApplySavedConfig(existing.conteudo, existing.contextoUsado);
      const changed = JSON.stringify(conteudo) !== JSON.stringify(existing.conteudo)
        || existing.conteudo.versaoFuncoesMidia !== MEDIA_FUNCTION_VERSION;
      if (!changed) {
        res.json(existing);
        return;
      }
      const [updated] = await db
        .update(mediaPlansTable)
        .set({ conteudo })
        .where(eq(mediaPlansTable.id, existing.id))
        .returning();
      res.json(updated ?? { ...existing, conteudo });
      return;
    }

    const periodoDias = parsed.data.periodoDias ?? existing.conteudo.periodoDias ?? 30;
    const enriched = await enrichMediaPlanForPeriod(tenantId, existing.conteudo, periodoDias);
    const conteudo = groundAndApplySavedConfig(enriched, existing.contextoUsado);
    const [updated] = await db
      .update(mediaPlansTable)
      .set({ conteudo })
      .where(eq(mediaPlansTable.id, existing.id))
      .returning();
    res.json(updated ?? { ...existing, conteudo });
  } catch (err) {
    req.log.error({ err, tenantId, planId: existing.id }, "media-plan: falha ao completar plano legado/incompleto");
    res.status(500).json({ error: "Não foi possível completar este planejamento. Tente novamente." });
  }
});

const patchBodySchema = z.object({
  patch: z.record(z.string(), z.unknown()).optional(),
  aprovar: z.boolean().optional(),
});

router.patch("/tenants/:tenantId/media-plan/:planId", async (req, res) => {
  const tenantId = resolveRouteTenant(req, "platform-admin");
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!canAccess(req, tenantId)) {
    res.status(403).json({ error: "Access denied to this tenant" });
    return;
  }
  const parsed = patchBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.message });
    return;
  }
  const [existing] = await db
    .select()
    .from(mediaPlansTable)
    .where(eq(mediaPlansTable.id, String(req.params.planId)))
    .limit(1);
  if (!existing || existing.tenantId !== tenantId) {
    res.status(404).json({ error: "Plano de mídia não encontrado" });
    return;
  }

  let nextConteudo = {
    ...existing.conteudo,
    ...(parsed.data.patch ?? {}),
  } as MediaPlanConteudo;
  nextConteudo = alignMediaFunctionsInContent(nextConteudo);

  if (parsed.data.aprovar === true) {
    // Aprovação não exige mais quatro famílias fixas de canal: exige campanha
    // com canal e material previsto, e devolve exatamente o que falta.
    const approvalIssues = planApprovalIssues(nextConteudo);
    if (approvalIssues.length > 0) {
      res.status(422).json({
        error: planApprovalErrorMessage(approvalIssues),
        issues: approvalIssues,
      });
      return;
    }
    // Campanha aprovada não nasce sem identidade visual: a capa da marca é
    // gerada aqui (cor + logo do tenant, sem custo de IA). A capa por IA segue
    // como upgrade de um clique.
    if (nextConteudo.campanhas?.length) {
      nextConteudo.campanhas = await ensureCampaignBrandCovers({
        tenantId,
        campaigns: nextConteudo.campanhas,
      });
    }
    nextConteudo.statusPlanejamento = "aprovado";
    nextConteudo.aprovadoEm = new Date().toISOString();
    nextConteudo.versaoPlanejamento = Math.max(1, nextConteudo.versaoPlanejamento ?? 1);
  } else if (parsed.data.patch && nextConteudo.statusPlanejamento === "aprovado") {
    nextConteudo.statusPlanejamento = "em_revisao";
    nextConteudo.aprovadoEm = null;
    nextConteudo.versaoPlanejamento = (nextConteudo.versaoPlanejamento ?? 1) + 1;
  }

  const [updated] = await db
    .update(mediaPlansTable)
    .set({ conteudo: nextConteudo })
    .where(eq(mediaPlansTable.id, existing.id))
    .returning();

  if (parsed.data.aprovar === true) {
    await db
      .update(contentCalendarItemsTable)
      .set({ status: "aprovado", updatedAt: new Date() })
      .where(
        and(
          eq(contentCalendarItemsTable.tenantId, tenantId),
          eq(contentCalendarItemsTable.mediaPlanId, existing.id),
          eq(contentCalendarItemsTable.status, "planejado"),
        ),
      );
  }

  res.json(updated);
});

const campaignCoverBodySchema = z.object({
  instrucao: z.string().trim().max(400).optional(),
}).optional();

/**
 * Gera a capa da campanha com IA a partir do briefing real (produto, público,
 * oferta, mensagem). Antes a campanha aprovada abria com a capa vazia e exigia
 * upload manual. A imagem é registrada na Biblioteca de Mídias do tenant.
 */
router.post("/tenants/:tenantId/media-plan/:planId/campaigns/:campaignId/cover", async (req, res) => {
  const tenantId = resolveRouteTenant(req, "platform-admin");
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const planId = String(req.params.planId);
  const campaignId = String(req.params.campaignId);
  if (!canAccess(req, tenantId)) {
    res.status(403).json({ error: "Access denied to this tenant" });
    return;
  }
  const parsed = campaignCoverBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.message });
    return;
  }
  const [existing] = await db
    .select()
    .from(mediaPlansTable)
    .where(eq(mediaPlansTable.id, planId))
    .limit(1);
  if (!existing || existing.tenantId !== tenantId) {
    res.status(404).json({ error: "Plano de mídia não encontrado" });
    return;
  }
  const conteudo = existing.conteudo as MediaPlanConteudo;
  const campanhas = conteudo.campanhas ?? [];
  const campaign = campanhas.find((item) => item.id === campaignId);
  if (!campaign) {
    res.status(404).json({ error: "Campanha não encontrada neste planejamento" });
    return;
  }

  try {
    const hotelPhotosOnly = await tenantUsesHotelPhotos(tenantId);
    const cover = hotelPhotosOnly
      ? { coverUrl: (await selectHotelLibraryPhotos(tenantId, `${campaign.nome} ${campaign.produtoServico} ${campaign.mensagemCentral}`, 1))[0] }
      : await generateCampaignCover({
        tenantId,
        planId,
        campaign,
        extraDirection: parsed.data?.instrucao ?? null,
      });
    if (!cover.coverUrl) {
      res.status(422).json({ error: HOTEL_PHOTOS_REQUIRED });
      return;
    }
    const nextCampanhas = campanhas.map((item) => item.id === campaignId ? { ...item, coverUrl: cover.coverUrl } : item);
    let nextConteudo: MediaPlanConteudo = { ...conteudo, campanhas: nextCampanhas };
    if (nextConteudo.statusPlanejamento === "aprovado") {
      nextConteudo = {
        ...nextConteudo,
        statusPlanejamento: "em_revisao",
        aprovadoEm: null,
        versaoPlanejamento: (conteudo.versaoPlanejamento ?? 1) + 1,
      };
    }
    const [updated] = await db
      .update(mediaPlansTable)
      .set({ conteudo: nextConteudo })
      .where(eq(mediaPlansTable.id, existing.id))
      .returning();
    res.json({ ...updated, coverSource: hotelPhotosOnly ? "library" : "generated" });
  } catch (error) {
    req.log.error({ err: error, tenantId, planId, campaignId }, "media-plan: falha ao gerar capa da campanha por IA");
    res.status(502).json({ error: error instanceof Error ? error.message : "Não foi possível gerar a capa agora." });
  }
});

/**
 * DELETE /tenants/:tenantId/media-plan/:planId/campaigns/:campaignId
 *
 * Exclui uma campanha do planejamento: remove a campanha do JSON do plano,
 * apaga as ações do calendário que pertencem a ela e as gerações vinculadas.
 * O plano em si continua existindo (com as outras campanhas) e volta para
 * "em_revisao" se estava aprovado — excluir campanha é edição de planejamento.
 */
router.delete("/tenants/:tenantId/media-plan/:planId/campaigns/:campaignId", async (req, res) => {
  const tenantId = resolveRouteTenant(req, "platform-admin");
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const planId = String(req.params.planId);
  const campaignId = String(req.params.campaignId);
  if (!canAccess(req, tenantId)) {
    res.status(403).json({ error: "Access denied to this tenant" });
    return;
  }

  const [existing] = await db
    .select()
    .from(mediaPlansTable)
    .where(and(eq(mediaPlansTable.id, planId), eq(mediaPlansTable.tenantId, tenantId)))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Plano de mídia não encontrado" });
    return;
  }

  const conteudo = existing.conteudo as MediaPlanConteudo;
  const campanhas = conteudo.campanhas ?? [];
  const campaign = campanhas.find((item) => item.id === campaignId);
  if (!campaign) {
    res.status(404).json({ error: "Campanha não encontrada neste planejamento" });
    return;
  }

  // As ações do calendário pertencem à campanha pelo prefixo do pilar:
  // "<nome da campanha> · <pilar>".
  const prefixo = `${campaign.nome} · `;
  const itens = await db
    .select({ id: contentCalendarItemsTable.id, contentGenerationId: contentCalendarItemsTable.contentGenerationId })
    .from(contentCalendarItemsTable)
    .where(and(
      eq(contentCalendarItemsTable.tenantId, tenantId),
      eq(contentCalendarItemsTable.mediaPlanId, existing.id),
      sql`(${contentCalendarItemsTable.pilar} = ${campaign.nome} OR ${contentCalendarItemsTable.pilar} LIKE ${`${prefixo}%`})`,
    ));

  const generationIds = itens
    .map((item) => item.contentGenerationId)
    .filter((id): id is string => Boolean(id) && !String(id).startsWith("producing:"));

  if (generationIds.length > 0) {
    await db
      .delete(contentGenerationsTable)
      .where(and(eq(contentGenerationsTable.tenantId, tenantId), inArray(contentGenerationsTable.id, generationIds)));
  }
  let acoesExcluidas = 0;
  if (itens.length > 0) {
    const removidos = await db
      .delete(contentCalendarItemsTable)
      .where(and(
        eq(contentCalendarItemsTable.tenantId, tenantId),
        inArray(contentCalendarItemsTable.id, itens.map((item) => item.id)),
      ))
      .returning({ id: contentCalendarItemsTable.id });
    acoesExcluidas = removidos.length;
  }

  let nextConteudo: MediaPlanConteudo = {
    ...conteudo,
    campanhas: campanhas.filter((item) => item.id !== campaignId),
  };
  if (nextConteudo.statusPlanejamento === "aprovado") {
    nextConteudo = {
      ...nextConteudo,
      statusPlanejamento: "em_revisao",
      aprovadoEm: null,
      versaoPlanejamento: (conteudo.versaoPlanejamento ?? 1) + 1,
    };
  }

  await db
    .update(mediaPlansTable)
    .set({ conteudo: nextConteudo })
    .where(eq(mediaPlansTable.id, existing.id));

  req.log?.warn(
    { tenantId, planId, campaignId, campaign: campaign.nome, acoesExcluidas, geracoesExcluidas: generationIds.length },
    "media-plan: campanha excluida",
  );

  res.json({
    success: true,
    campaign: { id: campaign.id, nome: campaign.nome },
    acoesExcluidas,
    geracoesExcluidas: generationIds.length,
    campanhasRestantes: (nextConteudo.campanhas ?? []).length,
    statusPlanejamento: nextConteudo.statusPlanejamento,
  });
});

router.get("/tenants/:tenantId/media-plan/historico", async (req, res) => {
  const tenantId = resolveRouteTenant(req, "platform-admin");
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!canAccess(req, tenantId)) {
    res.status(403).json({ error: "Access denied to this tenant" });
    return;
  }
  const rows = await db
    .select({ id: mediaPlansTable.id, createdAt: mediaPlansTable.createdAt, conteudo: mediaPlansTable.conteudo })
    .from(mediaPlansTable)
    .where(eq(mediaPlansTable.tenantId, tenantId))
    .orderBy(desc(mediaPlansTable.createdAt))
    .limit(20);
  res.json(rows.map((row) => ({
    id: row.id,
    createdAt: row.createdAt,
    periodoDias: row.conteudo.periodoDias ?? 30,
    periodo: row.conteudo.periodo ?? null,
    orcamento: row.conteudo.orcamento ?? null,
    campanhas: row.conteudo.campanhas?.length ?? 0,
    statusPlanejamento: row.conteudo.statusPlanejamento ?? "gerado",
  })));
});

export default router;
