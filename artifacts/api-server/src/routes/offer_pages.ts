import { Router, type IRouter, type Request, type Response } from "express";
import multer from "multer";
import type {
  OfferPageBrandSnapshot,
  OfferPageData,
  OfferPageFieldSource,
  OfferPageRevisionConfig,
  OfferPageType,
  OfferPageValidation,
} from "@workspace/db";
import { requireSameTenanOrSuperAdmin } from "../middlewares/auth.js";
import { ObjectStorageService } from "../lib/objectStorage.js";
import { scopedQuery, tenantContextMiddleware, withTenantClient } from "../lib/tenant-context.js";
import {
  approveBrandProfile,
  loadBrandProfileSource,
  resolveBrandProfile,
  suggestBrandPaletteFromLogo,
  type ResolvedBrandProfile,
} from "../services/offer-page-brand.js";
import {
  applyDocumentFields,
  extractOfferFromDocument,
  extractTextFromDocument,
} from "../services/offer-page-document.js";
import {
  buildOfferPageHtml,
  deterministicOfferCopy,
  generateOfferCopyWithAI,
  getPendingOfferFields,
  type OfferPageCopy,
} from "../services/offer-page-generator.js";
import {
  listOfferSources,
  loadOfferForSource,
  mergeOfferPatch,
  normalizeOfferData,
  normalizePageType,
  offerReference,
  resolveOfferCta,
  type ResolvedCta,
  uniqueSlug,
} from "../services/offer-page-offer.js";
import { compareRevisionConfigs, reapplyOfferPage, summarizeRevisionDiff } from "../services/offer-page-revisions.js";
import { slugify } from "../services/offer-page-tokens.js";

function revisionCta(cta: ResolvedCta, reference: string): OfferPageRevisionConfig["cta"] {
  return {
    label: cta.label,
    destination: cta.destination ?? "",
    channel: cta.channel,
    reference,
  };
}

const router: IRouter = Router();
const publicRouter: IRouter = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
});
const offerPageStorage = new ObjectStorageService();

router.use("/tenants/:tenantId/offer-pages", requireSameTenanOrSuperAdmin());
router.use("/tenants/:tenantId/offer-pages", tenantContextMiddleware);

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function stringList(value: unknown, max = 40): string[] {
  return (Array.isArray(value) ? value : [])
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, max);
}

function userId(req: Request): string | null {
  return req.user?.sub ?? null;
}

function isTenantAdmin(req: Request): boolean {
  return req.user?.platformRole === "super_admin"
    || req.user?.platformRole === "tenant_admin"
    || req.user?.userFunction === "administrador";
}

function baseOrigin(req: Request): string {
  const forwardedProto = text(req.headers["x-forwarded-proto"])?.split(",")[0]?.trim();
  const proto = forwardedProto || req.protocol || "https";
  const forwardedHost = text(req.headers["x-forwarded-host"])?.split(",")[0]?.trim();
  const host = forwardedHost || req.headers.host || "app.appvendorai.com";
  return `${proto}://${host}`;
}

function publicPath(slug: string): string {
  return `/oferta/${slug}`;
}

function pageTypeOf(value: unknown): OfferPageType {
  return normalizePageType(value);
}

function jsonOffer(value: unknown): OfferPageData {
  return normalizeOfferData(value);
}

function status(res: Response, code: number, message: string, extra: Record<string, unknown> = {}) {
  return res.status(code).json({ error: message, ...extra });
}

async function fetchPage(tenantId: string, pageId: string) {
  const result = await scopedQuery(
    `SELECT * FROM offer_pages WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
    [tenantId, pageId],
  ) as { rows: any[] };
  return result.rows[0] ?? null;
}

function mapPage(row: any) {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    name: String(row.name ?? ""),
    slug: String(row.slug ?? ""),
    status: String(row.status ?? "draft"),
    pageType: pageTypeOf(row.page_type),
    sourceType: String(row.source_type ?? "manual"),
    sourceId: row.source_id ? String(row.source_id) : null,
    sourceVersion: row.source_version ? String(row.source_version) : null,
    offer: jsonOffer(row.offer_data),
    fieldSources: record(row.field_sources) as Record<string, OfferPageFieldSource>,
    brandSnapshot: row.brand_snapshot ?? null,
    draftRevisionId: row.draft_revision_id ? String(row.draft_revision_id) : null,
    publishedRevisionId: row.published_revision_id ? String(row.published_revision_id) : null,
    publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
    publicPath: publicPath(String(row.slug ?? "")),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

function mapRevision(row: any, includeHtml = false) {
  return {
    id: String(row.id),
    pageId: String(row.page_id),
    revisionNumber: Number(row.revision_number ?? 0),
    kind: String(row.kind ?? "preview") as "preview" | "published",
    state: String(row.state ?? "draft"),
    config: row.config as OfferPageRevisionConfig,
    validation: row.validation as OfferPageValidation | null,
    parentRevisionId: row.parent_revision_id ? String(row.parent_revision_id) : null,
    approvedAt: row.approved_at ? new Date(row.approved_at).toISOString() : null,
    publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    ...(includeHtml ? { html: String(row.html ?? "") } : {}),
  };
}

async function fetchRevision(tenantId: string, pageId: string, revisionId: string) {
  const result = await scopedQuery(
    `SELECT * FROM offer_page_revisions
      WHERE tenant_id = $1 AND page_id = $2 AND id = $3
      LIMIT 1`,
    [tenantId, pageId, revisionId],
  ) as { rows: any[] };
  return result.rows[0] ?? null;
}

async function nextRevisionNumber(pageId: string): Promise<number> {
  const result = await scopedQuery(
    `SELECT COALESCE(MAX(revision_number), 0) + 1 AS next FROM offer_page_revisions WHERE page_id = $1`,
    [pageId],
  );
  return Number(result.rows[0]?.next ?? 1);
}

async function insertRevision(input: {
  tenantId: string;
  pageId: string;
  kind: "preview" | "published";
  state: "draft" | "approved" | "published" | "restored";
  config: OfferPageRevisionConfig;
  html: string;
  validation: OfferPageValidation;
  parentRevisionId?: string | null;
  approvedAt?: Date | null;
  publishedAt?: Date | null;
  createdByUserId: string | null;
  revisionNumber?: number;
}) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const revisionNumber = input.revisionNumber ?? (await nextRevisionNumber(input.pageId));
    try {
      const result = await scopedQuery(
        `INSERT INTO offer_page_revisions
          (id, tenant_id, page_id, revision_number, kind, state, config, html, validation, parent_revision_id, created_by_user_id, approved_at, published_at, created_at)
         VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10, $11, $12, NOW())
         RETURNING *`,
        [
          input.tenantId,
          input.pageId,
          revisionNumber,
          input.kind,
          input.state,
          JSON.stringify(input.config),
          input.html,
          JSON.stringify(input.validation),
          input.parentRevisionId ?? null,
          input.createdByUserId,
          input.approvedAt ?? null,
          input.publishedAt ?? null,
        ],
      );
      return result.rows[0];
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "23505" && attempt < 2) continue;
      throw error;
    }
  }
  throw new Error("Não foi possível registrar a revisão");
}

function snapshotOfBrand(brand: ResolvedBrandProfile): OfferPageBrandSnapshot & {
  companyName: string;
  segment: string | null;
  site: string | null;
} {
  return {
    ...brand,
    media: brand.approvedMedia,
    companyName: brand.companyName,
    segment: brand.segment,
    site: brand.site,
  };
}

function buildDocument(input: {
  pageSlug: string;
  pageType: OfferPageType;
  offer: OfferPageData;
  brand: OfferPageBrandSnapshot & { companyName?: string; segment?: string | null; site?: string | null };
  copy: OfferPageCopy;
  fieldSources: Record<string, OfferPageFieldSource>;
  generatedBy: "ai" | "deterministic";
  aiNotes?: string[];
  published?: boolean;
}) {
  return buildOfferPageHtml({
    pageSlug: input.pageSlug,
    pageType: input.pageType,
    offer: input.offer,
    brand: input.brand,
    copy: input.copy,
    fieldSources: input.fieldSources,
    generatedBy: input.generatedBy,
    aiNotes: input.aiNotes,
    published: input.published,
  });
}

async function rebuildRevision(pageSlug: string, config: OfferPageRevisionConfig, published = false) {
  const copy: OfferPageCopy = {
    title: config.offer.title,
    subtitle: config.offer.subtitle ?? null,
    description: config.offer.description ?? null,
    ctaLabel: config.cta.label || "Falar com a equipe",
  };
  const document = buildDocument({
    pageSlug,
    pageType: config.pageType,
    offer: config.offer,
    brand: config.brand,
    copy,
    fieldSources: config.fieldSources,
    generatedBy: config.generatedBy,
    aiNotes: config.aiNotes,
    published,
  });
  const nextConfig: OfferPageRevisionConfig = { ...config, cta: revisionCta(document.cta, offerReference(config.offer, pageSlug)) };
  return { document, config: nextConfig };
}

function serializeContext(brand: ResolvedBrandProfile) {
  return {
    identityState: brand.identityState,
    brandKitId: brand.brandKitId,
    brandKitUpdatedAt: brand.brandKitUpdatedAt,
    logoAssetId: brand.logoAssetId,
    logoUrl: brand.logoUrl,
    logoBackdrop: brand.logoBackdrop ?? null,
    palette: brand.palette,
    primaryColor: brand.primaryColor,
    secondaryColor: brand.secondaryColor,
    accentColor: brand.accentColor,
    typography: brand.typography,
    toneOfVoice: brand.toneOfVoice,
    approvedAt: brand.approvedAt,
    companyName: brand.companyName,
    segment: brand.segment,
    site: brand.site,
    contact: brand.contact,
    location: brand.location,
    officialContactSource: brand.officialContactSource,
    suggestions: brand.suggestions,
    mediaAssetIds: brand.mediaAssetIds,
    approvedMedia: brand.approvedMedia,
    availableMedia: brand.availableMedia,
    pending: brand.pending,
  };
}

router.get("/tenants/:tenantId/offer-pages/context", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const [source, sources] = await Promise.all([
    loadBrandProfileSource(tenantId),
    listOfferSources(tenantId),
  ]);
  const brand = resolveBrandProfile(source, { baseOrigin: baseOrigin(req) });
  res.json({
    brand: serializeContext(brand),
    sources,
    permissions: { canEdit: true, canPublish: isTenantAdmin(req) },
  });
});

router.get("/tenants/:tenantId/offer-pages", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const result = await scopedQuery(
    `SELECT p.*,
            d.revision_number AS draft_number,
            d.validation AS draft_validation,
            d.state AS draft_state,
            pub.revision_number AS published_number,
            pub.published_at AS published_revision_at
       FROM offer_pages p
       LEFT JOIN offer_page_revisions d ON d.id = p.draft_revision_id AND d.tenant_id = p.tenant_id
       LEFT JOIN offer_page_revisions pub ON pub.id = p.published_revision_id AND pub.tenant_id = p.tenant_id
      WHERE p.tenant_id = $1
      ORDER BY p.updated_at DESC
      LIMIT 200`,
    [tenantId],
  );
  res.json({
    pages: result.rows.map((row) => ({
      ...mapPage(row),
      draftNumber: row.draft_number ? Number(row.draft_number) : null,
      draftState: row.draft_state ? String(row.draft_state) : null,
      publishedNumber: row.published_number ? Number(row.published_number) : null,
      publishedRevisionAt: row.published_revision_at ? new Date(row.published_revision_at).toISOString() : null,
      blockers: Array.isArray(record(row.draft_validation).blockers) ? record(row.draft_validation).blockers : [],
      warnings: Array.isArray(record(row.draft_validation).warnings) ? record(row.draft_validation).warnings : [],
    })),
    permissions: { canEdit: true, canPublish: isTenantAdmin(req) },
  });
});

router.post("/tenants/:tenantId/offer-pages", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const body = record(req.body);
  const sourceType = body["sourceType"] === "pacote" || body["sourceType"] === "campanha"
    ? body["sourceType"]
    : "manual";
  const sourceId = text(body["sourceId"]);
  if (sourceType !== "manual" && !sourceId) {
    return status(res, 422, "Selecione o pacote ou a campanha de origem.");
  }

  let built: { offer: OfferPageData; fieldSources: Record<string, OfferPageFieldSource>; name: string; sourceVersion: string | null } | null = null;
  if (sourceType !== "manual") {
    try {
      built = await loadOfferForSource(tenantId, sourceType, sourceId);
    } catch (error) {
      return status(res, 404, error instanceof Error ? error.message : "Oferta não encontrada");
    }
  }
  const offer = built?.offer ?? { title: text(body["name"]) ?? "", inclusions: [], conditions: [], dailyRates: [] };
  const name = text(body["name"]) ?? built?.name ?? "Nova página de oferta";
  const brand = resolveBrandProfile(await loadBrandProfileSource(tenantId), { baseOrigin: baseOrigin(req) });
  const pageType = pageTypeOf(body["pageType"] ?? (brand.identityState === "approved" ? "pacote_completo" : "captacao_interesse"));

  let slug = text(body["slug"]) ? slugify(String(body["slug"])) : uniqueSlug(name);
  if (!slug) slug = uniqueSlug(name);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const inserted = await scopedQuery(
        `INSERT INTO offer_pages
          (id, tenant_id, name, slug, status, page_type, source_type, source_id, source_version, offer_data, field_sources, brand_snapshot, created_by_user_id, created_at, updated_at)
         VALUES (gen_random_uuid()::text, $1, $2, $3, 'draft', $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11, NOW(), NOW())
         RETURNING *`,
        [
          tenantId,
          name,
          slug,
          pageType,
          sourceType,
          sourceId,
          built?.sourceVersion ?? null,
          JSON.stringify(offer),
          JSON.stringify(built?.fieldSources ?? {}),
          JSON.stringify(snapshotOfBrand(brand)),
          userId(req),
        ],
      );
      return res.status(201).json({ page: mapPage(inserted.rows[0]), publicPath: publicPath(slug) });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "23505") {
        slug = uniqueSlug(name);
        continue;
      }
      throw error;
    }
  }
  return status(res, 409, "Não foi possível reservar um endereço público para esta página.");
});

router.get("/tenants/:tenantId/offer-pages/:pageId", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");

  const revisions = await scopedQuery(
    `SELECT id, page_id, revision_number, kind, state, validation, parent_revision_id, approved_at, published_at, created_at
       FROM offer_page_revisions
      WHERE tenant_id = $1 AND page_id = $2
      ORDER BY revision_number DESC
      LIMIT 50`,
    [tenantId, page.id],
  );
  const brand = resolveBrandProfile(await loadBrandProfileSource(tenantId), { baseOrigin: baseOrigin(req) });
  const currentRevision = page.draft_revision_id
    ? await fetchRevision(tenantId, page.id, String(page.draft_revision_id))
    : null;

  return res.json({
    page: mapPage(page),
    brand: serializeContext(brand),
    revisions: revisions.rows.map((row) => mapRevision(row)),
    draftRevision: currentRevision ? mapRevision(currentRevision, true) : null,
    pending: getPendingOfferFields({
      pageType: pageTypeOf(page.page_type),
      offer: jsonOffer(page.offer_data),
      brand,
      fieldSources: record(page.field_sources) as Record<string, OfferPageFieldSource>,
    }),
    permissions: { canEdit: true, canPublish: isTenantAdmin(req) },
  });
});

router.patch("/tenants/:tenantId/offer-pages/:pageId/draft", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  const body = record(req.body);

  const offerPatch = body["offer"];
  const currentOffer = jsonOffer(page.offer_data);
  const merged = offerPatch !== undefined
    ? mergeOfferPatch(currentOffer, offerPatch, { manual: body["markManual"] !== false })
    : { offer: currentOffer, changedFields: [], manualFields: [] };
  const fieldSources = { ...(record(page.field_sources) as Record<string, OfferPageFieldSource>) };
  for (const field of merged.manualFields) fieldSources[field] = "manual";
  for (const [field, value] of Object.entries(record(body["fieldSources"]))) {
    if (typeof value === "string") fieldSources[field] = value as OfferPageFieldSource;
  }
  const nextName = text(body["name"]) ?? String(page.name ?? "");
  const nextType = body["pageType"] !== undefined ? pageTypeOf(body["pageType"]) : pageTypeOf(page.page_type);

  const updated = await scopedQuery(
    `UPDATE offer_pages
        SET name = $3, page_type = $4, offer_data = $5::jsonb, field_sources = $6::jsonb, updated_at = NOW()
      WHERE tenant_id = $1 AND id = $2
      RETURNING *`,
    [tenantId, page.id, nextName, nextType, JSON.stringify(merged.offer), JSON.stringify(fieldSources)],
  );

  return res.json({
    page: mapPage(updated.rows[0]),
    changedFields: merged.changedFields,
    manualFields: merged.manualFields,
  });
});

router.post("/tenants/:tenantId/offer-pages/:pageId/generate", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  const body = record(req.body);
  const pageType = pageTypeOf(body["pageType"] ?? page.page_type);
  const baseOffer = jsonOffer(page.offer_data);
  const patch = body["offer"];
  const merged = patch !== undefined ? mergeOfferPatch(baseOffer, patch, { manual: false }) : { offer: baseOffer, manualFields: [], changedFields: [] };
  const fieldSources = {
    ...(record(page.field_sources) as Record<string, OfferPageFieldSource>),
  };
  for (const field of merged.changedFields) fieldSources[field] = "manual";

  const brand = resolveBrandProfile(await loadBrandProfileSource(tenantId), { baseOrigin: baseOrigin(req) });
  if (!brand.contact.whatsapp) {
    // Sem canal oficial a página não tem CTA; a validação devolve o blocker.
  }
  const snapshot = snapshotOfBrand(brand);

  let copyResult: { copy: OfferPageCopy; generatedBy: "ai" | "deterministic"; notes: string[] };
  if (body["useAI"] === false) {
    copyResult = {
      copy: deterministicOfferCopy(pageType, merged.offer, snapshot),
      generatedBy: "deterministic",
      notes: [],
    };
  } else {
    copyResult = await generateOfferCopyWithAI({
      tenantId,
      pageType,
      offer: merged.offer,
      brand: snapshot,
    });
  }

  const document = buildDocument({
    pageSlug: String(page.slug),
    pageType,
    offer: merged.offer,
    brand: snapshot,
    copy: copyResult.copy,
    fieldSources,
    generatedBy: copyResult.generatedBy,
    aiNotes: copyResult.notes,
  });

  const previous = page.draft_revision_id
    ? await fetchRevision(tenantId, page.id, String(page.draft_revision_id))
    : null;
  const previousConfig = previous?.config as OfferPageRevisionConfig | undefined;
  const manualFromSources = Object.entries(fieldSources)
    .filter(([, source]) => source === "manual")
    .map(([field]) => field);
  const manualFields = [...new Set([
    ...(previousConfig?.manualFields ?? []),
    ...manualFromSources,
    ...merged.changedFields,
  ])];

  const config: OfferPageRevisionConfig = {
    pageType,
    offer: merged.offer,
    brand: snapshot,
    sourceRef: { type: String(page.source_type), id: page.source_id ? String(page.source_id) : null, version: page.source_version ? String(page.source_version) : null },
    fieldSources,
    manualFields,
    cta: revisionCta(document.cta, offerReference(merged.offer, String(page.slug))),
    generatedBy: copyResult.generatedBy,
    aiNotes: copyResult.notes,
  };

  const revision = await insertRevision({
    tenantId,
    pageId: page.id,
    kind: "preview",
    state: "draft",
    config,
    html: document.html,
    validation: document.validation,
    createdByUserId: userId(req),
  });

  const updated = await scopedQuery(
    `UPDATE offer_pages
        SET page_type = $3, offer_data = $4::jsonb, field_sources = $5::jsonb, brand_snapshot = $6::jsonb,
            draft_revision_id = $7, updated_at = NOW()
      WHERE tenant_id = $1 AND id = $2
      RETURNING *`,
    [
      tenantId,
      page.id,
      pageType,
      JSON.stringify(merged.offer),
      JSON.stringify(fieldSources),
      JSON.stringify(snapshot),
      revision.id,
    ],
  );

  return res.status(201).json({
    page: mapPage(updated.rows[0]),
    revision: mapRevision(revision, true),
    pending: getPendingOfferFields({ pageType, offer: merged.offer, brand: snapshot, fieldSources }),
    cta: document.cta,
    copy: document.copy,
    manualFields,
  });
});

router.post("/tenants/:tenantId/offer-pages/:pageId/reapply", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  const body = record(req.body);

  const revisionId = text(body["revisionId"]) ?? (page.draft_revision_id ? String(page.draft_revision_id) : null);
  const previous = revisionId ? await fetchRevision(tenantId, page.id, revisionId) : null;
  if (!previous) {
    return status(res, 422, "Gere uma prévia antes de reaplicar marca e dados.");
  }
  const previousConfig = previous.config as OfferPageRevisionConfig;

  let offer = jsonOffer(page.offer_data);
  let fieldSources = record(page.field_sources) as Record<string, OfferPageFieldSource>;
  if (page.source_type !== "manual" && page.source_id) {
    try {
      const fresh = await loadOfferForSource(tenantId, page.source_type, String(page.source_id));
      if (fresh) {
        offer = fresh.offer;
        fieldSources = { ...fieldSources, ...fresh.fieldSources };
      }
    } catch {
      // Fonte removida: mantém o snapshot atual e sinaliza como pendência.
    }
  }

  const brand = snapshotOfBrand(resolveBrandProfile(await loadBrandProfileSource(tenantId), { baseOrigin: baseOrigin(req) }));
  const provisionalCta = resolveOfferCta({
    offer,
    brand,
    pageReference: offerReference(offer, String(page.slug)),
    pageType: pageTypeOf(page.page_type),
  });
  const reapplied = reapplyOfferPage({
    previous: previousConfig,
    brand,
    offer,
    fieldSources,
    cta: revisionCta({ ...provisionalCta, label: previousConfig.cta.label || provisionalCta.label }, offerReference(offer, String(page.slug))),
  });
  reapplied.config.sourceRef = {
    type: String(page.source_type),
    id: page.source_id ? String(page.source_id) : null,
    version: page.source_version ? String(page.source_version) : null,
  };
  const document = await rebuildRevision(String(page.slug), reapplied.config);

  const revision = await insertRevision({
    tenantId,
    pageId: page.id,
    kind: "preview",
    state: "draft",
    config: document.config,
    html: document.document.html,
    validation: document.document.validation,
    parentRevisionId: previous.id,
    createdByUserId: userId(req),
  });

  await scopedQuery(
    `UPDATE offer_pages
        SET brand_snapshot = $3::jsonb, offer_data = $4::jsonb, field_sources = $5::jsonb,
            draft_revision_id = $6, updated_at = NOW()
      WHERE tenant_id = $1 AND id = $2`,
    [
      tenantId,
      page.id,
      JSON.stringify(reapplied.config.brand),
      JSON.stringify(reapplied.config.offer),
      JSON.stringify(reapplied.config.fieldSources),
      revision.id,
    ],
  );

  return res.status(201).json({
    revision: mapRevision(revision, true),
    changes: reapplied.changes,
    preserved: reapplied.preserved,
    manualFields: reapplied.manualFields,
    summary: summarizeRevisionDiff([...reapplied.changes, ...reapplied.preserved]),
    pending: getPendingOfferFields({
      pageType: reapplied.config.pageType,
      offer: reapplied.config.offer,
      brand: reapplied.config.brand,
      fieldSources: reapplied.config.fieldSources,
    }),
  });
});

router.post("/tenants/:tenantId/offer-pages/:pageId/revisions/:revisionId/approve", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  if (!isTenantAdmin(req)) return status(res, 403, "Somente o administrador do tenant pode aprovar a prévia.");
  const revision = await fetchRevision(tenantId, page.id, String(req.params["revisionId"]));
  if (!revision) return status(res, 404, "Revisão não encontrada");
  if (revision.kind !== "preview") return status(res, 422, "Somente prévias podem ser aprovadas.");
  if (revision.state === "approved") {
    return res.json({ revision: mapRevision(revision), validation: revision.validation });
  }

  const rebuilt = await rebuildRevision(String(page.slug), revision.config as OfferPageRevisionConfig);
  if (!rebuilt.document.validation.ok) {
    return status(res, 422, "A prévia ainda tem pendências impeditivas.", {
      validation: rebuilt.document.validation,
      pending: getPendingOfferFields({
        pageType: rebuilt.config.pageType,
        offer: rebuilt.config.offer,
        brand: rebuilt.config.brand,
        fieldSources: rebuilt.config.fieldSources,
      }),
    });
  }

  const updated = await scopedQuery(
    `UPDATE offer_page_revisions
        SET html = $3, validation = $4::jsonb, config = $5::jsonb, state = 'approved', approved_at = NOW()
      WHERE tenant_id = $1 AND id = $2
      RETURNING *`,
    [
      tenantId,
      revision.id,
      rebuilt.document.html,
      JSON.stringify(rebuilt.document.validation),
      JSON.stringify(rebuilt.config),
    ],
  );
  await scopedQuery(
    `UPDATE offer_pages SET draft_revision_id = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
    [tenantId, page.id, revision.id],
  );
  return res.json({ revision: mapRevision(updated.rows[0], true), validation: rebuilt.document.validation });
});

router.post("/tenants/:tenantId/offer-pages/:pageId/publish", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  if (!isTenantAdmin(req)) return status(res, 403, "Somente o administrador do tenant pode publicar.");
  const body = record(req.body);
  const revisionId = text(body["revisionId"]) ?? (page.draft_revision_id ? String(page.draft_revision_id) : null);
  const revision = revisionId ? await fetchRevision(tenantId, page.id, revisionId) : null;
  if (!revision) return status(res, 422, "Aprove uma prévia antes de publicar.");
  if (revision.kind !== "preview" || revision.state !== "approved") {
    return status(res, 422, "A prévia precisa estar aprovada antes da publicação.");
  }

  const rebuilt = await rebuildRevision(String(page.slug), revision.config as OfferPageRevisionConfig, true);
  if (!rebuilt.document.validation.ok) {
    return status(res, 422, "A revisão aprovada ficou inválida e precisa de uma nova prévia.", {
      validation: rebuilt.document.validation,
    });
  }

  const published = await insertRevision({
    tenantId,
    pageId: page.id,
    kind: "published",
    state: "published",
    config: rebuilt.config,
    html: rebuilt.document.html,
    validation: rebuilt.document.validation,
    parentRevisionId: revision.id,
    approvedAt: revision.approved_at ? new Date(revision.approved_at) : new Date(),
    publishedAt: new Date(),
    createdByUserId: userId(req),
  });

  await scopedQuery(
    `UPDATE offer_page_revisions
        SET state = 'superseded'
      WHERE tenant_id = $1 AND page_id = $2 AND kind = 'published' AND id <> $3 AND state = 'published'`,
    [tenantId, page.id, published.id],
  );

  const updated = await scopedQuery(
    `UPDATE offer_pages
        SET status = 'published', published_revision_id = $3, published_at = NOW(), updated_at = NOW()
      WHERE tenant_id = $1 AND id = $2
      RETURNING *`,
    [tenantId, page.id, published.id],
  );

  return res.status(201).json({
    page: mapPage(updated.rows[0]),
    publishedRevision: mapRevision(published, true),
    publicPath: publicPath(String(page.slug)),
    publicUrl: `${baseOrigin(req)}${publicPath(String(page.slug))}`,
  });
});

router.post("/tenants/:tenantId/offer-pages/:pageId/revisions/:revisionId/restore", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  const source = await fetchRevision(tenantId, page.id, String(req.params["revisionId"]));
  if (!source) return status(res, 404, "Revisão não encontrada");

  const restoredDocument = await rebuildRevision(String(page.slug), source.config as OfferPageRevisionConfig);
  const restored = await insertRevision({
    tenantId,
    pageId: page.id,
    kind: "preview",
    state: "restored",
    config: restoredDocument.config,
    html: restoredDocument.document.html,
    validation: restoredDocument.document.validation,
    parentRevisionId: source.id,
    createdByUserId: userId(req),
  });
  await scopedQuery(
    `UPDATE offer_pages SET draft_revision_id = $3, updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
    [tenantId, page.id, restored.id],
  );
  return res.status(201).json({ revision: mapRevision(restored, true) });
});

router.get("/tenants/:tenantId/offer-pages/:pageId/revisions/:revisionId", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  const revision = await fetchRevision(tenantId, page.id, String(req.params["revisionId"]));
  if (!revision) return status(res, 404, "Revisão não encontrada");
  return res.json({ revision: mapRevision(revision, true) });
});

router.get("/tenants/:tenantId/offer-pages/:pageId/diff", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  const fromId = text(req.query["from"]) ?? (page.published_revision_id ? String(page.published_revision_id) : null);
  const toId = text(req.query["to"]) ?? (page.draft_revision_id ? String(page.draft_revision_id) : null);
  if (!fromId || !toId) return status(res, 422, "Selecione duas revisões para comparar.");
  const [from, to] = await Promise.all([
    fetchRevision(tenantId, page.id, fromId),
    fetchRevision(tenantId, page.id, toId),
  ]);
  if (!from || !to) return status(res, 404, "Revisão não encontrada");
  const diffs = compareRevisionConfigs(
    from.config as OfferPageRevisionConfig,
    to.config as OfferPageRevisionConfig,
  );
  return res.json({
    from: mapRevision(from),
    to: mapRevision(to),
    diffs,
    summary: summarizeRevisionDiff(diffs),
  });
});

router.post("/tenants/:tenantId/offer-pages/:pageId/document", upload.single("file"), async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  const body = record(req.body);
  const file = req.file;
  const fileName = file?.originalname ?? text(body["fileName"]) ?? "documento.txt";
  let content = text(body["text"]) ?? "";
  if (file) {
    try {
      content = await extractTextFromDocument(file.buffer, fileName, file.mimetype);
    } catch (error) {
      return status(res, 422, error instanceof Error ? error.message : "Documento inválido");
    }
  }
  if (!content.trim()) return status(res, 422, "Envie um documento ou cole o texto para conferência.");

  const extraction = await extractOfferFromDocument({
    tenantId,
    fileName,
    text: content,
    current: jsonOffer(page.offer_data),
  });
  return res.json(extraction);
});

router.post("/tenants/:tenantId/offer-pages/:pageId/document/apply", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  const body = record(req.body);
  const fileName = text(body["fileName"]);
  if (!fileName) return status(res, 422, "Informe o nome do documento conferido.");
  const selectedFields = stringList(body["selectedFields"], 30);
  const extracted = normalizeOfferData(body["extracted"]);
  const applied = applyDocumentFields(jsonOffer(page.offer_data), extracted, selectedFields, fileName);
  const fieldSources = {
    ...(record(page.field_sources) as Record<string, OfferPageFieldSource>),
    ...applied.fieldSources,
    ...Object.fromEntries(selectedFields.map((field) => [field, "documento" as OfferPageFieldSource])),
  };
  const updated = await scopedQuery(
    `UPDATE offer_pages SET offer_data = $3::jsonb, field_sources = $4::jsonb, updated_at = NOW()
      WHERE tenant_id = $1 AND id = $2 RETURNING *`,
    [tenantId, page.id, JSON.stringify(applied.offer), JSON.stringify(fieldSources)],
  );
  return res.json({ page: mapPage(updated.rows[0]), applied: applied.applied });
});

router.post("/tenants/:tenantId/offer-pages/brand/extract", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  const body = record(req.body);
  const logoAssetId = text(body["logoAssetId"]);
  if (!logoAssetId) return status(res, 422, "Selecione o logo para extrair as cores.");
  try {
    const result = await suggestBrandPaletteFromLogo({ tenantId, logoAssetId, userId: userId(req) });
    return res.json({ ...result, state: "suggested" });
  } catch (error) {
    return status(res, 422, error instanceof Error ? error.message : "Não foi possível extrair as cores do logo.");
  }
});

router.post("/tenants/:tenantId/offer-pages/brand/approve", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  if (!isTenantAdmin(req)) return status(res, 403, "Somente o administrador do tenant pode aprovar a identidade da marca.");
  const body = record(req.body);
  const palette = stringList(body["palette"], 6);
  if (!palette.length) return status(res, 422, "Informe ao menos uma cor aprovada.");
  try {
    const brand = await approveBrandProfile({
      tenantId,
      userId: userId(req),
      baseOrigin: baseOrigin(req),
      data: {
        logoAssetId: text(body["logoAssetId"]),
        logoBackdrop: text(body["logoBackdrop"]),
        palette,
        secondaryColor: text(body["secondaryColor"]),
        accentColor: text(body["accentColor"]),
        typography: body["typography"] && typeof body["typography"] === "object"
          ? {
              headline: text(record(body["typography"])["headline"]) ?? undefined,
              body: text(record(body["typography"])["body"]) ?? undefined,
              notes: text(record(body["typography"])["notes"]) ?? undefined,
            }
          : null,
        toneOfVoice: stringList(body["toneOfVoice"], 12),
        mediaAssetIds: stringList(body["mediaAssetIds"], 20),
        applyToTenant: body["applyToTenant"] !== false,
      },
    });
    return res.json({ brand: serializeContext(brand), state: "approved" });
  } catch (error) {
    return status(res, 422, error instanceof Error ? error.message : "Não foi possível aprovar a identidade da marca.");
  }
});

router.delete("/tenants/:tenantId/offer-pages/:pageId", async (req, res) => {
  const tenantId = String(req.params["tenantId"]);
  if (!isTenantAdmin(req)) return status(res, 403, "Somente o administrador do tenant pode arquivar uma página.");
  const page = await fetchPage(tenantId, String(req.params["pageId"]));
  if (!page) return status(res, 404, "Página não encontrada");
  await scopedQuery(
    `UPDATE offer_pages SET status = 'archived', updated_at = NOW() WHERE tenant_id = $1 AND id = $2`,
    [tenantId, page.id],
  );
  return res.status(204).send();
});

/**
 * Mídia pública de uma página publicada. Só entrega assets que fazem parte
 * daquela revisão publicada e do tenant dono da página.
 */
publicRouter.get("/public/offer-pages/:slug/media/:assetId", async (req, res) => {
  const slug = String(req.params["slug"] ?? "");
  const assetId = String(req.params["assetId"] ?? "");
  const pageResult = await scopedQuery(
    `SELECT p.tenant_id, r.config
       FROM offer_pages p
       JOIN offer_page_revisions r
         ON r.id = p.published_revision_id AND r.tenant_id = p.tenant_id
       JOIN tenants t ON t.id = p.tenant_id
      WHERE p.slug = $1 AND p.status = 'published' AND t.status = 'active'
      LIMIT 1`,
    [slug],
  );
  if (!pageResult.rowCount) return res.status(404).send("Página não publicada.");
  const pageRow = pageResult.rows[0];
  const config = record(pageRow.config) as unknown as Partial<OfferPageRevisionConfig>;
  const snapshot = config.brand;
  const allowed = (snapshot?.mediaAssetIds ?? []).includes(assetId)
    || snapshot?.logoAssetId === assetId;
  if (!allowed) return res.status(404).send("Mídia não publicada nesta página.");

  const assetResult = await withTenantClient(String(pageRow.tenant_id), (client) =>
    client.query(
      `SELECT storage_url FROM media_assets
        WHERE tenant_id = $1 AND id = $2
        LIMIT 1`,
      [String(pageRow.tenant_id), assetId],
    ),
  );
  if (!assetResult.rowCount) return res.status(404).send("Mídia indisponível.");
  const storageUrl = String(assetResult.rows[0]?.storage_url ?? "");
  if (/^https:\/\//i.test(storageUrl)) return res.redirect(302, storageUrl);
  if (!storageUrl.startsWith("/objects/")) return res.status(404).send("Mídia indisponível.");
  try {
    const file = await offerPageStorage.getObjectEntityFile(storageUrl);
    const objectResponse = await offerPageStorage.downloadObject(file, 3600);
    objectResponse.headers.forEach((value, key) => res.setHeader(key, value));
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.status(objectResponse.status);
    return res.send(Buffer.from(await objectResponse.arrayBuffer()));
  } catch {
    return res.status(404).send("Mídia indisponível.");
  }
});

/**
 * Rota pública: serve SOMENTE a revisão publicada. A prévia nunca fica
 * acessível sem autenticação.
 */
publicRouter.get("/public/offer-pages/:slug", async (req, res) => {
  const slug = String(req.params["slug"] ?? "");
  const result = await scopedQuery(
    `SELECT p.tenant_id, p.slug, p.name, p.status, p.published_revision_id,
            r.html, r.published_at
       FROM offer_pages p
       JOIN offer_page_revisions r
         ON r.id = p.published_revision_id AND r.tenant_id = p.tenant_id
       JOIN tenants t ON t.id = p.tenant_id
      WHERE p.slug = $1 AND p.status = 'published' AND t.status = 'active'
      LIMIT 1`,
    [slug],
  );
  if (!result.rowCount) {
    res.status(404).type("html").send(
      `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Oferta não encontrada</title></head>` +
      `<body style="font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#F8FAFC">` +
      `<div style="text-align:center;padding:24px"><h1 style="color:#111827">Oferta não encontrada</h1><p style="color:#4B5563">Este endereço não existe ou a página ainda não foi publicada.</p></div></body></html>`,
    );
    return;
  }
  const row = result.rows[0];
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=300");
  res.send(String(row.html ?? ""));
});

export { publicRouter as publicOfferPagesRouter };
export default router;
