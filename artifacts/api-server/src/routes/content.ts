import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  db,
  contentGenerationsTable,
  contentStudioUploadsTable,
  contentLibraryTable,
  mediaAssetsTable,
  mediaProjectsTable,
  agentConfigsTable,
  businessProfilesTable,
  produtosCatalogoTable,
  varejoProdutoTable,
  supermercadoProdutoTable,
  insumosTable,
  subscriptionsTable,
  tenantsTable,
  mediaPlansTable,
  contentCalendarItemsTable,
} from "@workspace/db";
import {
  generateFeedContent,
  generateStoriesContent,
  generateReelsScript,
  generateLinkedInContent,
  generateYouTubeScript,
  generateImagesForContent,
  generateImagesWithReference,
  generateContentStrategy,
  describeImage,
  improveVariationText,
} from "../lib/content-generation.js";
import { InstagramApiError, listRecentMedia } from "../lib/instagram-publish.js";
import { buildReferencePatternsPromptBlock } from "../services/content-reference-creators.js";
import { publishContentGenerationToInstagram, getPublishingCredentials, SocialPublicationError } from "../services/contentSocialPublisher.js";
import { buildOwnPerformancePromptBlock } from "../services/content-performance.js";
import { resolveContentContext } from "../services/contentContextLibrary.js";
import { resolveTenantCreativePlan } from "../services/creativeDesignBridge.js";
import { campaignNameFromPilar, normalizeLabel as normalizeMediaPlanLabel } from "@workspace/vendor-brain/media-plan-execution";
import type { ChannelId } from "@workspace/vendor-brain/platform-foundation";
import { applyBrandFrame, generateHighlightCover } from "../services/brandFrame.js";
import { renderMarketingCreative } from "../services/marketingCreativeFrame.js";
import {
  VARIATION_TEXT_FIELDS,
  applyVariationTextPatch,
  type VariationTextPatch,
} from "../lib/content-material.js";
import { captureGeneratedMedia } from "../services/media-library.js";
import { generateMarketingCopy } from "../services/marketingCopyGenerator.js";
import { applyBrandToGeneration } from "../services/marketingBrandApplication.js";
import { HOTEL_PHOTOS_REQUIRED, selectHotelLibraryPhotos, tenantUsesHotelPhotos } from "../services/marketing-hotel-media.js";
import { ObjectStorageService } from "../lib/objectStorage.js";
import { gerarCriativoSearch } from "../lib/adContentGenerator.js";
import { normalizeSearchAdDraft } from "../lib/search-ad-draft.js";
import {
  normalizeInstagramCoverSource,
  renderInstagramProfileCover,
} from "../services/instagram-cover.js";

const router: IRouter = Router();

const PLAN_LIMITS: Record<string, number> = {
  starter: 20,
  growth: 150,
  enterprise: 200,
};

const generateBodySchema = z.object({
  type: z.enum(["feed", "stories", "reels", "linkedin", "youtube", "tiktok", "search_ad"]),
  theme: z.string().min(3, "Descreva o tema (mín. 3 caracteres)"),
  productId: z.string().optional().nullable(),
  productSource: z.enum(["catalog", "varejo", "supermercado", "insumo"]).optional().default("catalog"),
  variations: z.coerce.number().int().min(1).max(3).default(1),
  imageCount: z.coerce.number().int().min(1).max(10).default(2),
  imageUrls: z.array(z.string()).optional().default([]),
  contentFormat: z.enum(["feed_square", "feed_portrait", "stories", "reels"]).optional().nullable(),
  aspectRatio: z.string().optional().nullable(),
  // Fotos do cliente marcadas como "Material" — vão direto como imageUrls do carrossel
  postMaterialUrls: z.array(z.string()).optional().default([]),
  // Campos estratégicos — Passo 2
  customerPain: z.string().optional().nullable(),
  postObjective: z.string().optional().nullable(),
  voiceTone: z.string().optional().nullable(),
  desiredCta: z.string().optional().nullable(),
});

type ValidatedPlannerContext = {
  mediaPlanId: string;
  campaignId: string;
  calendarItemId: string;
  canal: string;
  tipo: string;
  temaSugerido: string;
  campaign: {
    id: string;
    nome: string;
    objetivo: string;
    produtoServico: string;
    publico: string;
    regiao?: string | null;
    oferta: string;
    mensagemCentral: string;
    kpiPrincipal?: string | null;
  };
};

const CREATIVE_CHANNEL_BY_CANAL: Array<[RegExp, ChannelId]> = [
  [/instagram/, "instagram"],
  [/facebook|meta ads|meta\b/, "meta"],
  [/google|search|pmax|performance/, "google-search"],
  [/whatsapp/, "whatsapp"],
  [/e-?mail/, "email"],
  [/linkedin/, "linkedin"],
  [/tiktok/, "tiktok"],
  [/youtube/, "youtube"],
];

function creativeChannelForCanal(canal: string | null | undefined): ChannelId | null {
  const value = normalizeMediaPlanLabel(canal ?? "");
  if (!value) return null;
  return CREATIVE_CHANNEL_BY_CANAL.find(([pattern]) => pattern.test(value))?.[1] ?? null;
}

async function resolveValidatedPlannerContext(input: {
  tenantId: string;
  mediaPlanId: string;
  campaignId: string;
  calendarItemId: string;
}): Promise<ValidatedPlannerContext | null> {
  const [[plan], [calendarItem]] = await Promise.all([
    db
      .select({ id: mediaPlansTable.id, tenantId: mediaPlansTable.tenantId, conteudo: mediaPlansTable.conteudo })
      .from(mediaPlansTable)
      .where(and(eq(mediaPlansTable.id, input.mediaPlanId), eq(mediaPlansTable.tenantId, input.tenantId)))
      .limit(1),
    db
      .select({
        tenantId: contentCalendarItemsTable.tenantId,
        mediaPlanId: contentCalendarItemsTable.mediaPlanId,
        pilar: contentCalendarItemsTable.pilar,
        canal: contentCalendarItemsTable.canal,
        tipo: contentCalendarItemsTable.tipo,
        temaSugerido: contentCalendarItemsTable.temaSugerido,
      })
      .from(contentCalendarItemsTable)
      .where(and(eq(contentCalendarItemsTable.id, input.calendarItemId), eq(contentCalendarItemsTable.tenantId, input.tenantId)))
      .limit(1),
  ]);

  const campaigns = Array.isArray((plan?.conteudo as { campanhas?: unknown[] } | null)?.campanhas)
    ? ((plan?.conteudo as { campanhas?: ValidatedPlannerContext["campaign"][] }).campanhas ?? [])
    : [];
  const campaign = campaigns.find((entry) => entry.id === input.campaignId);
  const calendarCampaignName = campaignNameFromPilar(calendarItem?.pilar);

  if (
    !plan ||
    plan.tenantId !== input.tenantId ||
    !calendarItem ||
    calendarItem.tenantId !== input.tenantId ||
    calendarItem.mediaPlanId !== input.mediaPlanId ||
    !campaign?.nome ||
    normalizeMediaPlanLabel(calendarCampaignName) !== normalizeMediaPlanLabel(campaign.nome)
  ) {
    return null;
  }
  return {
    mediaPlanId: input.mediaPlanId,
    campaignId: input.campaignId,
    calendarItemId: input.calendarItemId,
    canal: String(calendarItem.canal ?? ""),
    tipo: String(calendarItem.tipo ?? ""),
    temaSugerido: String(calendarItem.temaSugerido ?? ""),
    campaign,
  };
}

async function getMonthlyUsage(
  tenantId: string
): Promise<{ used: number; limit: number; configId: string | null }> {
  const [config] = await db
    .select({
      id: agentConfigsTable.id,
      tenantId: agentConfigsTable.tenantId,
      contentGenerationsThisMonth: agentConfigsTable.contentGenerationsThisMonth,
      contentGenerationsResetAt: agentConfigsTable.contentGenerationsResetAt,
    })
    .from(agentConfigsTable)
    .where(eq(agentConfigsTable.tenantId, tenantId));

  if (!config) return { used: 0, limit: 20, configId: null };

  const [sub] = await db
    .select({ plano: subscriptionsTable.plano })
    .from(subscriptionsTable)
    .where(eq(subscriptionsTable.tenantId, tenantId));

  const plan = sub?.plano ?? "starter";
  const limit = PLAN_LIMITS[plan] ?? 20;

  const now = new Date();
  const resetAt = config.contentGenerationsResetAt;
  const needsReset =
    !resetAt ||
    now.getTime() - resetAt.getTime() > 30 * 24 * 60 * 60 * 1000;

  if (needsReset) {
    await db
      .update(agentConfigsTable)
      .set({ contentGenerationsThisMonth: 0, contentGenerationsResetAt: now })
      .where(eq(agentConfigsTable.tenantId, tenantId));
    return { used: 0, limit, configId: config.id };
  }

  return { used: config.contentGenerationsThisMonth, limit, configId: config.id };
}

router.post("/tenants/:tenantId/content/generate", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const parsed = generateBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.message });
    return;
  }

  const { type, theme, productId, productSource, variations, imageCount, imageUrls: referenceImageUrls, contentFormat, aspectRatio, postMaterialUrls, customerPain, postObjective, voiceTone, desiredCta } = parsed.data;

  const mediaPlanId = String(req.header("x-vendorai-media-plan-id") ?? "").trim();
  const campaignId = String(req.header("x-vendorai-campaign-id") ?? "").trim();
  const calendarItemId = String(req.header("x-vendorai-calendar-item-id") ?? "").trim();
  const hasPlannerContext = Boolean(mediaPlanId || campaignId || calendarItemId);
  let plannerContext: ValidatedPlannerContext | null = null;

  if (hasPlannerContext) {
    if (!mediaPlanId || !campaignId || !calendarItemId) {
      res.status(422).json({ error: "Contexto da campanha incompleto. A geração foi bloqueada." });
      return;
    }

    plannerContext = await resolveValidatedPlannerContext({ tenantId, mediaPlanId, campaignId, calendarItemId });
    if (!plannerContext) {
      req.log.warn({ tenantId, mediaPlanId, campaignId, calendarItemId }, "content: contexto de campanha inválido");
      res.status(409).json({ error: "A ação não pertence à campanha informada. A geração foi bloqueada." });
      return;
    }
  }

  // A origem validada decide o executor inclusive para o frontend antigo (que enviava linkedin).
  if (type === "search_ad" && plannerContext?.tipo !== "search_ad") {
    res.status(422).json({ error: "Search Ads exige uma peça de pesquisa vinculada ao Plano de Mídia." });
    return;
  }
  if (plannerContext?.tipo === "search_ad") {
    const context = plannerContext;
    let stage = "localizar rascunho anterior";
    try {
      const [previous] = await db.select().from(contentGenerationsTable).where(and(
        eq(contentGenerationsTable.tenantId, tenantId),
        sql`result->'contextAudit'->>'mediaPlanId' = ${context.mediaPlanId}`,
        sql`result->'contextAudit'->>'campaignId' = ${context.campaignId}`,
        sql`result->'contextAudit'->>'calendarItemId' = ${context.calendarItemId}`,
        sql`result ? 'searchAdDraft'`,
      )).orderBy(desc(contentGenerationsTable.createdAt)).limit(1);
      if (previous && normalizeSearchAdDraft((previous.result as Record<string, unknown>).searchAdDraft)) {
        res.json({ ...previous, contextSources: [] });
        return;
      }
      stage = "verificar franquia";
      const usage = await getMonthlyUsage(tenantId);
      if (usage.used >= usage.limit) {
        res.status(402).json({ error: `Limite mensal de ${usage.limit} gerações atingido.` });
        return;
      }
      stage = "gerar títulos, descrições e palavras-chave RSA";
      const [[profile], [identity]] = await Promise.all([
        db.select().from(businessProfilesTable).where(eq(businessProfilesTable.tenantId, tenantId)).limit(1),
        db.select({ name: tenantsTable.name, nomeEmpresa: tenantsTable.nomeEmpresa })
          .from(tenantsTable).where(eq(tenantsTable.id, tenantId)).limit(1),
      ]);
      const campaign = context.campaign;
      const briefing = [
        `Empresa: ${profile?.nomeFantasia || identity?.nomeEmpresa || identity?.name || ""}`,
        `Campanha: ${campaign.nome}`,
        `Produto/serviço: ${campaign.produtoServico}`,
        `Objetivo: ${campaign.objetivo}`,
        `Público: ${campaign.publico}`,
        `Região: ${campaign.regiao || ""}`,
        `Oferta/CTA: ${campaign.oferta}`,
        `Mensagem validada: ${campaign.mensagemCentral}`,
        `Pauta: ${context.temaSugerido}`,
      ].join("\n");
      const draft = await gerarCriativoSearch(briefing, req.log, tenantId);
      if (!draft) {
        res.status(502).json({ error: "A IA não entregou um anúncio de pesquisa válido (mín. 3 títulos, 2 descrições e uma palavra-chave). Reprocesse apenas esta peça.", code: "SEARCH_AD_INVALID_CREATIVE" });
        return;
      }
      stage = "salvar texto RSA";
      const saved = await db.transaction(async (tx) => {
        const [row] = await tx.insert(contentGenerationsTable).values({
          tenantId,
          // O formato de persistência legado aceita LinkedIn textual; o gerador
          // é exclusivamente RSA e o formato real fica explícito no resultado.
          type: "linkedin",
          productName: campaign.produtoServico,
          theme: context.temaSugerido,
          result: {
            variations: [{ hook: draft.headlines[0], caption: draft.descriptions.join("\n"), hashtags: [] }],
            searchAdDraft: draft,
            contextAudit: { source: "validated-media-plan", tenantId, mediaPlanId: context.mediaPlanId, campaignId: context.campaignId, calendarItemId: context.calendarItemId, contentType: "search_ad" },
            automation: { source: "media-plan", mediaPlanId: context.mediaPlanId, campaignId: context.campaignId, calendarItemId: context.calendarItemId, contentType: "search_ad", status: "copy_ready" },
          } as typeof contentGenerationsTable.$inferInsert.result,
        }).returning();
        if (!row) throw new Error("search_ad_copy_not_persisted");
        if (usage.configId) {
          await tx.update(agentConfigsTable)
            .set({ contentGenerationsThisMonth: sql`${agentConfigsTable.contentGenerationsThisMonth} + 1` })
            .where(and(eq(agentConfigsTable.id, usage.configId), eq(agentConfigsTable.tenantId, tenantId)));
        }
        return row;
      });
      res.json({ ...saved, contextSources: [] });
    } catch (err) {
      req.log.error({ err, tenantId, calendarItemId: context.calendarItemId, stage }, "search-ad: falha na produção");
      res.status(500).json({ error: `Anúncio de pesquisa: falha ao ${stage}. Consulte o log pelo identificador da ação ${context.calendarItemId}.`, code: "SEARCH_AD_GENERATION_FAILED" });
    }
    return;
  }

  const { used, limit, configId } = await getMonthlyUsage(tenantId);
  if (used >= limit) {
    res.status(402).json({
      error: `Limite mensal de ${limit} gerações atingido. Upgrade de plano para gerar mais conteúdo.`,
      monthlyUsed: used,
      monthlyLimit: limit,
    });
    return;
  }

  const [[profile], [tenantIdentity]] = await Promise.all([
    db.select().from(businessProfilesTable).where(eq(businessProfilesTable.tenantId, tenantId)),
    db.select({ name: tenantsTable.name, nomeEmpresa: tenantsTable.nomeEmpresa })
      .from(tenantsTable)
      .where(eq(tenantsTable.id, tenantId))
      .limit(1),
  ]);
  // Nome de marca oficial: Perfil da Empresa -> nome do tenant. Sem isso o
  // prompt saía como "a empresa" e a IA não sabia de qual negócio se tratava.
  const brandName = profile?.nomeFantasia?.trim() || tenantIdentity?.nomeEmpresa?.trim() || tenantIdentity?.name?.trim() || "";

  let productName: string | undefined;
  let productExtra: string | undefined;
  if (productId) {
    const src = productSource ?? "catalog";
    if (src === "varejo") {
      const [p] = await db
        .select({ nome: varejoProdutoTable.nome, categoria: varejoProdutoTable.categoria, genero: varejoProdutoTable.genero })
        .from(varejoProdutoTable)
        .where(and(eq(varejoProdutoTable.id, productId), eq(varejoProdutoTable.tenantId, tenantId)));
      if (p) {
        productName = p.nome;
        const extras: string[] = [];
        if (p.categoria) extras.push(`Categoria: ${p.categoria}`);
        if (p.genero) extras.push(`Gênero: ${p.genero}`);
        if (extras.length) productExtra = extras.join(" | ");
      }
    } else if (src === "supermercado") {
      const [p] = await db
        .select({ nome: supermercadoProdutoTable.nome, categoria: supermercadoProdutoTable.categoria })
        .from(supermercadoProdutoTable)
        .where(and(eq(supermercadoProdutoTable.id, productId), eq(supermercadoProdutoTable.tenantId, tenantId)));
      if (p) {
        productName = p.nome;
        if (p.categoria) productExtra = `Categoria: ${p.categoria}`;
      }
    } else if (src === "insumo") {
      const [p] = await db
        .select({ nome: insumosTable.nome, categoria: insumosTable.categoria, unidade: insumosTable.unidade })
        .from(insumosTable)
        .where(and(eq(insumosTable.id, productId), eq(insumosTable.tenantId, tenantId)));
      if (p) {
        productName = p.nome;
        const extras: string[] = [];
        if (p.categoria) extras.push(`Categoria: ${p.categoria}`);
        if (p.unidade) extras.push(`Unidade: ${p.unidade}`);
        if (extras.length) productExtra = extras.join(" | ");
      }
    } else {
      const [p] = await db
        .select({ nome: produtosCatalogoTable.nome })
        .from(produtosCatalogoTable)
        .where(and(eq(produtosCatalogoTable.id, productId), eq(produtosCatalogoTable.tenantId, tenantId)));
      productName = p?.nome;
    }
  }

  const [ownPerfBlock, refCreatorsBlock, libraryContext] = plannerContext
    ? ["", "", { promptBlock: "", sources: [] as Array<Record<string, unknown>> }] as const
    : await Promise.all([
        buildOwnPerformancePromptBlock(tenantId),
        buildReferencePatternsPromptBlock(tenantId),
        resolveContentContext({
          tenantId,
          query: [theme, productName, customerPain, postObjective].filter(Boolean).join(" "),
          productIds: productId && productSource === "catalog" ? [productId] : [],
          limit: 8,
        }),
      ]);

  if (plannerContext) {
    productName = plannerContext.campaign.produtoServico || productName;
  }

  // Identidade visual/tom do tenant + regras do canal entram no briefing
  // validado. Fonte canônica: Perfil da Empresa + tenants.corPrimaria via
  // CreativeDesignBridge (nenhum store de marca paralelo).
  let brandColor: string | null = null;
  let brandBlock = "";
  if (plannerContext) {
    try {
      const creativePlan = await resolveTenantCreativePlan(tenantId, {
        tenantId,
        campaignId: plannerContext.campaignId,
        objective: plannerContext.campaign.objetivo,
        audience: plannerContext.campaign.publico,
        productId: null,
        offer: plannerContext.campaign.oferta,
        channel: creativeChannelForCanal(plannerContext.canal) ?? "",
        format: type,
        message: plannerContext.campaign.mensagemCentral,
        cta: plannerContext.campaign.oferta,
        visualDirection: null,
        assetIds: [],
      });
      brandColor = creativePlan.brand.colors?.[0] ?? null;
      brandBlock = [
        creativePlan.brand.colors?.length
          ? `Cores oficiais da marca: ${creativePlan.brand.colors.join(", ")}. Use como acento na composição, sem substituir a paleta natural da cena.`
          : null,
        creativePlan.brand.tone?.length ? `Tom de voz da marca: ${creativePlan.brand.tone.join(" | ")}` : null,
        creativePlan.brand.visualStyle?.length ? `Estilo visual: ${creativePlan.brand.visualStyle.join(" | ")}` : null,
        creativePlan.channel
          ? `Canal ${creativePlan.channel.name}: ${creativePlan.channel.rules.join(" | ")}`
          : null,
      ].filter(Boolean).join("\n");
    } catch (brandError) {
      req.log.warn({ err: brandError, tenantId }, "content: falha ao resolver identidade visual do tenant");
    }
  }

  const strategy = {
    customerPain: customerPain ?? undefined,
    postObjective: plannerContext?.campaign.objetivo ?? postObjective ?? undefined,
    voiceTone: voiceTone ?? undefined,
    // `desiredCta` é o TIPO de CTA (clicar_link, chamar_direct…). A oferta da
    // campanha NÃO é tipo de CTA: entra como fato no briefing. Antes, a oferta
    // ("Reserve agora!") virava desiredCta e a instrução saía sem sentido.
    desiredCta: desiredCta ?? undefined,
    referencePatterns: plannerContext
      ? [
          `Campanha validada: ${plannerContext.campaign.nome}`,
          `Produto/serviço validado: ${plannerContext.campaign.produtoServico}`,
          `Público validado: ${plannerContext.campaign.publico}`,
          `Mensagem central validada: ${plannerContext.campaign.mensagemCentral}`,
          plannerContext.campaign.oferta ? `Oferta validada da campanha: ${plannerContext.campaign.oferta}` : null,
          brandBlock || null,
        ].filter(Boolean).join("\n")
      : [libraryContext.promptBlock, ownPerfBlock, refCreatorsBlock].filter(Boolean).join("\n\n"),
  };

  // Cores de marca também alimentam a geração de imagem (o gerador lê
  // discoveryData.coresBrand). Não persistimos nada: é apenas o contexto da
  // chamada atual; Perfil da Empresa continua canônico.
  const existingBrandColors = Array.isArray((profile?.discoveryData as Record<string, unknown> | null)?.["coresBrand"])
    ? ((profile?.discoveryData as Record<string, unknown>)["coresBrand"] as string[])
    : [];
  const generationProfile = {
    ...(profile ?? {}),
    ...(brandName ? { nomeFantasia: brandName } : {}),
    discoveryData: {
      ...((profile?.discoveryData as Record<string, unknown> | null) ?? {}),
      ...(brandColor && existingBrandColors.length === 0 ? { coresBrand: [brandColor] } : {}),
    },
  };

  const hotelPhotosOnly = await tenantUsesHotelPhotos(tenantId);
  const libraryPhotos = hotelPhotosOnly && ["feed", "stories", "linkedin"].includes(type)
    ? await selectHotelLibraryPhotos(
      tenantId,
      theme,
      plannerContext?.tipo === "carrossel" ? 4 : imageCount,
      [...postMaterialUrls, ...referenceImageUrls],
    )
    : [];

  let result: { result: { variations: unknown[] }; tokensUsed: number };
  try {
    if (type === "feed") {
      result = await generateFeedContent(generationProfile ?? {}, tenantId, theme, productName, variations, imageCount, productExtra, hotelPhotosOnly ? libraryPhotos : referenceImageUrls.length > 0 ? referenceImageUrls : undefined, aspectRatio ?? undefined, strategy);
    } else if (type === "stories") {
      result = await generateStoriesContent(generationProfile ?? {}, tenantId, theme, productName, variations, imageCount, productExtra, hotelPhotosOnly ? libraryPhotos : referenceImageUrls.length > 0 ? referenceImageUrls : undefined, aspectRatio ?? undefined, strategy);
    } else if (type === "linkedin") {
      result = await generateLinkedInContent(generationProfile ?? {}, tenantId, theme, productName, variations, productExtra, strategy);
    } else if (type === "youtube") {
      result = await generateYouTubeScript(generationProfile ?? {}, tenantId, theme, productName, variations, productExtra, strategy);
    } else {
      result = await generateReelsScript(generationProfile ?? {}, tenantId, theme, productName, variations, productExtra, strategy);
    }
  } catch (err) {
    req.log.error({ err }, "content generation failed");
    res.status(500).json({ error: "Falha na geração de conteúdo. Tente novamente." });
    return;
  }

  // Se o cliente enviou fotos como "Material", injeta direto nas variações (sem gerar via IA)
  const finalImageUrls = hotelPhotosOnly ? libraryPhotos : postMaterialUrls;
  if (hotelPhotosOnly || finalImageUrls.length > 0) {
    const varArray = result.result.variations as Array<Record<string, unknown>>;
    for (const v of varArray) {
      v["imageUrls"] = finalImageUrls.length ? finalImageUrls : undefined;
      v["imageUrl"] = finalImageUrls[0] ?? null;
      if (hotelPhotosOnly) v["imageSource"] = "upload";
    }
  }

  const videoType = ["reels", "tiktok", "youtube_short", "youtube_video"].includes(type)
    || ["reels", "tiktok", "youtube_short", "youtube_video"].includes(plannerContext?.tipo ?? "");
  const generationResult = hotelPhotosOnly
    ? { ...result.result, mediaPolicy: { source: "hotel_library", photoUrls: libraryPhotos } }
    : result.result;
  const finalResult = plannerContext
    ? {
        ...generationResult,
        contextAudit: {
          source: "validated-media-plan",
          tenantId,
          mediaPlanId: plannerContext.mediaPlanId,
          campaignId: plannerContext.campaignId,
          calendarItemId: plannerContext.calendarItemId,
          campaignName: plannerContext.campaign.nome,
          productName: plannerContext.campaign.produtoServico,
          channel: plannerContext.canal,
          contentType: plannerContext.tipo,
          allowedSources: ["business_profile", "validated_media_plan_campaign", "tenant_brand"],
          blockedBroadSources: ["content_context_library", "own_performance_examples", "reference_creators"],
          visualBrief: {
            campaignName: plannerContext.campaign.nome,
            productName: plannerContext.campaign.produtoServico,
            audience: plannerContext.campaign.publico,
            region: plannerContext.campaign.regiao ?? null,
            offer: plannerContext.campaign.oferta,
            message: plannerContext.campaign.mensagemCentral,
            channel: plannerContext.canal,
            contentType: plannerContext.tipo,
            contentTheme: plannerContext.temaSugerido,
          },
          validatedAt: new Date().toISOString(),
        },
        // Rastreabilidade da origem da produção. O worker de vídeo faz merge
        // neste bloco ao receber o arquivo final; publicação e reconciliação
        // dependem dele.
        automation: {
          source: "media-plan",
          mediaPlanId: plannerContext.mediaPlanId,
          campaignId: plannerContext.campaignId,
          calendarItemId: plannerContext.calendarItemId,
          producedBy: "validated-api",
          contentType: plannerContext.tipo || type,
          status: videoType ? "script_ready" : "draft_ready",
          producedAt: new Date().toISOString(),
        },
      }
    : generationResult;

  let saved: typeof contentGenerationsTable.$inferSelect | undefined;
  try {
    const [row] = await db
      .insert(contentGenerationsTable)
      .values({
        tenantId,
        type,
        productId: productId ?? null,
        productName: productName ?? null,
        theme,
        contentFormat: contentFormat ?? null,
        aspectRatio: aspectRatio ?? null,
        result: finalResult as { variations: [] },
        tokensUsed: result.tokensUsed,
      })
      .returning();
    saved = row;

    if (configId) {
      await db
        .update(agentConfigsTable)
        .set({ contentGenerationsThisMonth: used + 1 })
        .where(eq(agentConfigsTable.id, configId));
    }
  // Produção do plano já nasce com copy pronta para a revisão. Falha de IA de
  // texto nunca invalida a peça: a revisão ainda pode gerar/salvar manualmente.
  if (saved && plannerContext) {
    const currentResult = (saved.result ?? {}) as Record<string, unknown>;
    if (!currentResult["design"]) {
      try {
        const copy = await generateMarketingCopy({
          tenantId,
          campaign: {
            nome: plannerContext.campaign.nome,
            objetivo: plannerContext.campaign.objetivo,
            produtoServico: plannerContext.campaign.produtoServico,
            publico: plannerContext.campaign.publico,
            regiao: plannerContext.campaign.regiao ?? null,
            oferta: plannerContext.campaign.oferta,
            mensagemCentral: plannerContext.campaign.mensagemCentral,
            kpiPrincipal: plannerContext.campaign.kpiPrincipal ?? null,
          },
          item: {
            temaSugerido: plannerContext.temaSugerido,
            canal: plannerContext.canal,
            tipo: plannerContext.tipo,
          },
        });
        if (copy) {
          const [updated] = await db.update(contentGenerationsTable).set({
            result: {
              ...currentResult,
              design: {
                ...copy,
                ...(brandColor ? { brandColor } : {}),
                copySource: "ai_auto",
                updatedAt: new Date().toISOString(),
              },
            } as never,
          }).where(eq(contentGenerationsTable.id, saved.id)).returning();
          if (updated) saved = updated;
        }
      } catch (copyError) {
        req.log.warn({ err: copyError, tenantId, contentId: saved.id }, "content: copy automática falhou; peça segue sem design");
      }
    }
  }

  // Aplica a marca nas imagens automaticamente (sem clique, sem IA).
  if (saved && plannerContext) {
    try {
      await applyBrandToGeneration({ tenantId, generationId: saved.id, userId: req.user?.id ?? null });
      const [refreshed] = await db.select().from(contentGenerationsTable)
        .where(and(eq(contentGenerationsTable.id, saved.id), eq(contentGenerationsTable.tenantId, tenantId)))
        .limit(1);
      if (refreshed) saved = refreshed;
    } catch (brandError) {
      req.log.warn({ err: brandError, tenantId, contentId: saved.id }, "content: aplicação automática de marca falhou");
    }
  }

  } catch (dbErr) {
    req.log.error({ err: dbErr }, "content: failed to persist generation — returning result without saving");
  }

  res.json(saved
    ? { ...saved, contextSources: libraryContext.sources }
    : { id: null, tenantId, type, theme, result: finalResult, tokensUsed: result.tokensUsed, contextSources: libraryContext.sources });
});

const strategyBodySchema = z.object({
  command: z.string().min(3, "Descreva o comando (mín. 3 caracteres)"),
  contentType: z.enum(["feed", "stories", "reels", "linkedin", "youtube", "tiktok"]).default("feed"),
  variations: z.coerce.number().int().min(1).max(5).default(3),
});

router.post("/tenants/:tenantId/content/strategy", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const parsed = strategyBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.message });
    return;
  }

  const { command, contentType, variations } = parsed.data;

  const [profile] = await db
    .select()
    .from(businessProfilesTable)
    .where(eq(businessProfilesTable.tenantId, tenantId));

  try {
    const [ownPerfBlock, refCreatorsBlock, libraryContext] = await Promise.all([
      buildOwnPerformancePromptBlock(tenantId),
      buildReferencePatternsPromptBlock(tenantId),
      resolveContentContext({ tenantId, query: command, limit: 8 }),
    ]);
    const { strategy } = await generateContentStrategy(
      profile ?? {},
      tenantId,
      command,
      contentType,
      variations,
      [libraryContext.promptBlock, ownPerfBlock, refCreatorsBlock].filter(Boolean).join("\n\n"),
    );
    res.json({ ...strategy, contextSources: libraryContext.sources });
  } catch (err) {
    req.log.error({ err }, "content strategy generation failed");
    res.status(500).json({ error: "Falha na geração de estratégia. Tente novamente." });
  }
});

router.get("/tenants/:tenantId/content", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const [items, usage] = await Promise.all([
    db
      .select()
      .from(contentGenerationsTable)
      .where(eq(contentGenerationsTable.tenantId, tenantId))
      .orderBy(desc(contentGenerationsTable.createdAt))
      .limit(50),
    getMonthlyUsage(tenantId),
  ]);

  res.json({
    items,
    monthlyUsed: usage.used,
    monthlyLimit: usage.limit,
  });
});

const publishBodySchema = z.object({
  variationIndex: z.number().int().min(0),
  captionOverride: z.string().optional(),
  instagramConnectionId: z.string().min(1).optional(),
});
const patchMediaBodySchema = z.object({
  objectPath: z.string().min(1),
  field: z.enum(["imageUrl", "videoUrl", "coverUrl"]).default("imageUrl"),
  append: z.boolean().optional().default(false),
});
const reelCoverBodySchema = z.object({
  thumbOffsetMs: z.number().int().min(0).max(3_600_000),
});
const reelCoverCropBodySchema = z.object({
  zoom: z.coerce.number().min(1).max(3),
  x: z.coerce.number().min(-1).max(1),
  y: z.coerce.number().min(-1).max(1),
});
const reelCoverGenerateBodySchema = z.object({
  instructions: z.string().trim().max(500).optional(),
});
const feedCoverBodySchema = z.object({
  imageIndex: z.number().int().min(0).max(9),
});

// POST .../variations/:idx/generate-image — gera imagem via IA e salva na variação
router.post("/tenants/:tenantId/content/:contentId/variations/:idx/generate-image", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  const idx = parseInt(String(req.params["idx"]), 10);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  // Tier opcional: "premium" é o refazer em qualidade maior (FLUX Ultra).
  // Sem tier, vale o default da plataforma (VENDORAI_IMAGE_TIER, hoje rascunho).
  const tierPedido = z.object({ tier: z.enum(["rascunho", "padrao", "premium"]).optional() })
    .safeParse(req.body ?? {});
  const tierImagem = tierPedido.success ? tierPedido.data.tier : undefined;

  if (await tenantUsesHotelPhotos(tenantId)) {
    res.status(422).json({ error: HOTEL_PHOTOS_REQUIRED, code: "HOTEL_LIBRARY_ONLY" });
    return;
  }

  const [gen] = await db
    .select()
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
    .limit(1);

  if (!gen) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }
  if (gen.type === "reels") { res.status(400).json({ error: "Reels não suportam geração de imagem" }); return; }

  const [profile] = await db
    .select()
    .from(businessProfilesTable)
    .where(eq(businessProfilesTable.tenantId, tenantId));

  const format = gen.type === "stories" ? "stories" : "feed";
  const referenceImageUrl: string | undefined = typeof req.body?.referenceImageUrl === "string" ? req.body.referenceImageUrl : undefined;

  let imageUrl: string | undefined;
  try {
    if (referenceImageUrl) {
      const brand = (profile as any)?.nomeFantasia || "a empresa";
      const formatLabel = format === "stories" ? "Stories (vertical 9:16)" : "Feed (square 1:1)";
      const editPrompt = `Improve this product/marketing image for Instagram ${formatLabel} for the brand "${brand}". Subject: ${gen.theme}${gen.productName ? ` — product: ${gen.productName}` : ""}. Keep the same product and subject. Improve: lighting, sharpness, color, composition. Professional marketing quality. No text overlays. No watermarks.`;
      const urls = await generateImagesWithReference(tenantId, referenceImageUrl, editPrompt, 1);
      imageUrl = urls[0];
    } else {
      const imageUrls = await generateImagesForContent(
        profile ?? {},
        tenantId,
        gen.theme,
        gen.productName ?? undefined,
        format,
        1,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { tier: tierImagem },
      );
      imageUrl = imageUrls[0];
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Falha ao gerar imagem";
    res.status(502).json({ error: `Erro ao gerar imagem: ${msg}` });
    return;
  }

  if (!imageUrl) {
    res.status(502).json({ error: "DALL-E não retornou imagem. Tente novamente." });
    return;
  }

  const variations = [...gen.result.variations] as (typeof gen.result.variations[number] & { imageUrl?: string; imageUrls?: string[]; imageSource?: "ai" | "upload" })[];
  if (!variations[idx]) { res.status(400).json({ error: "Variação inválida" }); return; }
  variations[idx] = { ...variations[idx], imageUrl, imageUrls: undefined, imageSource: "ai" } as typeof variations[number];

  await db
    .update(contentGenerationsTable)
    // Preserva o restante do resultado (design/copy): antes, gerar a imagem
    // substituía o objeto inteiro e APAGAVA headline/apoio/CTA já aplicados.
    .set({ result: { ...(gen.result as Record<string, unknown>), variations } })
    .where(eq(contentGenerationsTable.id, contentId));

  res.json({ success: true, imageUrl });
});

router.patch("/tenants/:tenantId/content/:contentId/variations/:idx/image", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  const idx = parseInt(String(req.params["idx"]), 10);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const body = patchMediaBodySchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "objectPath é obrigatório" });
    return;
  }

  const [gen] = await db
    .select()
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
    .limit(1);

  if (!gen) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }

  const variations = [...gen.result.variations] as (typeof gen.result.variations[number] & {
    imageUrl?: string | null;
    imageUrls?: string[];
    videoUrl?: string;
    coverUrl?: string;
    coverOriginalUrl?: string;
    coverSource?: "upload" | "frame" | "ai";
    coverCrop?: { zoom: number; x: number; y: number };
    thumbOffsetMs?: number;
    framed?: boolean;
    imageSource?: "ai" | "upload";
  })[];
  if (!variations[idx]) { res.status(400).json({ error: "Variação inválida" }); return; }

  const mediaUrl = `/api/storage${body.data.objectPath}`;
  const variation = variations[idx]!;
  let responseImageUrls: string[] | undefined;

  if (body.data.field === "imageUrl") {
    if (body.data.append) {
      const currentUrls = variation.imageUrls ?? (variation.imageUrl ? [variation.imageUrl] : []);
      const nextUrls = Array.from(new Set([...currentUrls, mediaUrl]));
      if (nextUrls.length > 10) {
        res.status(422).json({ error: "O Feed aceita no máximo 10 imagens por publicação." });
        return;
      }
      responseImageUrls = nextUrls;
      variations[idx] = {
        ...variation,
        imageUrl: nextUrls[0] ?? mediaUrl,
        imageUrls: nextUrls.length > 1 ? nextUrls : undefined,
        imageSource: "upload",
        framed: false,
      };
    } else {
      const hotelPhotosOnly = await tenantUsesHotelPhotos(tenantId);
      responseImageUrls = hotelPhotosOnly
        ? [mediaUrl, ...(variation.imageUrls ?? []).slice(1).filter((url) => url !== mediaUrl)]
        : [mediaUrl];
      variations[idx] = {
        ...variation,
        imageUrl: mediaUrl,
        imageUrls: responseImageUrls.length > 1 ? responseImageUrls : undefined,
        imageSource: "upload",
        framed: false,
      };
    }
  } else if (body.data.field === "videoUrl") {
    variations[idx] = { ...variation, videoUrl: mediaUrl };
  } else {
    try {
      const sourceBuffer = await fetchVariationImageBuffer(mediaUrl);
      const rendered = await renderInstagramProfileCover(sourceBuffer, { zoom: 1, x: 0, y: 0 });
      const coverUrl = await saveContentImageBuffer(rendered.buffer, "instagram-reel-cover.jpg");
      variations[idx] = {
        ...variation,
        coverUrl,
        coverOriginalUrl: mediaUrl,
        coverSource: "upload",
        coverCrop: rendered.crop,
        thumbOffsetMs: undefined,
      };
    } catch (error) {
      req.log.error({ error }, "instagram-cover: falha ao preparar capa enviada");
      const message = error instanceof Error ? error.message : "Falha ao preparar a capa";
      res.status(422).json({ error: message });
      return;
    }
  }

  await db
    .update(contentGenerationsTable)
    .set({ result: { ...gen.result, variations } })
    .where(eq(contentGenerationsTable.id, contentId));

  const savedVariation = variations[idx] as typeof variations[number] & { coverUrl?: string };
  res.json({
    success: true,
    mediaUrl: body.data.field === "coverUrl" ? savedVariation.coverUrl ?? mediaUrl : mediaUrl,
    originalMediaUrl: body.data.field === "coverUrl" ? mediaUrl : undefined,
    field: body.data.field,
    imageUrls: responseImageUrls,
  });
});

const variationTextBodySchema = z.object({
  hook: z.string().max(6000).optional(),
  caption: z.string().max(12000).optional(),
  text: z.string().max(6000).optional(),
  cta: z.string().max(600).optional(),
  hashtags: z.array(z.string().trim().min(1).max(120)).max(40).optional(),
});

/**
 * PATCH .../variations/:idx/text — edição manual do texto da peça.
 *
 * Corrige a variação existente (legenda, gancho, CTA, hashtags) em vez de criar
 * uma nova versão: é o ajuste que o revisor faz antes de aprovar. Registra
 * autoria em `result.manualEdit` e devolve peças já aprovadas para revisão,
 * porque texto alterado não pode continuar aprovado por engano.
 */
router.patch("/tenants/:tenantId/content/:contentId/variations/:idx/text", async (req, res) => { // tenant-audit: reviewed same-tenant/Super Admin guard immediately below
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  const idx = parseInt(String(req.params["idx"]), 10);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" }); return;
  }
  if (!Number.isInteger(idx) || idx < 0) {
    res.status(400).json({ error: "Variação inválida" }); return;
  }

  const body = variationTextBodySchema.safeParse(req.body);
  if (!body.success) {
    res.status(422).json({ error: "Texto inválido. Revise os campos e tente novamente." }); return;
  }

  const [gen] = await db
    .select()
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
    .limit(1);

  if (!gen) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }

  const variations = [...gen.result.variations] as Array<Record<string, unknown>>;
  const current = variations[idx];
  if (!current || typeof current !== "object" || Array.isArray(current)) {
    res.status(400).json({ error: "Variação inválida" }); return;
  }

  const patch: VariationTextPatch = {};
  for (const field of VARIATION_TEXT_FIELDS) {
    const value = body.data[field];
    if (value !== undefined) patch[field] = value;
  }

  const applied = applyVariationTextPatch(current, patch);
  if (!applied.ok) {
    res.status(422).json({ error: applied.error });
    return;
  }

  const editedFields = applied.fields;
  variations[idx] = applied.next;

  // Peça editada deixa de estar aprovada: o material que foi aprovado não é
  // mais o material que está salvo. Variação 0 também cobre o vínculo sem índice.
  const approvedReset = await db
    .update(contentCalendarItemsTable)
    .set({ status: "gerado", updatedAt: new Date() })
    .where(and(
      eq(contentCalendarItemsTable.tenantId, tenantId),
      eq(contentCalendarItemsTable.contentGenerationId, contentId),
      eq(contentCalendarItemsTable.status, "aprovado"),
      idx === 0
        ? or(eq(contentCalendarItemsTable.variationIdx, idx), isNull(contentCalendarItemsTable.variationIdx))
        : eq(contentCalendarItemsTable.variationIdx, idx),
    ))
    .returning({ id: contentCalendarItemsTable.id });

  const manualEdit = {
    variationIndex: idx,
    fields: [...editedFields],
    at: new Date().toISOString(),
    by: req.user?.email ?? req.user?.sub ?? null,
  };

  await db
    .update(contentGenerationsTable)
    .set({
      result: {
        ...gen.result,
        variations: variations as unknown as typeof gen.result.variations,
        manualEdit,
      },
    })
    .where(eq(contentGenerationsTable.id, contentId));

  res.json({
    success: true,
    variation: variations[idx],
    manualEdit,
    approvalReset: approvedReset.length,
  });
});

router.patch("/tenants/:tenantId/content/:contentId/variations/:idx/feed-cover", async (req, res) => { // tenant-audit: reviewed same-tenant/Super Admin guard immediately below
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  const idx = parseInt(String(req.params["idx"]), 10);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const body = feedCoverBodySchema.safeParse(req.body);
  if (!body.success) {
    res.status(422).json({ error: "Selecione uma imagem válida para a capa." });
    return;
  }

  const [gen] = await db
    .select()
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
    .limit(1);

  if (!gen) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }
  if (gen.type !== "feed") { res.status(422).json({ error: "Capa por reordenação está disponível apenas para Feed/Carrossel." }); return; }

  const variations = [...gen.result.variations] as (typeof gen.result.variations[number] & {
    imageUrl?: string | null;
    imageUrls?: string[];
  })[];
  const variation = variations[idx];
  if (!variation) { res.status(400).json({ error: "Variação inválida" }); return; }

  const currentUrls = variation.imageUrls ?? (variation.imageUrl ? [variation.imageUrl] : []);
  const selected = currentUrls[body.data.imageIndex];
  if (!selected) { res.status(422).json({ error: "Essa imagem não existe mais no carrossel." }); return; }

  const nextUrls = [selected, ...currentUrls.filter((_, imageIndex) => imageIndex !== body.data.imageIndex)];
  variations[idx] = {
    ...variation,
    imageUrl: nextUrls[0],
    imageUrls: nextUrls.length > 1 ? nextUrls : undefined,
  };

  await db
    .update(contentGenerationsTable)
    .set({ result: { ...gen.result, variations } })
    .where(eq(contentGenerationsTable.id, contentId));

  res.json({ success: true, imageUrls: nextUrls });
});

router.patch("/tenants/:tenantId/content/:contentId/variations/:idx/reel-cover", async (req, res) => { // tenant-audit: reviewed same-tenant/Super Admin guard immediately below
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  const idx = parseInt(String(req.params["idx"]), 10);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const body = reelCoverBodySchema.safeParse(req.body);
  if (!body.success) {
    res.status(422).json({ error: "Informe um frame válido em milissegundos." });
    return;
  }

  const [gen] = await db
    .select()
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
    .limit(1);

  if (!gen) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }
  if (gen.type !== "reels") { res.status(422).json({ error: "A seleção de capa por frame está disponível apenas para Reels." }); return; }

  const variations = [...gen.result.variations] as (typeof gen.result.variations[number] & {
    videoUrl?: string;
    coverUrl?: string;
    coverOriginalUrl?: string;
    coverSource?: "upload" | "frame" | "ai";
    coverCrop?: { zoom: number; x: number; y: number };
    thumbOffsetMs?: number;
  })[];
  const variation = variations[idx];
  if (!variation) { res.status(400).json({ error: "Variação inválida" }); return; }
  if (!variation.videoUrl) { res.status(422).json({ error: "Adicione o vídeo antes de escolher um frame de capa." }); return; }

  variations[idx] = {
    ...variation,
    coverUrl: undefined,
    coverOriginalUrl: undefined,
    coverSource: "frame",
    coverCrop: undefined,
    thumbOffsetMs: body.data.thumbOffsetMs,
  };

  await db
    .update(contentGenerationsTable)
    .set({ result: { ...gen.result, variations } })
    .where(eq(contentGenerationsTable.id, contentId));

  res.json({ success: true, coverSource: "frame", thumbOffsetMs: body.data.thumbOffsetMs });
});

router.patch("/tenants/:tenantId/content/:contentId/variations/:idx/reel-cover/crop", async (req, res) => { // tenant-audit: reviewed same-tenant/Super Admin guard immediately below
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  const idx = parseInt(String(req.params["idx"]), 10);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const body = reelCoverCropBodySchema.safeParse(req.body);
  if (!body.success) {
    res.status(422).json({ error: "Enquadramento inválido para a capa." });
    return;
  }

  const [gen] = await db
    .select()
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
    .limit(1);

  if (!gen) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }
  if (gen.type !== "reels") { res.status(422).json({ error: "Enquadramento de capa disponível apenas para Reels." }); return; }

  const variations = [...gen.result.variations] as (typeof gen.result.variations[number] & {
    coverUrl?: string;
    coverOriginalUrl?: string;
    coverSource?: "upload" | "frame" | "ai";
    coverCrop?: { zoom: number; x: number; y: number };
  })[];
  const variation = variations[idx];
  if (!variation) { res.status(400).json({ error: "Variação inválida" }); return; }
  if (variation.coverSource === "frame") {
    res.status(422).json({ error: "Para crop/zoom, use uma imagem de capa enviada ou gerada por IA." });
    return;
  }

  const sourceUrl = variation.coverOriginalUrl ?? variation.coverUrl;
  if (!sourceUrl) {
    res.status(422).json({ error: "Adicione ou gere uma imagem de capa antes de ajustar o enquadramento." });
    return;
  }

  try {
    const sourceBuffer = await fetchVariationImageBuffer(sourceUrl);
    const rendered = await renderInstagramProfileCover(sourceBuffer, body.data);
    const coverUrl = await saveContentImageBuffer(rendered.buffer, "instagram-reel-cover.jpg");
    variations[idx] = {
      ...variation,
      coverUrl,
      coverOriginalUrl: sourceUrl,
      coverCrop: rendered.crop,
    };

    await db
      .update(contentGenerationsTable)
      .set({ result: { ...gen.result, variations } })
      .where(eq(contentGenerationsTable.id, contentId));

    res.json({ success: true, coverUrl, coverCrop: rendered.crop });
  } catch (error) {
    req.log.error({ error }, "instagram-cover: falha ao aplicar crop");
    const message = error instanceof Error ? error.message : "Não foi possível reenquadrar a capa.";
    res.status(422).json({ error: message });
  }
});

router.post("/tenants/:tenantId/content/:contentId/variations/:idx/reel-cover/generate", async (req, res) => { // tenant-audit: reviewed same-tenant/Super Admin guard immediately below
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  const idx = parseInt(String(req.params["idx"]), 10);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  if (await tenantUsesHotelPhotos(tenantId)) {
    res.status(422).json({ error: HOTEL_PHOTOS_REQUIRED, code: "HOTEL_LIBRARY_ONLY" });
    return;
  }

  const body = reelCoverGenerateBodySchema.safeParse(req.body ?? {});
  if (!body.success) {
    res.status(422).json({ error: "Orientação inválida para geração da capa." });
    return;
  }

  const [[gen], [profile]] = await Promise.all([
    db
      .select()
      .from(contentGenerationsTable)
      .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
      .limit(1),
    db
      .select()
      .from(businessProfilesTable)
      .where(eq(businessProfilesTable.tenantId, tenantId))
      .limit(1),
  ]);

  if (!gen) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }
  if (gen.type !== "reels") { res.status(422).json({ error: "Geração de capa disponível apenas para Reels." }); return; }

  const variations = [...gen.result.variations] as (typeof gen.result.variations[number] & {
    title?: string;
    coverUrl?: string;
    coverOriginalUrl?: string;
    coverSource?: "upload" | "frame" | "ai";
    coverCrop?: { zoom: number; x: number; y: number };
    thumbOffsetMs?: number;
  })[];
  const variation = variations[idx];
  if (!variation) { res.status(400).json({ error: "Variação inválida" }); return; }

  const extra = body.data.instructions ? ` Orientação adicional: ${body.data.instructions}.` : "";
  const observations = [
    "Crie uma capa premium para Reel do Instagram.",
    "Mantenha o assunto principal claramente reconhecível e centralizado.",
    "Reserve margens visuais generosas para evitar cortes no perfil.",
    "Composição fotográfica profissional, alto contraste e leitura imediata em tela pequena.",
    "Sem texto, sem letras, sem marca d'água.",
    extra,
  ].join(" ");

  try {
    const generated = await generateImagesForContent(
      profile ?? {},
      tenantId,
      variation.title ? `${gen.theme} — ${variation.title}` : gen.theme,
      gen.productName ?? undefined,
      "feed",
      1,
      undefined,
      undefined,
      observations,
      "4:5",
    );
    const generatedUrl = generated[0];
    if (!generatedUrl) throw new Error("A IA não retornou uma imagem de capa.");

    const generatedBuffer = await fetchVariationImageBuffer(generatedUrl);
    const normalizedSource = await normalizeInstagramCoverSource(generatedBuffer);
    const sourceUrl = await saveContentImageBuffer(normalizedSource, "instagram-reel-cover-source.jpg");
    const rendered = await renderInstagramProfileCover(normalizedSource, { zoom: 1, x: 0, y: 0 });
    const coverUrl = await saveContentImageBuffer(rendered.buffer, "instagram-reel-cover-ai.jpg");

    variations[idx] = {
      ...variation,
      coverUrl,
      coverOriginalUrl: sourceUrl,
      coverSource: "ai",
      coverCrop: rendered.crop,
      thumbOffsetMs: undefined,
    };

    await db
      .update(contentGenerationsTable)
      .set({ result: { ...gen.result, variations } })
      .where(eq(contentGenerationsTable.id, contentId));

    res.json({
      success: true,
      coverUrl,
      coverOriginalUrl: sourceUrl,
      coverSource: "ai",
      coverCrop: rendered.crop,
    });
  } catch (error) {
    req.log.error({ error }, "instagram-cover: falha ao gerar capa com IA");
    const message = error instanceof Error ? error.message : "Não foi possível gerar a capa.";
    res.status(502).json({ error: message });
  }
});

const applyBrandFrameBodySchema = z.object({
  imageIndex: z.number().int().min(0).optional(),
});

async function fetchVariationImageBuffer(url: string): Promise<Buffer> {
  if (url.startsWith("/api/storage/objects/") || url.startsWith("/objects/")) {
    const objectPath = url.startsWith("/api/storage/objects/")
      ? `/objects/${url.slice("/api/storage/objects/".length)}`
      : url;
    const objectStorage = new ObjectStorageService();
    const file = await objectStorage.getObjectEntityFile(objectPath);
    const [buffer] = await file.download();
    return buffer;
  }
  const absolute = /^https?:\/\//i.test(url)
    ? url
    : new URL(url, (process.env["FRONTEND_APP_URL"] || process.env["APP_URL"] || "https://app.appvendorai.com").replace(/\/$/, "") + "/").toString();
  const res = await fetch(absolute);
  if (!res.ok) throw new Error(`Falha ao baixar imagem de origem (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

async function saveContentImageBuffer(buffer: Buffer, filename: string): Promise<string> {
  const objectStorage = new ObjectStorageService();
  const objectPath = await objectStorage.savePrivateBuffer(buffer, "image/jpeg", filename);
  return `/api/storage/objects${objectPath.replace(/^\/objects/, "")}`;
}


router.delete("/tenants/:tenantId/content/:contentId/variations/:idx/image", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  const idx = parseInt(String(req.params["idx"]), 10);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" }); return;
  }

  const [gen] = await db
    .select()
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
    .limit(1);

  if (!gen) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }

  const batch = req.body?.imageUrls;
  const imageIndex = req.query["imageIndex"];
  const variations = [...gen.result.variations] as Array<Record<string, unknown>>;
  const variation = variations[idx];
  if (!variation) { res.status(400).json({ error: "Variação inválida" }); return; }
  const currentUrls = Array.isArray(variation["imageUrls"])
    ? variation["imageUrls"] as string[]
    : typeof variation["imageUrl"] === "string" ? [variation["imageUrl"]] : [];
  let remaining: string[] = [];
  if (batch !== undefined) {
    const selected = z.array(z.string().min(1)).min(1).max(10).safeParse(batch);
    if (!selected.success) { res.status(422).json({ error: "Selecione as imagens a remover." }); return; }
    const selectedUrls = new Set(selected.data);
    remaining = currentUrls.filter((url) => !selectedUrls.has(url));
  } else if (imageIndex !== undefined) {
    const index = Number(imageIndex);
    if (!/^\d+$/.test(String(imageIndex)) || !currentUrls[index]) {
      res.status(422).json({ error: "A imagem selecionada não está mais na peça." });
      return;
    }
    remaining = currentUrls.filter((_, position) => position !== index);
  }
  if (remaining.length === currentUrls.length) { res.json({ success: true, imageUrls: remaining }); return; }

  variations[idx] = { ...variation, imageUrl: remaining[0] ?? null, imageUrls: remaining.length > 1 ? remaining : undefined };
  const updated = await db.transaction(async (tx) => {
    const [saved] = await tx.update(contentGenerationsTable)
      .set({ result: { ...gen.result, variations } })
      .where(and(
        eq(contentGenerationsTable.tenantId, tenantId),
        eq(contentGenerationsTable.id, contentId),
        sql`${contentGenerationsTable.result}::jsonb = ${JSON.stringify(gen.result)}::jsonb`,
      ))
      .returning({ id: contentGenerationsTable.id });
    if (!saved) return false;

    await tx.update(contentCalendarItemsTable)
      .set({ status: "gerado", updatedAt: new Date() })
      .where(and(
        eq(contentCalendarItemsTable.tenantId, tenantId),
        eq(contentCalendarItemsTable.contentGenerationId, contentId),
        eq(contentCalendarItemsTable.status, "aprovado"),
        idx === 0 ? or(eq(contentCalendarItemsTable.variationIdx, idx), isNull(contentCalendarItemsTable.variationIdx))
          : eq(contentCalendarItemsTable.variationIdx, idx),
      ));
    return true;
  });
  if (!updated) { res.status(409).json({ error: "O material mudou. Reabra a peça e selecione as imagens novamente." }); return; }
  res.json({ success: true, imageUrls: remaining });
});

router.post("/tenants/:tenantId/content/:contentId/publish-instagram", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const body = publishBodySchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "variationIndex inválido" });
    return;
  }

  try {
    const published = await publishContentGenerationToInstagram({
      tenantId,
      contentId,
      variationIndex: body.data.variationIndex,
      captionOverride: body.data.captionOverride,
      instagramConnectionId: body.data.instagramConnectionId,
      log: req.log,
    });
    res.json({ success: true, postId: published.postId, contentType: published.contentType });
  } catch (err) {
    req.log.error({ err }, "instagram-publish: route failed");
    if (err instanceof SocialPublicationError) {
      res.status(err.status).json({ code: "INSTAGRAM_CONTENT_NOT_READY", error: err.message });
      return;
    }
    if (err instanceof InstagramApiError) {
      const metaCode = err.graph?.code;
      const tokenInvalid = metaCode === 190;
      const permissionMissing = metaCode === 10 || metaCode === 200;
      res.status(tokenInvalid ? 401 : permissionMissing ? 403 : 422).json({
        code: tokenInvalid
          ? "INSTAGRAM_TOKEN_INVALID"
          : permissionMissing
            ? "INSTAGRAM_PERMISSION_MISSING"
            : "INSTAGRAM_PUBLISH_REJECTED",
        error: err.message,
        metaCode,
        metaSubcode: err.graph?.error_subcode,
      });
      return;
    }
    const msg = err instanceof Error ? err.message : "Erro desconhecido";
    res.status(502).json({ code: "INSTAGRAM_PUBLISH_FAILED", error: `Falha ao publicar no Instagram: ${msg}` });
  }
});

router.get("/tenants/:tenantId/content/instagram-grid", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  try {
    const { accessToken, accountId } = await getPublishingCredentials(tenantId);
    const items = await listRecentMedia(accountId, accessToken, 11);
    res.json({ connected: true, items });
  } catch (err) {
    if (err instanceof SocialPublicationError) {
      // Não conectado/token expirado — não é erro de servidor, o frontend
      // trata como "conecte o Instagram" em vez de mostrar falha.
      res.json({ connected: false, items: [] });
      return;
    }
    req.log.error({ err }, "instagram-grid: falha ao listar mídia publicada");
    res.status(502).json({ connected: false, items: [], error: "Não foi possível carregar a grade do Instagram agora." });
  }
});

/**
 * "Inteligência" de layout — motor de regras (não um agente autônomo):
 * 1. Olha o tipo dos últimos posts publicados de verdade (media_type da
 *    Graph API: IMAGE/CAROUSEL_ALBUM = Feed estático, VIDEO = Reels) e
 *    recomenda alternar quando o mesmo tipo se repete demais em seguida.
 * 2. Vasculha a Biblioteca por rascunhos de Feed enviados manualmente
 *    (imageSource "upload") que ainda não passaram pela moldura de marca
 *    — provável print/screenshot cru que vai destoar da grade.
 */
router.get("/tenants/:tenantId/content/layout-recommendation", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  let recommendedType: "feed" | "reels" | null = null;
  let reason = "";

  try {
    const { accessToken, accountId } = await getPublishingCredentials(tenantId);
    const items = await listRecentMedia(accountId, accessToken, 6);
    const recentTypes = items.map((item) => (item.mediaType === "VIDEO" ? "reels" : "feed"));
    const lastType = recentTypes[0];

    if (lastType) {
      let streak = 0;
      for (const t of recentTypes) {
        if (t === lastType) streak++;
        else break;
      }
      if (streak >= 2) {
        recommendedType = lastType === "feed" ? "reels" : "feed";
        reason = `Os últimos ${streak} posts publicados foram todos ${lastType === "feed" ? "Feed (foto)" : "Reels (vídeo)"} — publicar um ${recommendedType === "feed" ? "Feed" : "Reels"} agora quebra a repetição e dá mais variedade pra grade.`;
      } else {
        reason = "A grade já está alternando entre Feed e Reels — sem repetição pra corrigir agora.";
      }
    } else {
      reason = "Ainda não há posts publicados suficientes pra recomendar um padrão.";
    }
  } catch (err) {
    if (!(err instanceof SocialPublicationError)) {
      req.log.error({ err }, "layout-recommendation: falha ao ler grade real");
    }
    reason = "Instagram não conectado — conecte pra receber recomendação de padrão da grade.";
  }

  const libraryRows = await db
    .select({
      id: contentLibraryTable.id,
      type: contentLibraryTable.type,
      theme: contentLibraryTable.theme,
      variation: contentLibraryTable.variation,
    })
    .from(contentLibraryTable)
    .where(eq(contentLibraryTable.tenantId, tenantId))
    .orderBy(desc(contentLibraryTable.savedAt));

  const flaggedDrafts = libraryRows
    .filter((row) => {
      if (row.type !== "feed") return false;
      const v = row.variation as { imageSource?: string; framed?: boolean; imageUrl?: string };
      return v.imageSource === "upload" && !v.framed && !!v.imageUrl;
    })
    .map((row) => ({ id: row.id, theme: row.theme }));

  res.json({ recommendedType, reason, flaggedDrafts });
});

const highlightCoverBodySchema = z.object({
  label: z.string().min(1).max(30),
});

router.post("/tenants/:tenantId/content/highlight-cover", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const body = highlightCoverBodySchema.safeParse(req.body);
  if (!body.success) {
    res.status(422).json({ error: body.error.message });
    return;
  }

  const [tenant] = await db
    .select({ corPrimaria: tenantsTable.corPrimaria, logoUrl: tenantsTable.logoUrl })
    .from(tenantsTable)
    .where(eq(tenantsTable.id, tenantId))
    .limit(1);

  try {
    const cover = await generateHighlightCover({
      corPrimaria: tenant?.corPrimaria || "#A78BFA",
      logoUrl: tenant?.logoUrl || null,
      label: body.data.label,
    });

    const objectStorage = new ObjectStorageService();
    const objectPath = await objectStorage.savePrivateBuffer(cover, "image/jpeg", "highlight-cover.jpg");
    const mediaUrl = `/api/storage/objects${objectPath.replace(/^\/objects/, "")}`;

    res.json({ success: true, mediaUrl });
  } catch (err) {
    req.log.error({ err }, "highlight-cover: falha ao gerar capa");
    const msg = err instanceof Error ? err.message : "Erro desconhecido";
    res.status(502).json({ error: `Não foi possível gerar a capa: ${msg}` });
  }
});

router.delete("/tenants/:tenantId/content/:id", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const id = String(req.params["id"]);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  await db
    .delete(contentGenerationsTable)
    .where(
      and(
        eq(contentGenerationsTable.id, id),
        eq(contentGenerationsTable.tenantId, tenantId)
      )
    );

  res.json({ success: true });
});

// POST /tenants/:tenantId/content/describe-image — descreve imagem com GPT-4o Vision
router.post("/tenants/:tenantId/content/describe-image", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const bodySchema = z.object({ imageUrl: z.string().min(1) });
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.message });
    return;
  }

  try {
    const description = await describeImage(parsed.data.imageUrl, tenantId);
    res.json({ description });
  } catch (err) {
    req.log.error({ err }, "describe-image failed");
    res.status(500).json({ error: "Falha ao descrever imagem" });
  }
});

/**
 * Fallback sem IA: usa fotos reais da Biblioteca do tenant quando o provedor
 * de imagem está indisponível (ex.: créditos OpenAI esgotados, sem Replicate).
 * Melhor uma foto real do negócio do que um criativo genérico/desconexo.
 */
async function tenantPhotoFallbackUrls(
  tenantId: string,
  count: number,
  preferred?: string,
): Promise<string[]> {
  const rows = await db
    .select({ storageUrl: mediaAssetsTable.storageUrl })
    .from(mediaAssetsTable)
    .where(and(
      eq(mediaAssetsTable.tenantId, tenantId),
      eq(mediaAssetsTable.type, "image"),
      inArray(mediaAssetsTable.source, ["upload", "imported"]),
    ))
    .orderBy(desc(mediaAssetsTable.createdAt))
    .limit(Math.max(count * 3, 12));
  const urls = rows.map((row) => row.storageUrl);
  if (preferred) {
    const normalized = preferred.startsWith("/api/storage") ? preferred.slice("/api/storage".length) : preferred;
    if (normalized.startsWith("/objects/")) {
      // A foto escolhida como referência é a hero: move para a frente mesmo
      // que já esteja na lista (antes ela ficava na posição original e outra
      // foto virava a principal).
      const existingIndex = urls.indexOf(normalized);
      if (existingIndex >= 0) urls.splice(existingIndex, 1);
      urls.unshift(normalized);
    }
  }
  return urls
    .slice(0, Math.max(1, count))
    .map((url) => (url.startsWith("/api/storage") ? url : `/api/storage${url}`));
}

/** Lê bytes de uma imagem do Storage (privado) ou de uma URL pública. */
async function readStorageImage(url: string): Promise<Buffer> {
  let target = url;
  if (target.startsWith("/api/storage/objects/")) target = target.slice("/api/storage".length);
  if (target.startsWith("/objects/")) {
    target = await new ObjectStorageService().getObjectEntitySignedUrl(target, 120);
  }
  const response = await fetch(target);
  if (!response.ok) throw new Error(`Falha ao ler imagem (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Persiste os ajustes de design feitos na revisão (headline, apoio, CTA e cor).
 * Fonte única para a camada de marca e para a prévia; não consome IA.
 */
router.patch("/tenants/:tenantId/content/:contentId/design", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }
  const parsed = z.object({
    headline: z.string().trim().max(140).optional(),
    supportingText: z.string().trim().max(300).optional(),
    cta: z.string().trim().max(60).optional(),
    brandColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  }).safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.message });
    return;
  }
  const [generation] = await db
    .select({ id: contentGenerationsTable.id, result: contentGenerationsTable.result })
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
    .limit(1);
  if (!generation) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }

  const result = generation.result as Record<string, unknown>;
  const currentDesign = result["design"] && typeof result["design"] === "object" && !Array.isArray(result["design"])
    ? result["design"] as Record<string, unknown>
    : {};
  const design = { ...currentDesign, ...parsed.data, updatedAt: new Date().toISOString() };
  await db.update(contentGenerationsTable)
    .set({ result: { ...result, design } as never })
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)));
  res.json({ success: true, design });
});

/**
 * Aplica a camada de design determinística: logo, headline e CTA por código,
 * sobre a foto gerada. A IA não escreve texto — evita texto torto/embolado.
 */
router.post("/tenants/:tenantId/content/:contentId/variations/:idx/apply-brand-frame", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  const idx = Number.parseInt(String(req.params["idx"]), 10);
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }
  const parsed = z.object({
    headline: z.string().trim().max(120).optional(),
    cta: z.string().trim().max(60).optional(),
    imageIndex: z.coerce.number().int().min(0).max(9).optional(),
  }).safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(422).json({ error: parsed.error.message });
    return;
  }

  const [generation] = await db
    .select()
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
    .limit(1);
  if (!generation) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }

  const result = generation.result as {
    variations?: Array<Record<string, unknown>>;
    contextAudit?: { calendarItemId?: string; visualBrief?: Record<string, string | null> };
  };
  const variation = result.variations?.[idx];
  if (!variation) { res.status(400).json({ error: "Variação inválida" }); return; }

  const [tenant] = await db
    .select({ name: tenantsTable.name, nomeEmpresa: tenantsTable.nomeEmpresa, corPrimaria: tenantsTable.corPrimaria, logoUrl: tenantsTable.logoUrl })
    .from(tenantsTable)
    .where(eq(tenantsTable.id, tenantId))
    .limit(1);

  const brief = result.contextAudit?.visualBrief ?? {};
  const savedDesign = ((result as { design?: Record<string, unknown> }).design ?? {}) as {
    headline?: string; cta?: string; brandColor?: string;
  };
  const headline = parsed.data.headline
    || savedDesign.headline
    || brief["productName"]
    || brief["message"]
    || generation.productName
    || String(generation.theme ?? "").split("\n")[0]
    || "Novidade para você";
  const cta = parsed.data.cta || savedDesign.cta || brief["offer"] || "Saiba mais";
  const brandName = tenant?.nomeEmpresa?.trim() || tenant?.name?.trim() || "";
  const brandColor = savedDesign.brandColor || tenant?.corPrimaria || "#A78BFA";

  const originalUrls = (Array.isArray(variation["originalImageUrls"]) && (variation["originalImageUrls"] as string[]).length > 0
    ? variation["originalImageUrls"] as string[]
    : Array.isArray(variation["imageUrls"]) && (variation["imageUrls"] as string[]).length > 0
      ? variation["imageUrls"] as string[]
      : variation["imageUrl"] ? [String(variation["imageUrl"])] : []
  ).filter(Boolean);
  if (originalUrls.length === 0) {
    res.status(422).json({ error: "Esta peça ainda não tem imagem para receber a marca." });
    return;
  }

  const calendarItemId = result.contextAudit?.calendarItemId;
  const [project] = calendarItemId
    ? await db.select({ id: mediaProjectsTable.id }).from(mediaProjectsTable)
        .where(and(
          eq(mediaProjectsTable.tenantId, tenantId),
          sql`${mediaProjectsTable.context}->>'calendarItemId' = ${calendarItemId}`,
        )).limit(1)
    : [];

  let logo: Buffer | null = null;
  if (tenant?.logoUrl) {
    logo = await readStorageImage(tenant.logoUrl).catch(() => null);
  }

  try {
    const format = generation.type === "stories" ? "stories" : originalUrls.length > 1 ? "carousel" : "feed";
    const targetIndexes = parsed.data.imageIndex !== undefined
      ? [parsed.data.imageIndex]
      : originalUrls.map((_, index) => index).slice(0, 6);
    const styledByIndex = new Map<number, string>();
    for (const imageIndex of targetIndexes) {
      const url = originalUrls[imageIndex];
      if (!url) continue;
      const source = await readStorageImage(url);
      const rendered = await renderMarketingCreative({
        source,
        format,
        brandName,
        headline,
        cta,
        brandColor,
        logo,
        offer: typeof brief["offer"] === "string" ? brief["offer"] : null,
        kicker: typeof brief["productName"] === "string" && !headline.toLowerCase().includes(String(brief["productName"]).toLowerCase())
          ? brief["productName"]
          : null,
      });
      const captured = await captureGeneratedMedia({
        tenantId,
        userId: req.user?.id ?? null,
        title: `${headline} — peça com marca`,
        operation: "marketing_brand_frame",
        buffer: rendered,
        mimeType: "image/jpeg",
        type: "image",
        originalFilename: `${generation.id}-${imageIndex + 1}.jpg`,
        kind: format === "stories" ? "story" : "feed",
        projectId: project?.id,
        metadata: {
          source: "deterministic_frame",
          contentGenerationId: generation.id,
          calendarItemId: calendarItemId ?? null,
          headline,
          cta,
          imageIndex,
        },
      });
      styledByIndex.set(imageIndex, `/api/storage${captured.storageUrl}`);
    }
    const styledUrls = [...styledByIndex.values()];
    if (styledUrls.length === 0) throw new Error("Nenhuma imagem pôde ser composta.");

    const nextUrls = originalUrls.map((url, index) => styledByIndex.get(index) ?? url);
    const variations = [...(result.variations ?? [])];
    variations[idx] = {
      ...variation,
      imageStyled: true,
      framed: true,
      originalImageUrl: variation["originalImageUrl"] ?? variation["imageUrl"],
      originalImageUrls: originalUrls,
      imageUrl: nextUrls[0],
      imageUrls: nextUrls.length > 1 ? nextUrls : undefined,
      design: { headline, cta, brandColor, appliedAt: new Date().toISOString(), imageIndexes: [...styledByIndex.keys()] },
    };
    await db.update(contentGenerationsTable)
      .set({ result: { ...result, variations } as never })
      .where(eq(contentGenerationsTable.id, contentId));

    // `mediaUrl` mantém compatibilidade com o botão antigo de moldura.
    res.json({ success: true, mediaUrl: styledUrls[0], imageUrls: styledUrls, headline, cta });
  } catch (error) {
    req.log.error({ err: error, tenantId, contentId }, "apply-brand-frame falhou");
    res.status(502).json({ error: error instanceof Error ? error.message : "Não foi possível aplicar a marca na peça." });
  }
});

// POST /tenants/:tenantId/content/:contentId/variations/:idx/regenerate-image — regenera com estilo
router.post("/tenants/:tenantId/content/:contentId/variations/:idx/regenerate-image", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const contentId = String(req.params["contentId"]);
  const idx = parseInt(String(req.params["idx"]), 10);

  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" });
    return;
  }

  const bodySchema = z.object({
    style: z.string().optional(),
    observations: z.string().optional(),
    imageCount: z.coerce.number().int().min(1).max(10).default(1),
    referenceImageUrl: z.string().optional(),
  });
  if (await tenantUsesHotelPhotos(tenantId)) {
    res.status(422).json({ error: HOTEL_PHOTOS_REQUIRED, code: "HOTEL_LIBRARY_ONLY" });
    return;
  }

  const body = bodySchema.safeParse(req.body);
  if (!body.success) {
    res.status(422).json({ error: body.error.message });
    return;
  }

  const [gen] = await db
    .select()
    .from(contentGenerationsTable)
    .where(and(eq(contentGenerationsTable.id, contentId), eq(contentGenerationsTable.tenantId, tenantId)))
    .limit(1);

  if (!gen) { res.status(404).json({ error: "Conteúdo não encontrado" }); return; }
  if (gen.type === "reels") { res.status(400).json({ error: "Reels não suportam geração de imagem" }); return; }

  const [profile] = await db
    .select()
    .from(businessProfilesTable)
    .where(eq(businessProfilesTable.tenantId, tenantId));

  const format = gen.type === "stories" ? "stories" : "feed";
  const observations = (body.data.observations || body.data.style || "").slice(0, 600);
  const [tenantIdentity] = await db
    .select({ name: tenantsTable.name, nomeEmpresa: tenantsTable.nomeEmpresa })
    .from(tenantsTable)
    .where(eq(tenantsTable.id, tenantId))
    .limit(1);
  const brandName = profile?.nomeFantasia?.trim()
    || tenantIdentity?.nomeEmpresa?.trim()
    || tenantIdentity?.name?.trim()
    || "";
  const audit = (gen.result as { contextAudit?: Record<string, unknown> } | null)?.contextAudit ?? {};
  const brief = (audit["visualBrief"] ?? {}) as {
    campaignName?: string; productName?: string; audience?: string; region?: string;
    offer?: string; message?: string; contentTheme?: string;
  };
  const directionInput = {
    tenantName: tenantIdentity?.nomeEmpresa?.trim() || tenantIdentity?.name?.trim() || null,
    brandName,
    productName: gen.productName ?? brief.productName ?? null,
    theme: brief.contentTheme || gen.theme,
    vertical: profile?.vertical ?? null,
    audience: brief.audience ?? null,
    region: brief.region ?? null,
    offer: brief.offer ?? null,
    message: brief.message ?? null,
    campaignName: brief.campaignName ?? null,
  };
  try {
    let imageUrls: string[] = [];
    let fallbackWarning = "";
    try {
      imageUrls = await generateImagesForContent(
        { ...(profile ?? {}), ...(brandName ? { nomeFantasia: brandName } : {}) },
        tenantId,
        directionInput.theme,
        directionInput.productName ?? undefined,
        format,
        body.data.imageCount,
        undefined,
        body.data.referenceImageUrl,
        observations,
        format === "stories" ? "9:16" : "1:1",
        directionInput,
      );
    } catch (generationError) {
      imageUrls = await tenantPhotoFallbackUrls(tenantId, body.data.imageCount, body.data.referenceImageUrl);
      if (imageUrls.length === 0) throw generationError;
      fallbackWarning = "A geração de imagem por IA está indisponível no momento; usamos fotos reais da Biblioteca do negócio.";
      req.log.warn({ err: generationError, tenantId, contentId }, "regenerate-image: fallback para fotos reais");
    }

    const variations = [...gen.result.variations] as (typeof gen.result.variations[number] & { imageUrl?: string; imageUrls?: string[]; imageSource?: "ai" | "upload" })[];
    if (!variations[idx]) { res.status(400).json({ error: "Variação inválida" }); return; }

    variations[idx] = {
      ...variations[idx],
      imageUrl: imageUrls[0],
      imageUrls: imageUrls.length > 1 ? imageUrls : undefined,
      imageSource: fallbackWarning ? "upload" : "ai",
    } as typeof variations[number];

    await db
      .update(contentGenerationsTable)
      .set({ result: { variations } })
      .where(eq(contentGenerationsTable.id, contentId));

    res.json({
      success: true,
      imageUrls,
      ...(fallbackWarning ? { fallback: true, warning: fallbackWarning } : {}),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Falha ao regenerar imagem";
    res.status(502).json({ error: msg });
  }
});

// ── Melhorar texto ────────────────────────────────────────────────────────────

const improveBodySchema = z.object({
  type: z.enum(["feed", "stories", "reels", "linkedin", "youtube", "tiktok"]),
  variation: z.record(z.string(), z.unknown()),
  theme: z.string().optional().nullable(),
});

router.post("/tenants/:tenantId/content/improve", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" }); return;
  }
  const parsed = improveBodySchema.safeParse(req.body);
  if (!parsed.success) { res.status(422).json({ error: parsed.error.message }); return; }
  try {
    const { type, variation, theme } = parsed.data;
    if (type === "tiktok") {
      res.status(422).json({ error: "Melhoria de texto para TikTok ainda não é suportada por este motor." });
      return;
    }
    const { variation: improved, tokensUsed } = await improveVariationText(
      tenantId, type, variation as Parameters<typeof improveVariationText>[2], theme ?? undefined,
    );
    res.json({ variation: improved, tokensUsed });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Falha ao melhorar texto";
    res.status(502).json({ error: msg });
  }
});

// ── Biblioteca de Conteúdo ─────────────────────────────────────────────────────

const libraryBodySchema = z.object({
  type: z.enum(["feed", "stories", "reels", "linkedin", "youtube", "tiktok"]),
  variation: z.any(),
  theme: z.string().optional().nullable(),
  title: z.string().optional().nullable(),
});

router.post("/tenants/:tenantId/content/library", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" }); return;
  }
  const parsed = libraryBodySchema.safeParse(req.body);
  if (!parsed.success) { res.status(422).json({ error: parsed.error.message }); return; }
  const { type, variation, theme, title } = parsed.data;
  const [row] = await db
    .insert(contentLibraryTable)
    .values({ id: crypto.randomUUID(), tenantId, type, variation, theme: theme ?? null, title: title ?? null })
    .returning();
  res.json(row);
});

router.get("/tenants/:tenantId/content/library", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" }); return;
  }
  const [items, generations] = await Promise.all([
    db
      .select()
      .from(contentLibraryTable)
      .where(eq(contentLibraryTable.tenantId, tenantId))
      .orderBy(desc(contentLibraryTable.savedAt)),
    db
      .select({
        id: contentGenerationsTable.id,
        type: contentGenerationsTable.type,
        theme: contentGenerationsTable.theme,
        result: contentGenerationsTable.result,
      })
      .from(contentGenerationsTable)
      .where(eq(contentGenerationsTable.tenantId, tenantId))
      .orderBy(desc(contentGenerationsTable.createdAt))
      .limit(100),
  ]);

  const enrichedItems = items.map((item) => {
    const serializedVariation = JSON.stringify(item.variation);
    let fallback: { id: string; variationIndex: number } | null = null;

    for (const generation of generations) {
      if (generation.type !== item.type) continue;
      const variations = Array.isArray(generation.result?.variations) ? generation.result.variations : [];
      const exactIndex = variations.findIndex((variation) => JSON.stringify(variation) === serializedVariation);
      if (exactIndex >= 0) {
        return { ...item, contentGenerationId: generation.id, variationIndex: exactIndex };
      }
      if (!fallback && generation.theme === item.theme && variations.length > 0) {
        fallback = { id: generation.id, variationIndex: 0 };
      }
    }

    return {
      ...item,
      contentGenerationId: fallback?.id ?? null,
      variationIndex: fallback?.variationIndex ?? null,
    };
  });

  res.json({ items: enrichedItems });
});

router.delete("/tenants/:tenantId/content/library/:id", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const id = String(req.params["id"]);
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" }); return;
  }
  await db
    .delete(contentLibraryTable)
    .where(and(eq(contentLibraryTable.id, id), eq(contentLibraryTable.tenantId, tenantId)));
  res.json({ success: true });
});

// ── Content Studio Uploads (Passo 3) ─────────────────────────────────────────

const uploadRegisterSchema = z.object({
  sessionId: z.string().min(1),
  fileUrl: z.string().min(1),
  purpose: z.enum(["style_reference", "post_material"]).default("style_reference"),
});

router.post("/tenants/:tenantId/content/uploads", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" }); return;
  }
  const parsed = uploadRegisterSchema.safeParse(req.body);
  if (!parsed.success) { res.status(422).json({ error: parsed.error.message }); return; }
  const { sessionId, fileUrl, purpose } = parsed.data;
  const [row] = await db
    .insert(contentStudioUploadsTable)
    .values({ id: crypto.randomUUID(), tenantId, sessionId, fileUrl, purpose })
    .returning();
  res.json(row);
});

router.get("/tenants/:tenantId/content/uploads", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" }); return;
  }
  const sessionId = String(req.query["sessionId"] ?? "");
  if (!sessionId) { res.status(422).json({ error: "sessionId obrigatório" }); return; }
  const rows = await db
    .select()
    .from(contentStudioUploadsTable)
    .where(and(eq(contentStudioUploadsTable.tenantId, tenantId), eq(contentStudioUploadsTable.sessionId, sessionId)))
    .orderBy(contentStudioUploadsTable.createdAt);
  res.json(rows);
});

router.patch("/tenants/:tenantId/content/uploads/:id", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const id = String(req.params["id"]);
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" }); return;
  }
  const parsed = z.object({ purpose: z.enum(["style_reference", "post_material"]) }).safeParse(req.body);
  if (!parsed.success) { res.status(422).json({ error: parsed.error.message }); return; }
  const [row] = await db
    .update(contentStudioUploadsTable)
    .set({ purpose: parsed.data.purpose })
    .where(and(eq(contentStudioUploadsTable.id, id), eq(contentStudioUploadsTable.tenantId, tenantId)))
    .returning();
  if (!row) { res.status(404).json({ error: "Upload não encontrado" }); return; }
  res.json(row);
});

router.delete("/tenants/:tenantId/content/uploads/:id", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const id = String(req.params["id"]);
  if (req.user?.platformRole !== "super_admin" && req.user?.tenantId !== tenantId) {
    res.status(403).json({ error: "Acesso negado" }); return;
  }
  await db
    .delete(contentStudioUploadsTable)
    .where(and(eq(contentStudioUploadsTable.id, id), eq(contentStudioUploadsTable.tenantId, tenantId)));
  res.json({ success: true });
});

export default router;
