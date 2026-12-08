import type {
  OfferPageBrandSnapshot,
  OfferPageData,
  OfferPageFieldSource,
  OfferPageType,
  OfferPageValidation,
  OfferPageValidationIssue,
} from "@workspace/db";
import { callOpenAI } from "../lib/ai-gateway.js";
import {
  buildWhatsAppLink,
  normalizeWhatsApp,
  onlyDigits,
} from "./offer-page-brand.js";
import {
  formatCurrencyBRL,
  formatPeriod,
  offerReference,
  resolveOfferCta,
  safeHost,
  type ResolvedCta,
} from "./offer-page-offer.js";
import {
  contrastRatio,
  escapeHtml,
  googleFontsHref,
  readableTextColor,
  sanitizeCssValue,
} from "./offer-page-tokens.js";

export interface OfferPageCopy {
  title: string;
  subtitle: string | null;
  description: string | null;
  ctaLabel: string;
}

export interface OfferPageGeneratorInput {
  tenantId?: string;
  pageType: OfferPageType;
  offer: OfferPageData;
  brand: OfferPageBrandSnapshot & {
    companyName?: string;
    segment?: string | null;
    site?: string | null;
    approvedMedia?: Array<{ id: string; url: string; title: string }>;
  };
  pageSlug: string;
  copy?: OfferPageCopy;
  aiNotes?: string[];
  generatedBy?: "ai" | "deterministic";
  published?: boolean;
  fieldSources?: Record<string, OfferPageFieldSource>;
}

export interface OfferPageDocument {
  html: string;
  cta: ResolvedCta;
  copy: OfferPageCopy;
  validation: OfferPageValidation;
}

export interface OfferPendingField {
  field: string;
  label: string;
  severity: "blocker" | "warning";
  source: OfferPageFieldSource | "marca";
  detail?: string;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function list(value: unknown): string[] {
  return (Array.isArray(value) ? value : [])
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function dedupe(values: string[]): string[] {
  return values.filter((value, index, all) => all.indexOf(value) === index);
}

export function getPendingOfferFields(input: {
  pageType: OfferPageType;
  offer: OfferPageData;
  brand: OfferPageBrandSnapshot;
  fieldSources?: Record<string, OfferPageFieldSource>;
}): OfferPendingField[] {
  const pending: OfferPendingField[] = [];
  const source = (field: string) => input.fieldSources?.[field] ?? "ausente";
  const fullPackage = input.pageType === "pacote_completo";

  if (!text(input.offer.title)) {
    pending.push({ field: "title", label: "Título da oferta", severity: "blocker", source: source("title") });
  }
  if (!text(input.offer.description)) {
    pending.push({ field: "description", label: "Descrição da oferta", severity: "warning", source: source("description") });
  }
  const period = formatPeriod(input.offer.startDate, input.offer.endDate);
  if (!period) {
    pending.push({
      field: "period",
      label: "Período (data de início e fim)",
      severity: fullPackage ? "blocker" : "warning",
      source: source("startDate"),
    });
  }
  const hasPrice = Boolean(formatCurrencyBRL(input.offer.price)) || Boolean(input.offer.dailyRates?.length);
  if (!hasPrice) {
    pending.push({
      field: "price",
      label: "Valor do pacote ou diárias",
      severity: fullPackage ? "blocker" : "warning",
      source: source("price"),
    });
  }
  if (!list(input.offer.inclusions).length) {
    pending.push({
      field: "inclusions",
      label: "Inclusões do pacote",
      severity: fullPackage ? "blocker" : "warning",
      source: source("inclusions"),
    });
  }
  if (!list(input.offer.conditions).length) {
    pending.push({ field: "conditions", label: "Condições comerciais", severity: "warning", source: source("conditions") });
  }
  const contact = input.offer.contact ?? {};
  const hasContact = Boolean(
    normalizeWhatsApp(contact.whatsapp) || text(contact.phone) || text(contact.email),
  );
  if (!hasContact && !input.brand.contact.whatsapp && !input.brand.contact.email && !input.brand.contact.phone) {
    pending.push({ field: "contact", label: "Canal oficial de atendimento", severity: "blocker", source: "contato_oficial" });
  }
  if (input.brand.identityState !== "approved") {
    pending.push({
      field: "brandIdentity",
      label: "Perfil de marca aprovado",
      severity: fullPackage ? "blocker" : "warning",
      source: "marca",
      detail: "A prévia usa a identidade neutra identificada até a aprovação do administrador do tenant.",
    });
  }
  if (input.brand.identityState === "suggested") {
    pending.push({
      field: "brandPaletteSuggestion",
      label: "Cores extraídas do logo aguardando aprovação",
      severity: "warning",
      source: "marca",
    });
  }
  if (!input.brand.logoUrl) {
    pending.push({
      field: "brandLogo",
      label: "Logo da marca",
      severity: "warning",
      source: "marca",
    });
  }
  if (!input.brand.mediaAssetIds.length) {
    pending.push({
      field: "brandMedia",
      label: "Fotos aprovadas do tenant",
      severity: "warning",
      source: "marca",
    });
  }
  return pending;
}

function essentialFields(
  pageType: OfferPageType,
  offer: OfferPageData,
  brand: OfferPageBrandSnapshot,
): string[] {
  const missing: string[] = [];
  if (!text(offer.title)) missing.push("title");
  const contact = offer.contact ?? {};
  if (!brand.contact.whatsapp && !brand.contact.phone && !brand.contact.email && !contact.whatsapp && !contact.email) {
    missing.push("contact");
  }
  if (pageType === "pacote_completo") {
    if (!formatPeriod(offer.startDate, offer.endDate)) missing.push("period");
    if (!formatCurrencyBRL(offer.price) && !offer.dailyRates?.length) missing.push("price");
    if (!list(offer.inclusions).length) missing.push("inclusions");
    if (brand.identityState !== "approved") missing.push("brandIdentity");
  }
  return missing;
}

const CLAIM_PATTERNS = [
  /R\$\s?[\d.,]+/gi,
  /\d+(?:[.,]\d+)?\s?%/g,
  /\b(?:gr[áa]tis|cortesia|desconto|brinde)\b/gi,
  /\b\d{1,2}\s?(?:di[áa]rias?|noites?)\b/gi,
];

function factPool(offer: OfferPageData, brand: OfferPageBrandSnapshot): string {
  return [
    offer.title,
    offer.subtitle,
    offer.description,
    offer.price,
    offer.startDate,
    offer.endDate,
    formatPeriod(offer.startDate, offer.endDate),
    ...(offer.dailyRates ?? []).flatMap((rate) => [rate.label, rate.price, rate.note]),
    ...(offer.inclusions ?? []),
    ...(offer.conditions ?? []),
    brand.companyName ?? "",
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/**
 * A IA só pode escrever a partir dos fatos da oferta. Esta varredura retira
 * alegações numéricas/promocionais que não existem nos dados cadastrados.
 */
export function scanUnsupportedClaims(
  copy: OfferPageCopy,
  offer: OfferPageData,
  brand: OfferPageBrandSnapshot & { companyName?: string },
): { copy: OfferPageCopy; warnings: string[] } {
  const facts = factPool(offer, brand);
  const factDigits = onlyDigits(facts);
  const warnings: string[] = [];

  const sanitize = (value: string | null, field: string): string | null => {
    if (!value) return value;
    const sentences = value.split(/(?<=[.!?])\s+/);
    const kept = sentences.filter((sentence) => {
      const claims = CLAIM_PATTERNS.flatMap((pattern) => sentence.match(pattern) ?? []);
      for (const claim of claims) {
        const digits = onlyDigits(claim);
        const normalized = claim.toLowerCase().replace(/\s+/g, " ").trim();
        const supportedByDigits = digits.length > 0 && factDigits.includes(digits);
        const supportedByText = facts.includes(normalized);
        const supportedByFreeWord = /gr[áa]tis|cortesia|desconto|brinde/i.test(claim)
          && /gr[áa]tis|cortesia|desconto|brinde/i.test(facts);
        if (!supportedByDigits && !supportedByText && !supportedByFreeWord) {
          warnings.push(`${field}: alegação sem lastro nos dados da oferta removida ("${claim.trim()}").`);
          return false;
        }
      }
      return true;
    });
    const next = kept.join(" ").trim();
    return next || null;
  };

  return {
    copy: {
      title: sanitize(copy.title, "título") ?? copy.title,
      subtitle: sanitize(copy.subtitle, "subtítulo"),
      description: sanitize(copy.description, "descrição"),
      ctaLabel: copy.ctaLabel,
    },
    warnings,
  };
}

export function deterministicOfferCopy(
  pageType: OfferPageType,
  offer: OfferPageData,
  brand: OfferPageBrandSnapshot,
): OfferPageCopy {
  const period = formatPeriod(offer.startDate, offer.endDate);
  const inclusions = list(offer.inclusions);
  const baseTitle = text(offer.title) ?? "Oferta especial";
  const subtitle = text(offer.subtitle)
    ?? (period ? `Disponível de ${period}` : pageType === "captacao_interesse" ? "Consulte disponibilidade" : null);
  const description = text(offer.description)
    ?? (inclusions.length
      ? `Uma experiência com ${inclusions.slice(0, 3).join(", ")}${inclusions.length > 3 ? " e mais" : ""}.`
      : pageType === "captacao_interesse"
        ? "Fale com a equipe para consultar disponibilidade e condições."
        : null);
  const ctaLabel = text(offer.ctaLabel)
    ?? (pageType === "captacao_interesse" ? "Falar com a equipe" : "Garantir minha reserva");
  return {
    title: baseTitle,
    subtitle,
    description,
    ctaLabel,
  };
}

export type CopyCompleter = (input: {
  system: string;
  prompt: string;
}) => Promise<string>;

async function defaultCompleter(tenantId: string, input: { system: string; prompt: string }): Promise<string> {
  const result = await callOpenAI(
    tenantId,
    "site_generator",
    [
      { role: "system", content: input.system },
      { role: "user", content: input.prompt },
    ],
    { temperature: 0.4, maxTokens: 900, responseFormat: { type: "json_object" } },
  );
  return result.content;
}

/**
 * Ajusta a redação ao tom aprovado. Falha da IA nunca impede a prévia: cai
 * para o texto determinístico montado a partir dos campos estruturados.
 */
export async function generateOfferCopyWithAI(input: {
  tenantId: string;
  pageType: OfferPageType;
  offer: OfferPageData;
  brand: OfferPageBrandSnapshot;
  complete?: CopyCompleter;
}): Promise<{ copy: OfferPageCopy; generatedBy: "ai" | "deterministic"; notes: string[] }> {
  const fallback = deterministicOfferCopy(input.pageType, input.offer, input.brand);
  const notes: string[] = [];
  const tone = input.brand.toneOfVoice.length
    ? input.brand.toneOfVoice.join("; ")
    : "claro, cordial e objetivo";
  const system = [
    "Você escreve a prévia de uma página de oferta comercial do Vendor.ai.",
    "Use SOMENTE fatos presentes no JSON da oferta. Nunca invente preços, datas, descontos, brindes, diárias ou inclusões.",
    "Não crie alegações de escassez, garantia ou promoção que não estejam nos dados.",
    "Adapte a redação ao tom de voz aprovado do tenant.",
    "Responda somente JSON com as chaves title, subtitle, description e ctaLabel.",
  ].join("\n");
  const prompt = JSON.stringify({
    pageType: input.pageType,
    toneOfVoice: input.brand.toneOfVoice,
    companyName: (input.brand as { companyName?: string }).companyName ?? null,
    offer: input.offer,
    approvedFacts: {
      period: formatPeriod(input.offer.startDate, input.offer.endDate),
      price: formatCurrencyBRL(input.offer.price),
      inclusions: input.offer.inclusions ?? [],
      conditions: input.offer.conditions ?? [],
      dailyRates: input.offer.dailyRates ?? [],
    },
  });

  try {
    const completer = input.complete ?? ((args) => defaultCompleter(input.tenantId, args));
    const raw = await completer({ system, prompt });
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const candidate: OfferPageCopy = {
      title: text(parsed["title"]) ?? fallback.title,
      subtitle: text(parsed["subtitle"]) ?? fallback.subtitle,
      description: text(parsed["description"]) ?? fallback.description,
      ctaLabel: text(parsed["ctaLabel"]) ?? fallback.ctaLabel,
    };
    const checked = scanUnsupportedClaims(candidate, input.offer, input.brand);
    notes.push(...checked.warnings);
    return { copy: checked.copy, generatedBy: "ai", notes };
  } catch (error) {
    notes.push(
      `Copiloto de redação indisponível (${error instanceof Error ? error.message : "erro"}); usando texto estruturado.`,
    );
    return { copy: fallback, generatedBy: "deterministic", notes };
  }
}

function resolvedMedia(
  offer: OfferPageData,
  brand: OfferPageBrandSnapshot & { approvedMedia?: Array<{ id: string; url: string; title: string }> },
): Array<{ id: string; url: string; title: string }> {
  const all = brand.media ?? brand.approvedMedia ?? [];
  const selected = list(offer.mediaAssetIds);
  if (!selected.length) return all.slice(0, 8);
  const byId = new Map(all.map((media) => [media.id, media]));
  return selected.map((id) => byId.get(id)).filter((media): media is { id: string; url: string; title: string } => Boolean(media));
}

function badgeForBrand(state: OfferPageBrandSnapshot["identityState"], published: boolean): string {
  if (state === "approved") return "";
  const label = published
    ? "Identidade neutra — marca em aprovação"
    : "Prévia neutra — identidade da marca ainda não aprovada";
  return `<div class="neutral-note" role="status"><strong>${escapeHtml(label)}.</strong> A paleta, o logo e as fotos só entram após a aprovação do administrador do tenant.</div>`;
}

function renderDailyRates(offer: OfferPageData): string {
  const rates = offer.dailyRates ?? [];
  if (!rates.length) return "";
  const rows = rates.map((rate) => `
    <li class="rate-row">
      <span class="rate-label">${escapeHtml(rate.label)}</span>
      <strong class="rate-price">${escapeHtml(formatCurrencyBRL(rate.price) ?? rate.price)}</strong>
      ${rate.note ? `<span class="rate-note">${escapeHtml(rate.note)}</span>` : ""}
    </li>`).join("");
  return `
    <section class="section rates" id="diarias" aria-labelledby="diarias-title">
      <div class="wrap">
        <h2 id="diarias-title">Diárias</h2>
        <ul class="rate-list">${rows}</ul>
      </div>
    </section>`;
}

function renderInclusions(offer: OfferPageData): string {
  const inclusions = list(offer.inclusions);
  if (!inclusions.length) return "";
  const items = inclusions.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  return `
    <section class="section inclusions" id="inclusoes" aria-labelledby="inclusoes-title">
      <div class="wrap">
        <p class="eyebrow">O que está incluído</p>
        <h2 id="inclusoes-title">Inclusões do pacote</h2>
        <ul class="inclusion-list">${items}</ul>
      </div>
    </section>`;
}

function renderConditions(offer: OfferPageData): string {
  const conditions = list(offer.conditions);
  if (!conditions.length) return "";
  return `
    <section class="section conditions" id="condicoes" aria-labelledby="condicoes-title">
      <div class="wrap">
        <h2 id="condicoes-title">Condições</h2>
        <ul class="condition-list">${conditions.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
      </div>
    </section>`;
}

function renderGallery(media: Array<{ id: string; url: string; title: string }>): string {
  if (!media.length) return "";
  return `
    <section class="section gallery" aria-labelledby="galeria-title">
      <div class="wrap">
        <h2 id="galeria-title">Fotos do tenant</h2>
        <div class="gallery-grid">
          ${media.map((item) => `
            <figure>
              <img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" />
            </figure>`).join("")}
        </div>
      </div>
    </section>`;
}

/**
 * Monta o documento final. Datas, preços e inclusões vêm exclusivamente dos
 * campos estruturados; o texto pode vir da IA já revisada.
 */
export function buildOfferPageHtml(input: OfferPageGeneratorInput): OfferPageDocument {
  const { offer, brand, pageType } = input;
  const copy = input.copy ?? deterministicOfferCopy(pageType, offer, brand);
  const reference = offerReference(offer, input.pageSlug);
  const cta = resolveOfferCta({
    offer: { ...offer, ctaLabel: copy.ctaLabel },
    brand: {
      contact: brand.contact,
      site: (brand as { site?: string | null }).site ?? null,
      companyName: (brand as { companyName?: string }).companyName,
    },
    pageReference: reference,
    pageType,
  });
  const media = resolvedMedia(offer, brand as never).map((item) => ({
    ...item,
    url: input.published && !item.url.startsWith("data:")
      ? `/api/public/offer-pages/${encodeURIComponent(input.pageSlug)}/media/${encodeURIComponent(item.id)}`
      : item.url,
  }));
  const heroImage = media[0];
  const logoUrl = brand.logoUrl
    ? input.published && brand.logoAssetId && !brand.logoUrl.startsWith("data:")
      ? `/api/public/offer-pages/${encodeURIComponent(input.pageSlug)}/media/${encodeURIComponent(brand.logoAssetId)}`
      : brand.logoUrl
    : null;
  const period = formatPeriod(offer.startDate, offer.endDate);
  const price = formatCurrencyBRL(offer.price);
  const inclusions = list(offer.inclusions);
  const conditions = list(offer.conditions);
  const companyName = (brand as { companyName?: string }).companyName ?? "Atendimento";
  const site = (brand as { site?: string | null }).site ?? null;
  const contactLabel = offer.contact?.label ?? brand.contact.label ?? companyName;
  const primary = brand.primaryColor;
  const secondary = brand.secondaryColor;
  const accent = brand.accentColor;
  const buttonText = readableTextColor(primary);
  const isInterest = pageType === "captacao_interesse";
  const fontLink = googleFontsHref(brand.typography.headline, brand.typography.body);

  const quickFacts = [
    period ? `<span class="fact"><span aria-hidden="true">📅</span> ${escapeHtml(period)}</span>` : "",
    inclusions.length
      ? `<span class="fact"><span aria-hidden="true">✓</span> ${escapeHtml(inclusions.slice(0, 3).join(" · "))}${inclusions.length > 3 ? ` · +${inclusions.length - 3}` : ""}</span>`
      : "",
  ].filter(Boolean).join("");

  const priceBlock = price
    ? `<div class="price-card">
         <span class="price-label">${isInterest ? "Valor de referência" : "Valor do pacote"}</span>
         <strong class="price-value">${escapeHtml(price)}</strong>
       </div>`
    : "";

  const ctaButton = cta.destination
    ? `<a class="btn btn-primary" href="${escapeHtml(cta.destination)}" rel="noopener" data-cta-reference="${escapeHtml(reference)}">${escapeHtml(cta.label)}</a>`
    : `<span class="btn btn-disabled" aria-disabled="true">${escapeHtml(cta.label)}</span>`;

  const heroMedia = heroImage
    ? `<figure class="hero-media"><img src="${escapeHtml(heroImage.url)}" alt="${escapeHtml(heroImage.title)}" loading="eager" decoding="async" /></figure>`
    : `<div class="hero-media hero-art" aria-hidden="true"><span></span></div>`;

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(copy.title)} | ${escapeHtml(companyName)}</title>
  <meta name="description" content="${escapeHtml((copy.description ?? copy.title).slice(0, 180))}" />
  <meta property="og:title" content="${escapeHtml(copy.title)}" />
  <meta property="og:description" content="${escapeHtml((copy.description ?? copy.title).slice(0, 180))}" />
  ${heroImage ? `<meta property="og:image" content="${escapeHtml(heroImage.url)}" />` : ""}
  ${fontLink ? `<link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin /><link rel="stylesheet" href="${escapeHtml(fontLink)}" />` : ""}
  <style>
    :root {
      --brand-primary: ${escapeHtml(primary)};
      --brand-secondary: ${escapeHtml(secondary)};
      --brand-accent: ${escapeHtml(accent)};
      --brand-on-primary: ${escapeHtml(buttonText)};
      --brand-soft: color-mix(in srgb, ${escapeHtml(primary)} 8%, #FFFFFF);
      --font-headline: ${sanitizeCssValue(brand.typography.headline)};
      --font-body: ${sanitizeCssValue(brand.typography.body)};
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body { margin: 0; font-family: var(--font-body); color: #111827; background: #F8FAFC; line-height: 1.65; -webkit-font-smoothing: antialiased; }
    img { max-width: 100%; display: block; }
    a { color: inherit; }
    .wrap { width: min(1120px, 100% - 2rem); margin-inline: auto; }
    .neutral-note { background: #FEF3C7; color: #78350F; padding: 0.75rem 1rem; font-size: 0.875rem; text-align: center; }
    .site-header { background: #FFFFFF; border-bottom: 1px solid #E5E7EB; position: sticky; top: 0; z-index: 20; }
    .site-header .wrap { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-block: 0.85rem; }
    .brand { display: flex; align-items: center; gap: 0.75rem; min-width: 0; }
    .brand img { height: 2.5rem; width: auto; object-fit: contain; }
    .brand-name { font-family: var(--font-headline); font-weight: 700; font-size: 1.05rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .header-cta { display: none; }
    .hero { padding-block: clamp(2rem, 6vw, 4.5rem); background: linear-gradient(160deg, var(--brand-soft), #FFFFFF 65%); }
    .hero .wrap { display: grid; gap: 2rem; align-items: center; }
    .hero-copy { max-width: 38rem; }
    .eyebrow { margin: 0 0 0.5rem; color: var(--brand-primary); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; font-size: 0.75rem; }
    h1 { font-family: var(--font-headline); font-size: clamp(2rem, 5vw, 3.5rem); line-height: 1.08; margin: 0 0 0.75rem; letter-spacing: -0.02em; }
    .subtitle { font-size: clamp(1.05rem, 2vw, 1.3rem); color: #374151; margin: 0 0 1rem; }
    .description { color: #4B5563; margin: 0 0 1.25rem; }
    .quick-facts { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 1.25rem; }
    .fact { display: inline-flex; align-items: center; gap: 0.4rem; background: #FFFFFF; border: 1px solid #E5E7EB; border-radius: 999px; padding: 0.4rem 0.75rem; font-size: 0.85rem; }
    .hero-actions { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; }
    .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 3rem; padding: 0.75rem 1.35rem; border-radius: 0.85rem; font-weight: 700; text-decoration: none; transition: transform 0.15s ease; }
    .btn-primary { background: var(--brand-primary); color: var(--brand-on-primary); box-shadow: 0 10px 24px color-mix(in srgb, var(--brand-primary) 22%, transparent); }
    .btn-primary:hover { transform: translateY(-1px); }
    .btn-disabled { background: #E5E7EB; color: #6B7280; }
    .reference { margin: 0.85rem 0 0; color: #6B7280; font-size: 0.8rem; }
    .hero-media { margin: 0; border-radius: 1.25rem; overflow: hidden; aspect-ratio: 4 / 3; background: #E5E7EB; box-shadow: 0 20px 50px rgba(15, 23, 42, 0.14); }
    .hero-media img { width: 100%; height: 100%; object-fit: cover; }
    .hero-art { background: linear-gradient(135deg, var(--brand-primary), var(--brand-secondary)); }
    .hero-art span { display: block; width: 60%; height: 60%; margin: 20%; border: 1px solid rgba(255,255,255,0.25); border-radius: 2rem; }
    .section { padding-block: clamp(2rem, 5vw, 3.5rem); }
    .section h2 { font-family: var(--font-headline); font-size: clamp(1.5rem, 3vw, 2.2rem); margin: 0 0 1rem; }
    .price-card { background: #FFFFFF; border: 1px solid #E5E7EB; border-top: 4px solid var(--brand-primary); border-radius: 1rem; padding: 1rem 1.25rem; display: inline-flex; flex-direction: column; gap: 0.2rem; margin-top: 0.5rem; }
    .price-label { font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.08em; color: #6B7280; }
    .price-value { font-size: 1.75rem; color: var(--brand-primary); }
    .inclusions { background: #FFFFFF; }
    .inclusion-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.6rem; }
    .inclusion-list li { position: relative; padding-left: 1.8rem; }
    .inclusion-list li::before { content: "✓"; position: absolute; left: 0; color: var(--brand-primary); font-weight: 800; }
    .rates { background: var(--brand-soft); }
    .rate-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.6rem; }
    .rate-row { display: grid; grid-template-columns: 1fr auto; gap: 0.25rem 1rem; background: #FFFFFF; border: 1px solid #E5E7EB; border-radius: 0.9rem; padding: 0.9rem 1rem; }
    .rate-note { grid-column: 1 / -1; color: #6B7280; font-size: 0.85rem; }
    .rate-price { color: var(--brand-primary); }
    .gallery-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; }
    .gallery-grid figure { margin: 0; border-radius: 0.9rem; overflow: hidden; aspect-ratio: 4 / 3; background: #E5E7EB; }
    .gallery-grid img { width: 100%; height: 100%; object-fit: cover; }
    .conditions { background: #FFFFFF; }
    .condition-list { margin: 0; padding-left: 1.1rem; color: #4B5563; }
    .final-cta { background: var(--brand-primary); color: var(--brand-on-primary); padding-block: clamp(2.25rem, 5vw, 3.5rem); }
    .final-cta h2 { color: inherit; margin-bottom: 0.5rem; }
    .final-cta p { color: inherit; opacity: 0.9; margin: 0 0 1.25rem; }
    .final-cta .btn { background: #FFFFFF; color: var(--brand-primary); }
    .site-footer { background: #0F172A; color: #E5E7EB; padding-block: 2rem; font-size: 0.85rem; }
    .site-footer .wrap { display: flex; flex-wrap: wrap; gap: 1rem; justify-content: space-between; }
    .site-footer a { color: #F9FAFB; }
    @media (min-width: 768px) {
      .hero .wrap { grid-template-columns: 1.05fr 0.95fr; }
      .header-cta { display: inline-flex; min-height: 2.5rem; padding: 0.5rem 1rem; border-radius: 0.6rem; background: var(--brand-primary); color: var(--brand-on-primary); font-weight: 700; text-decoration: none; font-size: 0.85rem; }
      .gallery-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    @media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto !important; transition: none !important; } }
  </style>
</head>
<body data-offer-page="${escapeHtml(input.pageSlug)}" data-page-type="${escapeHtml(pageType)}" data-brand-state="${escapeHtml(brand.identityState)}">
  ${badgeForBrand(brand.identityState, Boolean(input.published))}
  <header class="site-header">
    <div class="wrap">
      <div class="brand">
        ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(companyName)}" />` : ""}
        <span class="brand-name">${escapeHtml(companyName)}</span>
      </div>
      ${cta.destination ? `<a class="header-cta" href="${escapeHtml(cta.destination)}" rel="noopener">${escapeHtml(cta.label)}</a>` : ""}
    </div>
  </header>
  <main>
    <section class="hero">
      <div class="wrap">
        <div class="hero-copy">
          <p class="eyebrow">${isInterest ? "Consulta de disponibilidade" : "Pacote"}</p>
          <h1>${escapeHtml(copy.title)}</h1>
          ${copy.subtitle ? `<p class="subtitle">${escapeHtml(copy.subtitle)}</p>` : ""}
          ${quickFacts ? `<div class="quick-facts">${quickFacts}</div>` : ""}
          ${copy.description ? `<p class="description">${escapeHtml(copy.description)}</p>` : ""}
          ${priceBlock}
          <div class="hero-actions">${ctaButton}</div>
          <p class="reference">Referência: ${escapeHtml(reference)}</p>
        </div>
        ${heroMedia}
      </div>
    </section>
    ${renderInclusions(offer)}
    ${renderDailyRates(offer)}
    ${renderGallery(media.slice(1))}
    ${renderConditions(offer)}
    <section class="final-cta">
      <div class="wrap">
        <h2>${isInterest ? "Consulte disponibilidade" : "Pronto para garantir?"}</h2>
        <p>${isInterest
          ? `Fale com ${escapeHtml(contactLabel)} para consultar datas e condições desta oferta.`
          : `Fale com ${escapeHtml(contactLabel)} pelo canal oficial e informe a referência ${escapeHtml(reference)}.`}</p>
        ${ctaButton}
      </div>
    </section>
  </main>
  <footer class="site-footer">
    <div class="wrap">
      <span>${escapeHtml(companyName)}${brand.segment ? ` · ${escapeHtml(brand.segment)}` : ""}</span>
      <span>${site ? `<a href="${escapeHtml(site)}" rel="noopener">${escapeHtml(site.replace(/^https?:\/\//, ""))}</a>` : `Referência ${escapeHtml(reference)}`}</span>
    </div>
  </footer>
</body>
</html>`;

  const validation = validateOfferPage({
    pageType,
    offer,
    brand,
    cta,
    html,
    fieldSources: input.fieldSources,
  });

  return {
    html,
    cta,
    copy,
    validation,
  };
}

function issue(
  code: string,
  message: string,
  field?: string,
): OfferPageValidationIssue {
  return { code, message, field };
}

/**
 * Validação executada no servidor antes de aprovar/publicar. O cliente só
 * exibe o resultado — não é possível "pular" blockers pelo navegador.
 */
export function validateOfferPage(input: {
  pageType: OfferPageType;
  offer: OfferPageData;
  brand: OfferPageBrandSnapshot & { site?: string | null; companyName?: string };
  cta: ResolvedCta;
  html: string;
  fieldSources?: Record<string, OfferPageFieldSource>;
}): OfferPageValidation {
  const blockers: OfferPageValidationIssue[] = [];
  const warnings: OfferPageValidationIssue[] = [];

  const missing = essentialFields(input.pageType, input.offer, input.brand);
  for (const field of missing) {
    const labels: Record<string, string> = {
      title: "Título da oferta",
      period: "Período (início e fim)",
      price: "Valor do pacote ou diárias",
      inclusions: "Inclusões do pacote",
      contact: "Canal oficial de atendimento",
      brandIdentity: "Perfil de marca aprovado",
    };
    blockers.push(issue(`essential_${field}`, `Campo essencial ausente: ${labels[field] ?? field}.`, field));
  }
  if (input.pageType === "pacote_completo" && !list(input.offer.conditions).length) {
    warnings.push(issue("conditions_missing", "Condições comerciais não informadas.", "conditions"));
  }
  if (!text(input.offer.description)) {
    warnings.push(issue("description_missing", "Descrição da oferta não informada; a página usa o texto estruturado.", "description"));
  }

  const contrast = contrastRatio(readableTextColor(input.brand.primaryColor), input.brand.primaryColor);
  if (contrast < 4.5) {
    blockers.push(issue("contrast_cta", `Contraste do botão abaixo do mínimo (${contrast}:1).`, "brandPalette"));
  }
  const bodyContrast = contrastRatio("#111827", "#FFFFFF");
  if (bodyContrast < 4.5) {
    warnings.push(issue("contrast_body", `Contraste do corpo de texto abaixo do recomendado (${bodyContrast}:1).`));
  }

  const mobileIssues: string[] = [];
  if (!/<meta[^>]+name=["']viewport["']/i.test(input.html)) mobileIssues.push("meta viewport ausente");
  if (!/@media\s*\(/i.test(input.html)) mobileIssues.push("nenhum breakpoint responsivo");
  if (/(?:^|[;{])\s*width:\s*(?:[4-9]\d\d|\d{4,})px/i.test(input.html.replace(/@media[^{]+\{[\s\S]*?\}\s*\}/gi, ""))) {
    mobileIssues.push("largura fixa acima de 400px fora de media query");
  }
  if (mobileIssues.length) {
    blockers.push(issue("mobile_layout", `Formatação em celular: ${mobileIssues.join("; ")}.`, "mobile"));
  }

  const ctaIssues = [...input.cta.issues];
  if (!input.cta.destination) ctaIssues.push("Destino do CTA não configurado.");
  if (input.brand.contact.whatsapp && input.cta.channel !== "whatsapp") {
    ctaIssues.push("O CTA não está usando o WhatsApp oficial do tenant.");
  }
  if (input.cta.destination && input.cta.channel === "whatsapp") {
    const digits = onlyDigits(input.cta.destination.split("?")[0]?.replace(/^https?:\/\/(?:www\.)?wa\.me\//i, ""));
    const official = normalizeWhatsApp(input.brand.contact.whatsapp);
    if (official && digits !== official) ctaIssues.push("O número do CTA difere do WhatsApp oficial.");
  }
  if (input.cta.destination && input.cta.channel === "url") {
    const host = safeHost(input.cta.destination);
    const siteHost = input.brand.site ? safeHost(input.brand.site) : null;
    if (input.cta.destination.startsWith("http") && host && host !== "wa.me" && !siteHost && !/appvendorai\.com$/i.test(host)) {
      warnings.push(issue("cta_domain", "Destino do CTA fora dos domínios conhecidos do tenant.", "cta"));
    }
  }
  const blockingCtaIssues = dedupe(ctaIssues).filter(
    (message) => !/usando o canal cadastrado|usando o WhatsApp cadastrado/i.test(message),
  );
  for (const message of dedupe(ctaIssues)) {
    if (/usando o canal cadastrado|usando o WhatsApp cadastrado/i.test(message)) {
      warnings.push(issue("cta_fallback", message, "cta"));
    } else {
      blockers.push(issue("cta_destination", message, "cta"));
    }
  }

  const brandIssues: string[] = [];
  if (input.brand.identityState !== "approved") {
    if (input.pageType === "pacote_completo") {
      brandIssues.push("A marca ainda não foi aprovada; publique como captação de interesse ou aprove a identidade.");
    } else {
      warnings.push(issue("brand_neutral", "Página publicada em identidade neutra identificada.", "brandIdentity"));
    }
  }
  if (input.brand.identityState === "suggested") {
    warnings.push(issue("brand_suggestion", "Há cores extraídas do logo aguardando aprovação do administrador.", "brandPalette"));
  }

  const brandCheckOk = input.brand.identityState === "approved" || input.pageType === "captacao_interesse";
  return {
    ok: blockers.length === 0,
    blockers,
    warnings,
    checks: {
      essential: { ok: missing.length === 0, missing },
      contrast: {
        ok: contrast >= 4.5,
        ratio: contrast,
        foreground: readableTextColor(input.brand.primaryColor),
        background: input.brand.primaryColor,
      },
      mobile: { ok: mobileIssues.length === 0, issues: mobileIssues },
      cta: { ok: blockingCtaIssues.length === 0 && Boolean(input.cta.destination), destination: input.cta.destination, issues: dedupe(ctaIssues) },
      brand: { state: input.brand.identityState, ok: brandCheckOk, issues: brandIssues },
    },
    validatedAt: new Date().toISOString(),
  };
}

/**
 * Prévia de captação de interesse: usada quando faltam dados essenciais para
 * anunciar o pacote completo, mas o tenant quer registrar procura.
 */
export function buildInterestCaptureDocument(input: Omit<OfferPageGeneratorInput, "pageType">): OfferPageDocument {
  return buildOfferPageHtml({ ...input, pageType: "captacao_interesse" });
}

export function buildWhatsAppInterestLink(
  brand: OfferPageBrandSnapshot & { site?: string | null },
  title: string,
  reference: string,
): string | null {
  if (!brand.contact.whatsapp) return null;
  return buildWhatsAppLink(
    brand.contact.whatsapp,
    `Olá! Gostaria de saber mais sobre ${title} (ref: ${reference}). Poderia me passar as condições?`,
  );
}
