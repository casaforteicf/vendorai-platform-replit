import { pgTable, text, timestamp, jsonb, integer } from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { tenantsTable } from "./tenants";

/**
 * Página de oferta com a marca do tenant.
 *
 * Uma `offer_page` é o registro estável (nome, slug público, oferta comercial
 * e origem). O conteúdo renderizado vive em `offer_page_revisions`, separado
 * em prévia e publicação — regenerar uma página NUNCA sobrescreve a versão
 * publicada sem uma nova aprovação.
 */
export type OfferPageType = "pacote_completo" | "captacao_interesse";
export type OfferPageStatus = "draft" | "published" | "archived";
export type OfferPageSourceType = "pacote" | "campanha" | "manual";
export type OfferRevisionKind = "preview" | "published";
export type OfferRevisionState = "draft" | "approved" | "published" | "superseded" | "restored";

export type OfferPageFieldSource =
  | "pacote"
  | "campanha"
  | "marca"
  | "documento"
  | "manual"
  | "contato_oficial"
  | "ausente";

export interface OfferDailyRate {
  label: string;
  price: string;
  note?: string;
}

export interface OfferContact {
  whatsapp?: string | null;
  phone?: string | null;
  email?: string | null;
  label?: string | null;
}

export interface OfferPageData {
  title: string;
  subtitle?: string;
  description?: string;
  destination?: string;
  startDate?: string | null;
  endDate?: string | null;
  price?: string | null;
  dailyRates?: OfferDailyRate[];
  inclusions?: string[];
  conditions?: string[];
  contact?: OfferContact;
  mediaAssetIds?: string[];
  ctaLabel?: string;
  ctaDestination?: string | null;
  reference?: string;
  notes?: string;
  documents?: Array<{ name: string; importedAt: string; fields: string[] }>;
}

export interface OfferPageBrandSnapshot {
  brandKitId: string | null;
  brandKitUpdatedAt: string | null;
  identityState: "approved" | "neutral" | "missing" | "suggested";
  logoAssetId: string | null;
  logoUrl: string | null;
  logoBackdrop?: string | null;
  palette: string[];
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  typography: { headline: string; body: string; notes?: string };
  toneOfVoice: string[];
  approvedAt: string | null;
  mediaAssetIds: string[];
  /** URLs resolvidas das fotos aprovadas, congeladas na revisão. */
  media?: Array<{ id: string; url: string; title: string }>;
  contact: OfferContact;
  location?: { city: string | null; state: string | null; address: string | null };
  officialContactSource: string | null;
  companyName?: string;
}

export interface OfferPageValidationIssue {
  code: string;
  field?: string;
  message: string;
}

export interface OfferPageValidation {
  ok: boolean;
  blockers: OfferPageValidationIssue[];
  warnings: OfferPageValidationIssue[];
  checks: {
    essential: { ok: boolean; missing: string[] };
    contrast: { ok: boolean; ratio: number; foreground: string; background: string };
    mobile: { ok: boolean; issues: string[] };
    cta: { ok: boolean; destination: string | null; issues: string[] };
    brand: { state: OfferPageBrandSnapshot["identityState"]; ok: boolean; issues: string[] };
  };
  validatedAt: string;
}

export interface OfferPageRevisionConfig {
  pageType: OfferPageType;
  offer: OfferPageData;
  brand: OfferPageBrandSnapshot;
  /** Origem comercial usada nesta revisão (id e versão do cadastro). */
  sourceRef?: { type: string; id: string | null; version: string | null };
  fieldSources: Record<string, OfferPageFieldSource>;
  manualFields: string[];
  cta: {
    label: string;
    destination: string;
    channel: "whatsapp" | "url" | "none";
    reference: string;
  };
  generatedBy: "ai" | "deterministic";
  aiNotes?: string[];
}

export interface OfferPageRevisionDiff {
  field: string;
  label: string;
  before: string | null;
  after: string | null;
  kind: "brand" | "offer" | "manual" | "cta";
  preservedManual: boolean;
}

export const offerPagesTable = pgTable("offer_pages", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  status: text("status").notNull().default("draft"),
  pageType: text("page_type").notNull().default("pacote_completo"),
  sourceType: text("source_type").notNull().default("manual"),
  sourceId: text("source_id"),
  sourceVersion: text("source_version"),
  offerData: jsonb("offer_data").$type<OfferPageData>().notNull().default({ title: "" }),
  fieldSources: jsonb("field_sources").$type<Record<string, OfferPageFieldSource>>().notNull().default({}),
  brandSnapshot: jsonb("brand_snapshot").$type<OfferPageBrandSnapshot>(),
  draftRevisionId: text("draft_revision_id"),
  publishedRevisionId: text("published_revision_id"),
  publishedAt: timestamp("published_at"),
  createdByUserId: text("created_by_user_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const offerPageRevisionsTable = pgTable("offer_page_revisions", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
  pageId: text("page_id").notNull().references(() => offerPagesTable.id, { onDelete: "cascade" }),
  revisionNumber: integer("revision_number").notNull(),
  kind: text("kind").notNull().default("preview"),
  state: text("state").notNull().default("draft"),
  config: jsonb("config").$type<OfferPageRevisionConfig>().notNull(),
  html: text("html").notNull(),
  validation: jsonb("validation").$type<OfferPageValidation>(),
  parentRevisionId: text("parent_revision_id"),
  createdByUserId: text("created_by_user_id"),
  approvedAt: timestamp("approved_at"),
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertOfferPageSchema = createInsertSchema(offerPagesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export const selectOfferPageSchema = createSelectSchema(offerPagesTable);

export const offerPageTypeSchema = z.enum(["pacote_completo", "captacao_interesse"]);
export const offerContactSchema = z.object({
  whatsapp: z.string().max(40).nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  email: z.string().max(200).nullable().optional(),
  label: z.string().max(120).nullable().optional(),
});
export const offerDailyRateSchema = z.object({
  label: z.string().max(120),
  price: z.string().max(40),
  note: z.string().max(200).optional(),
});
export const offerPageDataSchema = z.object({
  title: z.string().max(180).default(""),
  subtitle: z.string().max(240).optional(),
  description: z.string().max(4000).optional(),
  destination: z.string().max(200).optional(),
  startDate: z.string().max(20).nullable().optional(),
  endDate: z.string().max(20).nullable().optional(),
  price: z.string().max(40).nullable().optional(),
  dailyRates: z.array(offerDailyRateSchema).max(12).optional(),
  inclusions: z.array(z.string().max(240)).max(40).optional(),
  conditions: z.array(z.string().max(400)).max(20).optional(),
  contact: offerContactSchema.optional(),
  mediaAssetIds: z.array(z.string()).max(20).optional(),
  ctaLabel: z.string().max(80).optional(),
  ctaDestination: z.string().max(500).nullable().optional(),
  reference: z.string().max(120).optional(),
  notes: z.string().max(2000).optional(),
  documents: z.array(z.object({
    name: z.string().max(200),
    importedAt: z.string().max(40),
    fields: z.array(z.string().max(80)).max(40),
  })).max(20).optional(),
});

export type OfferPage = typeof offerPagesTable.$inferSelect;
export type OfferPageRevision = typeof offerPageRevisionsTable.$inferSelect;
export type InsertOfferPage = z.infer<typeof insertOfferPageSchema>;
