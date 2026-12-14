import type {
  OfferPageData,
  OfferPageFieldSource,
  OfferPageSourceType,
} from "@workspace/db";
import { buildWhatsAppLink, normalizeWhatsApp, onlyDigits } from "./offer-page-brand.js";
import { normalizeHex, slugify } from "./offer-page-tokens.js";
import { scopedQuery } from "../lib/tenant-context.js";

export interface OfferSourceSummary {
  type: Exclude<OfferPageSourceType, "manual">;
  id: string;
  name: string;
  summary: string;
  updatedAt: string | null;
  active: boolean;
}

export interface PackageRow {
  id: string;
  tenantId: string;
  nome: string;
  descricao: string | null;
  precoPacote: string;
  ativo: boolean;
  updatedAt: string | null;
  itens: Array<{ produtoNome: string; quantidade: number }>;
}

export interface CampaignRow {
  id: string;
  tenantId: string;
  nome: string;
  mensagem: string;
  status: string;
  contexto: Record<string, unknown> | null;
  updatedAt: string | null;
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

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function formatCurrencyBRL(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const cleaned = raw.replace(/R\$/gi, "").replace(/\s/g, "");
  const number = cleaned.includes(",")
    ? Number(cleaned.replace(/\./g, "").replace(",", "."))
    : Number(cleaned);
  if (!Number.isFinite(number) || number < 0) return null;
  return number
    .toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    .replace(/\u00A0/g, " ");
}

export function formatDateBR(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const iso = /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : null;
  if (iso) {
    const [year, month, day] = iso.split("-");
    return `${day}/${month}/${year}`;
  }
  return raw;
}

export function formatPeriod(startDate: unknown, endDate: unknown): string | null {
  const start = formatDateBR(startDate);
  const end = formatDateBR(endDate);
  if (start && end) return `${start} a ${end}`;
  return start ?? end ?? null;
}

/**
 * Pacote -> oferta. Só entram campos que existem no cadastro; o restante fica
 * marcado como "ausente" e aparece como pendência no editor.
 */
export function buildOfferFromPackage(pkg: PackageRow): {
  offer: OfferPageData;
  fieldSources: Record<string, OfferPageFieldSource>;
  name: string;
} {
  const inclusions = pkg.itens
    .map((item) => `${item.quantidade > 1 ? `${item.quantidade}x ` : ""}${item.produtoNome}`.trim())
    .filter(Boolean)
    .slice(0, 40);
  const price = formatCurrencyBRL(pkg.precoPacote);
  const offer: OfferPageData = {
    title: pkg.nome,
    subtitle: undefined,
    description: pkg.descricao ?? undefined,
    price: price ?? undefined,
    inclusions,
    conditions: [],
    contact: undefined,
    dailyRates: [],
    startDate: null,
    endDate: null,
    reference: `pacote:${pkg.id}`,
  };
  return {
    offer,
    name: pkg.nome,
    fieldSources: {
      title: "pacote",
      description: pkg.descricao ? "pacote" : "ausente",
      price: price ? "pacote" : "ausente",
      inclusions: inclusions.length ? "pacote" : "ausente",
      startDate: "ausente",
      endDate: "ausente",
      dailyRates: "ausente",
      conditions: "ausente",
      contact: "contato_oficial",
      media: "marca",
    },
  };
}

/** Campanha -> oferta (usa o briefing e a mensagem já cadastrados). */
export function buildOfferFromCampaign(campaign: CampaignRow): {
  offer: OfferPageData;
  fieldSources: Record<string, OfferPageFieldSource>;
  name: string;
} {
  const context = record(campaign.contexto);
  const offerText = text(context["offer"]);
  const productNames = stringList(context["productNames"], 40);
  const title = offerText ?? campaign.nome;
  const offer: OfferPageData = {
    title,
    subtitle: campaign.nome !== title ? campaign.nome : undefined,
    description: text(campaign.mensagem) ?? undefined,
    price: undefined,
    inclusions: productNames,
    conditions: [],
    contact: undefined,
    dailyRates: [],
    startDate: null,
    endDate: null,
    reference: `campanha:${campaign.id}`,
  };
  return {
    offer,
    name: title,
    fieldSources: {
      title: offerText ? "campanha" : "campanha",
      description: campaign.mensagem ? "campanha" : "ausente",
      inclusions: productNames.length ? "campanha" : "ausente",
      price: "ausente",
      startDate: "ausente",
      endDate: "ausente",
      dailyRates: "ausente",
      conditions: "ausente",
      contact: "contato_oficial",
      media: "marca",
    },
  };
}

export function emptyOffer(): { offer: OfferPageData; fieldSources: Record<string, OfferPageFieldSource> } {
  return {
    offer: {
      title: "",
      inclusions: [],
      conditions: [],
      dailyRates: [],
      startDate: null,
      endDate: null,
    },
    fieldSources: {
      title: "ausente",
      description: "ausente",
      price: "ausente",
      startDate: "ausente",
      endDate: "ausente",
      dailyRates: "ausente",
      inclusions: "ausente",
      conditions: "ausente",
      contact: "contato_oficial",
      media: "marca",
    },
  };
}

/** Normaliza dados vindos do editor/importação sem inventar valores. */
export function normalizeOfferData(raw: unknown): OfferPageData {
  const data = record(raw);
  const contact = record(data["contact"]);
  const dailyRates = (Array.isArray(data["dailyRates"]) ? data["dailyRates"] : [])
    .map((item) => {
      const row = record(item);
      const label = text(row["label"]);
      const price = text(row["price"]);
      return label && price ? { label, price, note: text(row["note"]) ?? undefined } : null;
    })
    .filter((item): item is { label: string; price: string; note: string | undefined } => Boolean(item))
    .slice(0, 12);

  return {
    title: text(data["title"]) ?? "",
    subtitle: text(data["subtitle"]) ?? undefined,
    description: text(data["description"]) ?? undefined,
    destination: text(data["destination"]) ?? undefined,
    startDate: text(data["startDate"]),
    endDate: text(data["endDate"]),
    price: text(data["price"]),
    dailyRates,
    inclusions: stringList(data["inclusions"], 40),
    conditions: stringList(data["conditions"], 20),
    contact: {
      whatsapp: normalizeWhatsApp(contact["whatsapp"]) ?? text(contact["whatsapp"]),
      phone: text(contact["phone"]),
      email: text(contact["email"]),
      label: text(contact["label"]),
    },
    mediaAssetIds: stringList(data["mediaAssetIds"], 20),
    ctaLabel: text(data["ctaLabel"]) ?? undefined,
    ctaDestination: text(data["ctaDestination"]),
    reference: text(data["reference"]) ?? undefined,
    notes: text(data["notes"]) ?? undefined,
    documents: Array.isArray(data["documents"])
      ? data["documents"]
          .map((item) => {
            const row = record(item);
            const name = text(row["name"]);
            if (!name) return null;
            return {
              name,
              importedAt: text(row["importedAt"]) ?? new Date().toISOString(),
              fields: stringList(row["fields"], 40),
            };
          })
          .filter((item): item is { name: string; importedAt: string; fields: string[] } => Boolean(item))
          .slice(0, 20)
      : [],
  };
}

/**
 * Mescla um patch no rascunho, registrando quais campos passaram a ser
 * ajustes manuais. Campo não enviado permanece exatamente como estava.
 */
export function mergeOfferPatch(
  current: OfferPageData,
  patch: unknown,
  options: { manual?: boolean } = {},
): { offer: OfferPageData; changedFields: string[]; manualFields: string[] } {
  const raw = record(patch);
  const allowed = [
    "title",
    "subtitle",
    "description",
    "destination",
    "startDate",
    "endDate",
    "price",
    "dailyRates",
    "inclusions",
    "conditions",
    "contact",
    "mediaAssetIds",
    "ctaLabel",
    "ctaDestination",
    "notes",
  ] as const;
  const merged: Record<string, unknown> = { ...current };
  const changedFields: string[] = [];
  for (const key of allowed) {
    if (!(key in raw)) continue;
    const before = JSON.stringify(current[key] ?? null);
    const after = JSON.stringify(raw[key] ?? null);
    if (before === after) continue;
    merged[key] = raw[key];
    changedFields.push(key);
  }
  const normalized = normalizeOfferData(merged);
  const manualFields = options.manual === false
    ? []
    : changedFields.map((field) => field);
  return { offer: normalized, changedFields, manualFields };
}

function packageFromRow(row: any, items: Array<{ produtoNome: string; quantidade: number }>): PackageRow {
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    nome: String(row.nome ?? ""),
    descricao: text(row.descricao),
    precoPacote: String(row.preco_pacote ?? "0"),
    ativo: Boolean(row.ativo),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    itens: items,
  };
}

export async function loadPackage(tenantId: string, packageId: string): Promise<PackageRow | null> {
  const result = await scopedQuery(
    `SELECT id, tenant_id, nome, descricao, preco_pacote, ativo, updated_at
       FROM pacotes
      WHERE tenant_id = $1 AND id = $2
      LIMIT 1`,
    [tenantId, packageId],
  );
  if (!result.rowCount) return null;
  const items = await scopedQuery(
    `SELECT p.nome AS produto_nome, i.quantidade
       FROM pacote_itens i
       JOIN produtos_catalogo p
         ON p.id = i.produto_id AND p.tenant_id = $1
      WHERE i.pacote_id = $2
      ORDER BY p.nome ASC`,
    [tenantId, packageId],
  );
  return packageFromRow(
    result.rows[0],
    items.rows.map((item) => ({ produtoNome: String(item.produto_nome ?? ""), quantidade: Number(item.quantidade ?? 1) })),
  );
}

export async function loadCampaign(tenantId: string, campaignId: string): Promise<CampaignRow | null> {
  const result = await scopedQuery(
    `SELECT id, tenant_id, nome, mensagem, status, contexto, updated_at
       FROM campaigns
      WHERE tenant_id = $1 AND id = $2
      LIMIT 1`,
    [tenantId, campaignId],
  );
  if (!result.rowCount) return null;
  const row = result.rows[0];
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    nome: String(row.nome ?? ""),
    mensagem: String(row.mensagem ?? ""),
    status: String(row.status ?? "rascunho"),
    contexto: record(row.contexto),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export async function listOfferSources(tenantId: string): Promise<OfferSourceSummary[]> {
  const [packagesResult, campaignsResult] = await Promise.all([
    scopedQuery(
      `SELECT id, nome, descricao, preco_pacote, ativo, updated_at
         FROM pacotes WHERE tenant_id = $1 ORDER BY updated_at DESC LIMIT 60`,
      [tenantId],
    ),
    scopedQuery(
      `SELECT id, nome, mensagem, status, contexto, updated_at
         FROM campaigns WHERE tenant_id = $1 ORDER BY updated_at DESC LIMIT 60`,
      [tenantId],
    ),
  ]);

  const packages: OfferSourceSummary[] = packagesResult.rows.map((row) => ({
    type: "pacote",
    id: String(row.id),
    name: String(row.nome ?? "Pacote"),
    summary: formatCurrencyBRL(row.preco_pacote) ?? "Preço não cadastrado",
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    active: Boolean(row.ativo),
  }));

  const campaigns: OfferSourceSummary[] = campaignsResult.rows.map((row) => {
    const context = record(row.contexto);
    return {
      type: "campanha",
      id: String(row.id),
      name: text(context["offer"]) ?? String(row.nome ?? "Campanha"),
      summary: String(row.status ?? "rascunho"),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
      active: row.status !== "pausada",
    };
  });

  return [...packages, ...campaigns].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
}

export async function loadOfferForSource(
  tenantId: string,
  sourceType: OfferPageSourceType,
  sourceId: string | null,
): Promise<{ offer: OfferPageData; fieldSources: Record<string, OfferPageFieldSource>; name: string; sourceVersion: string | null } | null> {
  if (sourceType === "pacote") {
    if (!sourceId) return null;
    const pkg = await loadPackage(tenantId, sourceId);
    if (!pkg) throw new Error("Pacote não encontrado neste tenant");
    const built = buildOfferFromPackage(pkg);
    return { ...built, sourceVersion: pkg.updatedAt };
  }
  if (sourceType === "campanha") {
    if (!sourceId) return null;
    const campaign = await loadCampaign(tenantId, sourceId);
    if (!campaign) throw new Error("Campanha não encontrada neste tenant");
    const built = buildOfferFromCampaign(campaign);
    return { ...built, sourceVersion: campaign.updatedAt };
  }
  const empty = emptyOffer();
  return { ...empty, name: "Nova página de oferta", sourceVersion: null };
}

export function uniqueSlug(base: string): string {
  const slug = slugify(base) || "oferta";
  return `${slug}-${Math.random().toString(36).slice(2, 7)}`;
}

export interface CtaInput {
  offer: OfferPageData;
  brand: {
    contact: { whatsapp?: string | null; phone?: string | null; email?: string | null };
    site?: string | null;
    companyName?: string;
  };
  pageReference: string;
  pageType: "pacote_completo" | "captacao_interesse";
}

export interface ResolvedCta {
  label: string;
  destination: string | null;
  channel: "whatsapp" | "url" | "none";
  issues: string[];
}

/**
 * CTA é derivado do canal oficial; nunca de um número digitado aleatoriamente.
 * `offer.ctaDestination` só é aceito se apontar para o mesmo WhatsApp oficial
 * ou para um domínio do próprio tenant.
 */
export function resolveOfferCta(input: CtaInput): ResolvedCta {
  const issues: string[] = [];
  const officialWhatsApp = normalizeWhatsApp(input.brand.contact.whatsapp);
  const title = input.offer.title?.trim() || "esta oferta";
  const message = input.pageType === "captacao_interesse"
    ? `Olá! Gostaria de saber mais sobre ${title} (ref: ${input.pageReference}). Poderia me passar as condições?`
    : `Olá! Tenho interesse em ${title} (ref: ${input.pageReference}). Poderia confirmar disponibilidade e valores?`;
  const defaultLabel = input.offer.ctaLabel?.trim()
    || (input.pageType === "captacao_interesse" ? "Falar com a equipe" : "Garantir minha reserva");

  const requested = text(input.offer.ctaDestination);
  if (requested) {
    if (/^https?:\/\/(?:www\.)?wa\.me\//i.test(requested) || /^https?:\/\/api\.whatsapp\.com\//i.test(requested)) {
      const requestedNumber = onlyDigits(requested.split("?")[0]?.replace(/^https?:\/\/(?:www\.)?wa\.me\//i, ""));
      if (officialWhatsApp && requestedNumber && requestedNumber !== officialWhatsApp) {
        issues.push("O destino informado não é o WhatsApp oficial do tenant; usando o canal cadastrado.");
      } else if (requestedNumber) {
        return { label: defaultLabel, destination: requested, channel: "whatsapp", issues };
      }
    }
    if (/^mailto:/i.test(requested)) {
      const email = requested.slice(7).split("?")[0]?.toLowerCase();
      if (!input.brand.contact.email || email !== String(input.brand.contact.email).toLowerCase()) {
        issues.push("O e-mail do CTA não é o contato oficial do tenant.");
      } else if (!officialWhatsApp) {
        return { label: defaultLabel, destination: requested, channel: "url", issues };
      } else {
        issues.push("O canal oficial é WhatsApp; usando o WhatsApp cadastrado.");
      }
    }
    if (/^https?:\/\//i.test(requested)) {
      const host = safeHost(requested);
      const siteHost = input.brand.site ? safeHost(input.brand.site) : null;
      if (siteHost && host === siteHost) {
        if (!officialWhatsApp) {
          return { label: defaultLabel, destination: requested, channel: "url", issues };
        }
        issues.push("O canal oficial é WhatsApp; usando o WhatsApp cadastrado.");
      } else {
        issues.push("O destino do CTA não pertence a um domínio cadastrado do tenant.");
      }
    }
  }

  if (officialWhatsApp) {
    return {
      label: defaultLabel,
      destination: buildWhatsAppLink(officialWhatsApp, message),
      channel: "whatsapp",
      issues,
    };
  }

  const site = text(input.brand.site);
  if (site && /^https?:\/\//i.test(site)) {
    const url = new URL(site);
    url.searchParams.set("ref", input.pageReference);
    return { label: defaultLabel, destination: url.toString(), channel: "url", issues };
  }

  issues.push("Cadastre o WhatsApp oficial do tenant para gerar o CTA.");
  return { label: defaultLabel, destination: null, channel: "none", issues };
}

export function safeHost(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
}

export function normalizePageType(value: unknown): "pacote_completo" | "captacao_interesse" {
  return value === "captacao_interesse" ? "captacao_interesse" : "pacote_completo";
}

export function offerReference(offer: OfferPageData, fallback: string): string {
  const raw = text(offer.reference) ?? fallback;
  return raw.replace(/[^a-zA-Z0-9:_-]/g, "").slice(0, 80) || fallback;
}

export function primaryColorOrNeutral(value: unknown): string {
  return normalizeHex(value) ?? "#1F2937";
}
