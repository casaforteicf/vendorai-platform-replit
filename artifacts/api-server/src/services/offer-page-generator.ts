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
  mixHex,
  readableTextColor,
  relativeLuminance,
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

function initials(value: string): string {
  return value
    .split(/\s+/)
    .map((part) => part.replace(/[^A-Za-zÀ-ÿ0-9]/g, ""))
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

const ICON_PATHS: Record<string, string> = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  whatsapp: '<path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l2.2-5.2A8.5 8.5 0 1 1 21 11.5Z"/><path d="M8.5 9.5c.4 2.4 2.1 4.1 4.5 4.5"/>',
  arrow: '<path d="M7 17 17 7M8 7h9v9"/>',
  spark: '<path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3Z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  shield: '<path d="M12 3 5 6v5c0 5 3.5 8.5 7 10 3.5-1.5 7-5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
};

function icon(name: keyof typeof ICON_PATHS, className = "icon"): string {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}


function sectionIndex(index: string, label: string): string {
  return `<span class="section-index" aria-hidden="true">${index}</span>${escapeHtml(label)}`;
}

function offerStamp(startDate: unknown, endDate: unknown): string | null {
  const start = String(startDate ?? "").slice(0, 10);
  const end = String(endDate ?? "").slice(0, 10);
  const monthNames = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
  const parse = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    return { year: match[1]!, month: Number(match[2]), day: match[3]! };
  };
  const a = parse(start);
  const b = parse(end);
  if (!a || !b) return null;
  const dateLabel = a.month === b.month
    ? `${a.day}—${b.day} ${monthNames[a.month - 1]}`
    : `${a.day} ${monthNames[a.month - 1]} — ${b.day} ${monthNames[b.month - 1]}`;
  return `<div class="offer-stamp" aria-hidden="true"><span>${escapeHtml(dateLabel)}</span><strong>${escapeHtml(a.year)}</strong></div>`;
}

function badgeForBrand(state: OfferPageBrandSnapshot["identityState"], published: boolean): string {
  if (state === "approved") return "";
  const label = published
    ? "Identidade neutra — marca em aprovação"
    : "Prévia neutra — identidade da marca ainda não aprovada";
  return `<div class="preview-note" role="status"><span class="preview-note-mark">${icon("spark", "icon icon-sm")}</span><p><strong>${escapeHtml(label)}.</strong> A paleta, o logo e as fotos só entram após a aprovação do administrador do tenant.</p></div>`;
}

function renderHeroFacts(offer: OfferPageData, period: string | null, inclusions: string[]): string {
  const facts: string[] = [];
  if (period) {
    facts.push(`<span class="hero-fact">${icon("calendar", "icon icon-sm")}<span>${escapeHtml(period)}</span></span>`);
  }
  if (inclusions.length) {
    const summary = inclusions.slice(0, 3).join(" · ");
    facts.push(`<span class="hero-fact">${icon("check", "icon icon-sm")}<span>${escapeHtml(summary)}${inclusions.length > 3 ? ` · +${inclusions.length - 3}` : ""}</span></span>`);
  }
  if (!facts.length) return "";
  return `<div class="hero-facts">${facts.join("")}</div>`;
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
      <div class="wrap rates-grid">
        <div class="section-heading">
          <p class="eyebrow">Diárias</p>
          <h2 id="diarias-title">Valores por período</h2>
          <p class="section-note">Os valores abaixo são os cadastrados nesta oferta.</p>
        </div>
        <ul class="rate-list">${rows}</ul>
      </div>
    </section>`;
}

function renderInclusions(offer: OfferPageData): string {
  const inclusions = list(offer.inclusions);
  if (!inclusions.length) return "";
  const items = inclusions.map((item) => `
    <li>
      <span class="inclusion-check">${icon("check", "icon")}</span>
      <span>${escapeHtml(item)}</span>
    </li>`).join("");
  return `
    <section class="section inclusions" id="inclusoes" aria-labelledby="inclusoes-title">
      <div class="wrap">
        <div class="section-heading section-heading-wide">
          <p class="eyebrow">${sectionIndex("02", "O que está incluído")}</p>
          <h2 id="inclusoes-title">Tudo o que a sua estadia inclui</h2>
        </div>
        <ul class="inclusion-grid">${items}</ul>
      </div>
    </section>`;
}

function renderConditions(offer: OfferPageData): string {
  const conditions = list(offer.conditions);
  if (!conditions.length) return "";
  return `
    <section class="section conditions" id="condicoes" aria-labelledby="condicoes-title">
      <div class="wrap conditions-grid">
        <div class="section-heading">
          <p class="eyebrow">${sectionIndex("04", "Antes de reservar")}</p>
          <h2 id="condicoes-title">Condições da oferta</h2>
        </div>
        <ul class="condition-list">
          ${conditions.map((item) => `<li><span class="rule" aria-hidden="true"></span><span>${escapeHtml(item)}</span></li>`).join("")}
        </ul>
      </div>
    </section>`;
}

function isRoomMedia(title: string): boolean {
  return /quarto|suite|suíte|cabana|apartamento|chal[eé]|loft|bangal[oô]/i.test(title);
}

function renderGallery(
  media: Array<{ id: string; url: string; title: string }>,
  roomMedia: Array<{ id: string; url: string; title: string }> = [],
): string {
  if (!media.length && !roomMedia.length) return "";
  const total = media.length + roomMedia.length;
  const rooms = roomMedia.length
    ? `<div class="stay-block">
        <div class="subhead">
          <h3>Onde você vai ficar</h3>
          <p>Ambientes do hotel incluídos na experiência.</p>
        </div>
        <div class="stay-grid">
          ${roomMedia.map((item) => `
            <article class="stay-card">
              <figure><img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" onerror="this.parentElement.style.display='none'" /></figure>
              <div><h4>${escapeHtml(item.title)}</h4><p>Acomodação do hotel</p></div>
            </article>`).join("")}
        </div>
      </div>`
    : "";
  const gallery = media.length
    ? `<div class="gallery-head">
        <h3>Galeria</h3>
        <p class="gallery-count">${media.length} ${media.length === 1 ? "foto" : "fotos"}</p>
      </div>
      <div class="gallery-mosaic ${media.length > 3 ? "gallery-many" : `gallery-count-${Math.min(media.length, 3)}`}">
        ${media.map((item, index) => `
          <figure class="gallery-item gallery-item-${index + 1}">
            <img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" onerror="this.parentElement.style.display='none'" />
            <figcaption>${escapeHtml(item.title)}</figcaption>
          </figure>`).join("")}
      </div>`
    : "";
  return `
    <section class="section gallery" id="espaco" aria-labelledby="galeria-title">
      <div class="wrap">
        <div class="gallery-head">
          <div class="section-heading">
            <p class="eyebrow">${sectionIndex("03", "O espaço")}</p>
            <h2 id="galeria-title">Por dentro da experiência</h2>
          </div>
          <p class="gallery-count">${total} ${total === 1 ? "foto" : "fotos"}</p>
        </div>
        ${rooms}
        ${gallery}
      </div>
    </section>`;
}

function renderLocation(brand: OfferPageBrandSnapshot): string {
  const city = brand.location?.city ?? null;
  const state = brand.location?.state ?? null;
  if (!city && !state) return "";
  const place = [city, state].filter(Boolean).join(", ");
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
  return `
    <section class="section location" id="localizacao" aria-labelledby="localizacao-title">
      <div class="wrap location-grid">
        <div class="location-copy">
          <p class="eyebrow">Localização</p>
          <h2 id="localizacao-title">${escapeHtml(place)}</h2>
          ${brand.location?.address ? `<p class="location-address">${escapeHtml(brand.location.address)}</p>` : `<p class="location-address">Consulte o endereço completo com a equipe.</p>`}
          <a class="location-link" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener">Abrir no mapa ${icon("arrow", "icon icon-sm")}</a>
        </div>
        <div class="location-art" aria-hidden="true">
          <svg class="location-map" viewBox="0 0 600 400" fill="none" preserveAspectRatio="none">
            <path d="M-30 330 C 90 250, 180 350, 300 270 S 470 190, 640 240" stroke="currentColor" stroke-width="2" opacity=".22"/>
            <path d="M-30 240 C 100 170, 210 260, 330 195 S 500 120, 640 170" stroke="currentColor" stroke-width="1.5" opacity=".16"/>
            <path d="M120 440 C 180 310, 90 250, 190 130 S 280 -20, 230 -40" stroke="currentColor" stroke-width="1.5" opacity=".14"/>
            <path d="M430 440 C 400 330, 470 260, 420 150 S 360 20, 390 -30" stroke="currentColor" stroke-width="1.5" opacity=".12"/>
            <circle cx="300" cy="196" r="3" fill="currentColor" opacity=".5"/>
            <circle cx="300" cy="196" r="46" stroke="currentColor" stroke-width="1" opacity=".18"/>
          </svg>
          <span class="location-ring location-ring-1"></span>
          <span class="location-ring location-ring-2"></span>
          <span class="location-pin">${icon("pin", "icon")}</span>
          <span class="location-label">${escapeHtml(city ?? place)}</span>
        </div>
      </div>
    </section>`;
}

function renderFaq(
  offer: OfferPageData,
  brand: OfferPageBrandSnapshot & { site?: string | null },
  cta: { channel: string; destination: string | null },
  pageType: OfferPageType,
): string {
  const items: Array<{ question: string; answer: string }> = [];
  const inclusions = list(offer.inclusions);
  const conditions = list(offer.conditions);
  const period = formatPeriod(offer.startDate, offer.endDate);
  if (inclusions.length) {
    items.push({
      question: "O que está incluído?",
      answer: inclusions.map((item) => `<li>${escapeHtml(item)}</li>`).join(""),
    });
  }
  if (period) {
    items.push({ question: "Qual é o período da oferta?", answer: `<p>${escapeHtml(period)}.</p>` });
  }
  items.push({
    question: "Como faço a reserva?",
    answer: `<p>${cta.channel === "whatsapp"
      ? "Pelo WhatsApp oficial do hotel, com a referência desta oferta."
      : "Pelo canal oficial de atendimento, com a referência desta oferta."}${pageType === "captacao_interesse" ? " A equipe confirma disponibilidade e valores." : ""}</p>`,
  });
  if (conditions.length) {
    items.push({
      question: "Quais são as condições?",
      answer: `<ul>${conditions.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`,
    });
  }
  if (brand.location?.city || brand.location?.state) {
    items.push({
      question: "Onde fica?",
      answer: `<p>${escapeHtml([brand.location.city, brand.location.state].filter(Boolean).join(", "))}.${brand.site ? ` <a href="${escapeHtml(brand.site)}" rel="noopener">Ver no site</a>.` : ""}</p>`,
    });
  }
  if (!items.length) return "";
  return `
    <section class="section faq" id="faq" aria-labelledby="faq-title">
      <div class="wrap faq-grid">
        <div class="section-heading">
          <p class="eyebrow">Perguntas frequentes</p>
          <h2 id="faq-title">Antes de reservar</h2>
        </div>
        <div class="faq-list">
          ${items.map((item) => `
            <details class="faq-item">
              <summary><span>${escapeHtml(item.question)}</span><span class="faq-icon" aria-hidden="true">+</span></summary>
              <div class="faq-answer">${item.answer}</div>
            </details>`).join("")}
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
  const roomMedia = media.slice(1).filter((item) => isRoomMedia(item.title));
  const commonMedia = media.slice(1).filter((item) => !isRoomMedia(item.title));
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
  const deep = relativeLuminance(secondary) < 0.22 ? secondary : mixHex(primary, "#0B1F1C", 0.74);
  const strong = relativeLuminance(secondary) < 0.5 ? secondary : deep;
  const logoBackdrop = brand.logoBackdrop ?? null;
  const isInterest = pageType === "captacao_interesse";
  const fontLink = googleFontsHref(brand.typography.headline, brand.typography.body);
  const monogram = initials(companyName) || "V";
  const stamp = offerStamp(offer.startDate, offer.endDate);
  const heroFacts = renderHeroFacts(offer, period, inclusions);
  const priceLabel = isInterest ? "Sob consulta" : "Valor do pacote";
  const priceValue = price ?? (isInterest ? "Consulte a equipe" : "A confirmar");
  const ctaButton = cta.destination
    ? `<a class="btn btn-solid" href="${escapeHtml(cta.destination)}" rel="noopener" data-cta-reference="${escapeHtml(reference)}">${escapeHtml(cta.label)} ${icon("arrow", "icon icon-sm")}</a>`
    : `<span class="btn btn-disabled" aria-disabled="true">${escapeHtml(cta.label)}</span>`;
  const heroCta = cta.destination
    ? `<a class="btn btn-light" href="${escapeHtml(cta.destination)}" rel="noopener" data-cta-reference="${escapeHtml(reference)}">${escapeHtml(cta.label)} ${icon("arrow", "icon icon-sm")}</a>`
    : `<span class="btn btn-disabled" aria-disabled="true">${escapeHtml(cta.label)}</span>`;
  const finalButtonStyle = contrastRatio(primary, deep) >= 3
    ? `background:${primary};color:${buttonText}`
    : `background:#FFFFFF;color:${strong}`;
  const finalCta = cta.destination
    ? `<a class="btn btn-final" style="${finalButtonStyle}" href="${escapeHtml(cta.destination)}" rel="noopener" data-cta-reference="${escapeHtml(reference)}">${escapeHtml(cta.label)} ${icon("arrow", "icon icon-sm")}</a>`
    : `<span class="btn btn-disabled" aria-disabled="true">${escapeHtml(cta.label)}</span>`;

  const heroVisual = heroImage
    ? `<div class="hero-media"><img src="${escapeHtml(heroImage.url)}" alt="${escapeHtml(heroImage.title)}" loading="eager" fetchpriority="high" decoding="async" onerror="this.parentElement.style.display='none'" /></div>`
    : `<div class="hero-art" aria-hidden="true"><span class="hero-ring hero-ring-1"></span><span class="hero-ring hero-ring-2"></span><span class="hero-ring hero-ring-3"></span><span class="hero-monogram">${escapeHtml(monogram)}</span></div>`;

  const hero = `
    <section class="hero" aria-labelledby="offer-title">
      ${heroVisual}
      <div class="hero-shade" aria-hidden="true"></div>
      ${stamp ?? ""}
      <div class="hero-inner wrap">
        <p class="hero-kicker">${isInterest ? "Consulta de disponibilidade" : "Pacote"}</p>
        <h1 id="offer-title">${escapeHtml(copy.title)}</h1>
        ${copy.subtitle ? `<p class="hero-subtitle">${escapeHtml(copy.subtitle)}</p>` : ""}
        ${heroFacts}
        <div class="hero-actions">
          ${heroCta}
          <a class="btn btn-ghost" href="#inclusoes">Ver o que inclui</a>
        </div>
      </div>
      <div class="hero-foot wrap">
        <span class="hero-company">${escapeHtml(companyName)}${brand.segment ? ` · ${escapeHtml(brand.segment)}` : ""}</span>
        <span class="hero-reference">Ref. ${escapeHtml(reference)}</span>
      </div>
    </section>`;

  const bookingCard = `
    <aside class="booking-card" id="reservar" aria-label="Resumo da oferta">
      <p class="booking-label">${escapeHtml(priceLabel)}</p>
      <p class="booking-price">${escapeHtml(priceValue)}</p>
      ${period ? `<p class="booking-period">${icon("calendar", "icon icon-sm")} ${escapeHtml(period)}</p>` : ""}
      <div class="booking-divider" aria-hidden="true"></div>
      ${ctaButton}
      <p class="booking-note">${isInterest ? "A equipe confirma datas e valores pelo canal oficial." : "Reserva pelo canal oficial, com a referência desta oferta."}</p>
      <p class="booking-reference">Ref. ${escapeHtml(reference)}</p>
    </aside>`;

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
      --brand-primary: ${sanitizeCssValue(primary)};
      --brand-secondary: ${sanitizeCssValue(secondary)};
      --brand-accent: ${sanitizeCssValue(accent)};
      --on-brand: ${sanitizeCssValue(buttonText)};
      --brand-deep: ${sanitizeCssValue(deep)};
      --brand-strong: ${sanitizeCssValue(strong)};
      --paper: color-mix(in srgb, ${sanitizeCssValue(primary)} 3%, #FBFAF7);
      --paper-deep: color-mix(in srgb, ${sanitizeCssValue(primary)} 7%, #F4F1EA);
      --ink: ${sanitizeCssValue(deep)};
      --muted: color-mix(in srgb, ${sanitizeCssValue(deep)} 58%, #FFFFFF);
      --line: color-mix(in srgb, ${sanitizeCssValue(secondary)} 18%, #D8D3C8);
      --sand: color-mix(in srgb, ${sanitizeCssValue(primary)} 12%, #FBF8EE);
      --font-headline: ${sanitizeCssValue(brand.typography.headline)};
      --font-body: ${sanitizeCssValue(brand.typography.body)};
      --font-mono: "SFMono-Regular", "Cascadia Code", "Roboto Mono", ui-monospace, monospace;
      --shadow-card: 0 24px 60px -30px rgba(15, 32, 28, 0.35);
      --radius-lg: 1.5rem;
      --radius-md: 1rem;
      --wrap: 1180px;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body { margin: 0; background: var(--paper); color: var(--ink); font-family: var(--font-body); line-height: 1.65; -webkit-font-smoothing: antialiased; padding-bottom: 0; }
    img { display: block; max-width: 100%; }
    a { color: inherit; }
    .wrap { width: min(var(--wrap), 100% - 2rem); margin-inline: auto; }
    .icon { width: 1.15rem; height: 1.15rem; flex: 0 0 auto; }
    .icon-sm { width: 0.95rem; height: 0.95rem; }
    .preview-note { display: flex; align-items: flex-start; gap: 0.65rem; padding: 0.8rem 1rem; background: #FEF3C7; color: #78350F; font-size: 0.82rem; line-height: 1.45; }
    .preview-note p { margin: 0; max-width: 70rem; }
    .preview-note-mark { display: inline-flex; padding-top: 0.1rem; }
    .site-header { position: sticky; top: 0; z-index: 40; background: color-mix(in srgb, var(--paper) 88%, transparent); border-bottom: 1px solid var(--line); backdrop-filter: blur(14px); }
    .header-inner { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-block: 0.7rem; }
    .brand-lockup { display: flex; align-items: center; gap: 0.75rem; min-width: 0; text-decoration: none; }
    .logo-plate { display: inline-flex; align-items: center; justify-content: center; background: #FFFFFF; border: 1px solid var(--line); border-radius: 0.55rem; padding: 0.45rem 0.6rem; min-height: 2.6rem; }
    .logo-plate img { height: 1.8rem; width: auto; max-width: 7.5rem; object-fit: contain; }
    .brand-name { font-family: var(--font-headline); font-size: 1.02rem; font-weight: 700; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink); }
    .header-cta { display: none; }
    .header-nav { display: none; }
    .hero { position: relative; isolation: isolate; overflow: hidden; color: #FFFFFF; min-height: clamp(34rem, 74vh, 46rem); background: linear-gradient(135deg, var(--brand-secondary) 0%, var(--brand-deep) 100%); display: flex; flex-direction: column; justify-content: flex-end; }
    .hero::before, .hero::after { content: ""; position: absolute; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.16); pointer-events: none; z-index: 0; }
    .hero::before { width: 38rem; height: 38rem; right: -10rem; top: -13rem; }
    .hero::after { width: 23rem; height: 23rem; right: -2rem; top: -5rem; border-color: rgba(255, 255, 255, 0.12); }
    .hero-media, .hero-art, .hero-shade { position: absolute; inset: 0; }
    .hero-media { z-index: 1; }
    .hero-art { z-index: 0; }
    .hero-shade { z-index: 2; }
    .hero-media img { width: 100%; height: 100%; object-fit: cover; }
    .hero-art { background: radial-gradient(120% 120% at 85% 10%, color-mix(in srgb, var(--brand-secondary) 82%, #FFFFFF) 0%, var(--brand-primary) 48%, var(--brand-deep) 100%); overflow: hidden; }
    .hero-ring { position: absolute; border: 1px solid rgba(255, 255, 255, 0.22); border-radius: 50%; }
    .hero-ring-1 { width: 34rem; height: 34rem; right: -9rem; top: -8rem; }
    .hero-ring-2 { width: 24rem; height: 24rem; right: -4rem; top: -3rem; border-color: rgba(255, 255, 255, 0.16); }
    .hero-ring-3 { width: 14rem; height: 14rem; right: 1rem; top: 2rem; border-color: rgba(255, 255, 255, 0.12); }
    .hero-monogram { position: absolute; right: 2.5rem; bottom: 1.5rem; font-family: var(--font-headline); font-size: clamp(7rem, 18vw, 15rem); line-height: 0.8; color: rgba(255, 255, 255, 0.14); letter-spacing: -0.07em; }
    .hero-shade { background: linear-gradient(100deg, color-mix(in srgb, var(--brand-deep) 24%, #050607) 0%, color-mix(in srgb, var(--brand-deep) 16%, #050607) 48%, rgba(5, 6, 7, 0.18) 100%), linear-gradient(0deg, rgba(5, 6, 7, 0.62) 0%, transparent 48%); }
    .hero-inner { position: relative; z-index: 3; padding-block: clamp(4rem, 10vw, 7rem) clamp(3rem, 6vw, 5rem); }
    .hero-kicker { margin: 0 0 1rem; font-family: var(--font-mono); font-size: 0.72rem; letter-spacing: 0.18em; text-transform: uppercase; color: color-mix(in srgb, #FFFFFF 80%, var(--brand-accent)); }
    h1 { margin: 0; font-family: var(--font-headline); font-weight: 600; font-size: clamp(2.6rem, 6.4vw, 5.4rem); line-height: 0.98; letter-spacing: -0.035em; max-width: 13ch; text-wrap: balance; }
    .hero-subtitle { margin: 1.1rem 0 0; max-width: 38ch; font-size: clamp(1.05rem, 1.6vw, 1.3rem); line-height: 1.5; color: rgba(255, 255, 255, 0.9); }
    .hero-facts { display: flex; flex-wrap: wrap; gap: 0.55rem; margin-top: 1.4rem; }
    .hero-fact { display: inline-flex; align-items: center; gap: 0.5rem; padding: 0.48rem 0.8rem; border: 1px solid rgba(255, 255, 255, 0.28); border-radius: 999px; background: rgba(12, 25, 22, 0.28); backdrop-filter: blur(8px); font-size: 0.82rem; line-height: 1.25; }
    .hero-actions { display: flex; flex-wrap: wrap; gap: 0.7rem; align-items: center; margin-top: 1.7rem; }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; min-height: 3rem; padding: 0.72rem 1.15rem; border-radius: 0.72rem; font-weight: 700; font-size: 0.9rem; line-height: 1; text-decoration: none; transition: transform 180ms ease, background 180ms ease, color 180ms ease, border-color 180ms ease; }
    .btn:hover { transform: translateY(-1px); }
    .btn-solid { background: var(--brand-primary); color: var(--on-brand); box-shadow: 0 14px 30px -18px color-mix(in srgb, var(--brand-primary) 80%, transparent); width: 100%; }
    .btn-light { background: #FFFFFF; color: var(--brand-strong); }
    .btn-ghost { border: 1px solid rgba(255, 255, 255, 0.4); color: #FFFFFF; background: rgba(255, 255, 255, 0.04); }
    .btn-disabled { background: rgba(255, 255, 255, 0.16); color: rgba(255, 255, 255, 0.7); cursor: not-allowed; }
    .hero-foot { position: relative; z-index: 3; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.5rem; padding-bottom: 1.1rem; font-family: var(--font-mono); font-size: 0.68rem; letter-spacing: 0.06em; text-transform: uppercase; color: rgba(255, 255, 255, 0.68); }
    .offer-stamp { position: absolute; z-index: 3; top: 2.2rem; right: max(2rem, calc((100vw - var(--wrap)) / 2)); width: 7.2rem; height: 7.2rem; border: 1px solid rgba(255, 255, 255, 0.45); border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.1rem; color: #FFFFFF; transform: rotate(7deg); background: rgba(9, 20, 17, 0.2); backdrop-filter: blur(8px); text-align: center; }
    .offer-stamp span { font-family: var(--font-mono); font-size: 0.58rem; letter-spacing: 0.1em; text-transform: uppercase; }
    .offer-stamp strong { font-family: var(--font-headline); font-size: 1.45rem; line-height: 1; font-weight: 500; }
    .section { padding-block: clamp(3.4rem, 7vw, 5.6rem); }
    section[id] { scroll-margin-top: 5rem; }
    .eyebrow { margin: 0 0 0.65rem; font-family: var(--font-mono); font-size: 0.7rem; letter-spacing: 0.16em; text-transform: uppercase; color: var(--brand-strong); }
    .section-index { display: inline-block; margin-right: 0.65rem; padding-right: 0.65rem; border-right: 1px solid color-mix(in srgb, var(--brand-strong) 35%, transparent); opacity: 0.6; }
    h2 { margin: 0; font-family: var(--font-headline); font-weight: 600; font-size: clamp(1.8rem, 3.2vw, 2.7rem); line-height: 1.08; letter-spacing: -0.025em; text-wrap: balance; }
    .section-heading { max-width: 34rem; }
    .section-heading-wide { max-width: 46rem; }
    .section-note { margin: 0.75rem 0 0; color: var(--muted); font-size: 0.92rem; }
    .story { padding-block: clamp(3rem, 6vw, 5rem); }
    .story-grid { display: grid; gap: 2rem; align-items: start; }
    .story-copy p.lead { margin: 1rem 0 0; max-width: 42rem; color: var(--muted); font-size: clamp(1rem, 1.35vw, 1.12rem); line-height: 1.75; }
    .story-note { margin: 1.4rem 0 0; padding-top: 1rem; border-top: 1px solid var(--line); font-family: var(--font-mono); font-size: 0.68rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
    .booking-card { background: #FFFFFF; border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 1.35rem; box-shadow: var(--shadow-card); }
    .booking-label { margin: 0; font-family: var(--font-mono); font-size: 0.66rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); }
    .booking-price { margin: 0.25rem 0 0; font-family: var(--font-headline); font-size: clamp(2.2rem, 3.4vw, 3rem); line-height: 1; letter-spacing: -0.03em; color: var(--brand-strong); }
    .booking-period { display: flex; align-items: center; gap: 0.45rem; margin: 0.75rem 0 0; color: var(--muted); font-size: 0.85rem; }
    .booking-divider { height: 1px; background: var(--line); margin: 1rem 0; }
    .booking-note { margin: 0.75rem 0 0; color: var(--muted); font-size: 0.76rem; line-height: 1.5; }
    .booking-reference { margin: 0.8rem 0 0; font-family: var(--font-mono); font-size: 0.64rem; color: var(--muted); word-break: break-word; }
    .inclusions { background: var(--sand); }
    .inclusion-grid { display: grid; gap: 0.65rem; margin: 1.8rem 0 0; padding: 0; list-style: none; }
    .inclusion-grid li { display: flex; align-items: flex-start; gap: 0.8rem; padding: 0.95rem 0; border-bottom: 1px solid var(--line); font-size: 0.98rem; }
    .inclusion-check { display: inline-flex; align-items: center; justify-content: center; width: 1.7rem; height: 1.7rem; border-radius: 50%; background: rgba(255, 255, 255, 0.72); color: var(--brand-strong); flex: 0 0 auto; }
    .gallery { background: var(--paper); }
    .stay-block { margin-bottom: 2.2rem; }
    .subhead { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.6rem; margin-bottom: 0.9rem; }
    .subhead h3, .gallery-head h3 { margin: 0; font-family: var(--font-headline); font-size: clamp(1.25rem, 2vw, 1.6rem); letter-spacing: -0.02em; }
    .subhead p { margin: 0; color: var(--muted); font-size: 0.85rem; }
    .stay-grid { display: grid; gap: 0.8rem; grid-template-columns: 1fr; }
    .stay-card { border: 1px solid var(--line); border-radius: var(--radius-md); overflow: hidden; background: #FFFFFF; }
    .stay-card figure { margin: 0; aspect-ratio: 4 / 3; overflow: hidden; background: linear-gradient(135deg, color-mix(in srgb, var(--brand-primary) 16%, #EFE7DA), var(--paper-deep)); }
    .stay-card img { width: 100%; height: 100%; object-fit: cover; }
    .stay-card div { padding: 0.9rem 1rem; }
    .stay-card h4 { margin: 0; font-family: var(--font-headline); font-size: 1.05rem; }
    .stay-card p { margin: 0.15rem 0 0; color: var(--muted); font-size: 0.78rem; }
    .gallery-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 1rem; margin-bottom: 1.4rem; }
    .gallery-count { margin: 0; font-family: var(--font-mono); font-size: 0.68rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); }
    .gallery-mosaic { display: grid; gap: 0.75rem; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .gallery-item { position: relative; margin: 0; overflow: hidden; border-radius: var(--radius-md); background: linear-gradient(135deg, color-mix(in srgb, var(--brand-primary) 16%, #EFE7DA), var(--paper-deep)); aspect-ratio: 4 / 3; }
    .gallery-item img { width: 100%; height: 100%; object-fit: cover; transition: transform 600ms cubic-bezier(0.22, 1, 0.36, 1); }
    .gallery-item:hover img { transform: scale(1.035); }
    .gallery-item figcaption { position: absolute; left: 0.8rem; bottom: 0.8rem; padding: 0.35rem 0.6rem; border-radius: 0.4rem; background: rgba(9, 20, 17, 0.72); color: #FFFFFF; font-size: 0.7rem; backdrop-filter: blur(6px); }
    .gallery-count-1 { grid-template-columns: 1fr; }
    .gallery-count-1 .gallery-item { aspect-ratio: 16 / 8; }
    .gallery-count-2 .gallery-item { aspect-ratio: 4 / 3; }
    .gallery-many { display: flex; gap: 0.75rem; overflow-x: auto; scroll-snap-type: x mandatory; padding-bottom: 0.4rem; -webkit-overflow-scrolling: touch; }
    .gallery-many .gallery-item { flex: 0 0 min(80vw, 24rem); aspect-ratio: 4 / 3; scroll-snap-align: start; }
    .gallery-many::-webkit-scrollbar { height: 6px; }
    .gallery-many::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--brand-strong) 30%, #FFFFFF); border-radius: 99px; }
    .location { background: var(--paper-deep); }
    .location-grid { display: grid; gap: 1.6rem; align-items: center; }
    .location-copy h2 { font-size: clamp(2rem, 4vw, 3.2rem); }
    .location-address { margin: 0.8rem 0 0; color: var(--muted); max-width: 34rem; }
    .location-link { display: inline-flex; align-items: center; gap: 0.45rem; margin-top: 1.1rem; font-weight: 700; color: var(--brand-strong); text-decoration: none; border-bottom: 1px solid currentColor; padding-bottom: 0.15rem; }
    .location-art { position: relative; min-height: 18rem; border-radius: var(--radius-lg); overflow: hidden; background: radial-gradient(120% 120% at 70% 25%, color-mix(in srgb, var(--brand-primary) 38%, #FFFFFF) 0%, color-mix(in srgb, var(--brand-secondary) 24%, #FFFFFF) 55%, var(--paper) 100%); border: 1px solid var(--line); }
    .location-map { position: absolute; inset: 0; width: 100%; height: 100%; color: var(--brand-strong); }
    .location-ring { position: absolute; border: 1px solid color-mix(in srgb, var(--brand-strong) 24%, transparent); border-radius: 50%; }
    .location-ring-1 { width: 20rem; height: 20rem; right: -5rem; top: -6rem; }
    .location-ring-2 { width: 12rem; height: 12rem; right: 1rem; top: -1rem; }
    .location-pin { position: absolute; left: 50%; top: 44%; transform: translate(-50%, -50%); display: inline-flex; align-items: center; justify-content: center; width: 3.2rem; height: 3.2rem; border-radius: 50%; background: var(--brand-primary); color: var(--on-brand); box-shadow: 0 10px 30px color-mix(in srgb, var(--brand-strong) 28%, transparent); }
    .location-pin .icon { width: 1.25rem; height: 1.25rem; }
    .location-label { position: absolute; left: 50%; bottom: 1.2rem; transform: translateX(-50%); padding: 0.35rem 0.7rem; border-radius: 99px; background: rgba(255, 255, 255, 0.8); color: var(--brand-strong); font-family: var(--font-mono); font-size: 0.62rem; letter-spacing: 0.1em; text-transform: uppercase; }
    .faq { background: var(--paper); }
    .faq-grid { display: grid; gap: 1.5rem; align-items: start; }
    .faq-list { border-top: 1px solid var(--line); }
    .faq-item { border-bottom: 1px solid var(--line); }
    .faq-item summary { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 1rem 0; cursor: pointer; list-style: none; font-weight: 700; }
    .faq-item summary::-webkit-details-marker { display: none; }
    .faq-icon { font-family: var(--font-mono); font-size: 1.1rem; color: var(--brand-strong); transition: transform 180ms ease; }
    .faq-item[open] .faq-icon { transform: rotate(45deg); }
    .faq-answer { padding: 0 0 1.1rem; color: var(--muted); font-size: 0.92rem; line-height: 1.65; }
    .faq-answer p { margin: 0; }
    .faq-answer ul { margin: 0; padding-left: 1.1rem; }
    .rates-grid, .conditions-grid { display: grid; gap: 2rem; align-items: start; }
    .rate-list { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
    .rate-row { display: grid; grid-template-columns: 1fr auto; gap: 0.25rem 1rem; padding: 1rem 0; border-bottom: 1px solid var(--line); }
    .rate-label { font-weight: 600; }
    .rate-price { color: var(--brand-strong); font-size: 1.05rem; }
    .rate-note { grid-column: 1 / -1; color: var(--muted); font-size: 0.8rem; }
    .condition-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 0.9rem; }
    .condition-list li { display: flex; gap: 0.8rem; align-items: flex-start; color: var(--muted); font-size: 0.95rem; }
    .rule { width: 1.1rem; height: 1px; background: var(--brand-primary); flex: 0 0 auto; margin-top: 0.8rem; }
    .final { position: relative; overflow: hidden; background: linear-gradient(135deg, var(--brand-deep) 0%, color-mix(in srgb, var(--brand-deep) 70%, #000000) 100%); color: #FFFFFF; padding-block: clamp(3rem, 7vw, 5.5rem); }
    .final-ghost { position: absolute; right: -0.05em; bottom: -0.32em; font-family: var(--font-headline); font-size: clamp(12rem, 32vw, 26rem); line-height: 0.75; color: rgba(255, 255, 255, 0.06); pointer-events: none; }
    .final-inner { position: relative; z-index: 1; display: grid; gap: 1.2rem; align-items: end; }
    .final h2 { color: #FFFFFF; font-size: clamp(2rem, 4vw, 3.4rem); max-width: 18ch; }
    .final p { margin: 0; max-width: 44ch; color: rgba(255, 255, 255, 0.82); }
    .final .btn { justify-self: start; width: auto; }
    .final-ref { font-family: var(--font-mono); font-size: 0.66rem; letter-spacing: 0.06em; color: rgba(255, 255, 255, 0.6); }
    .footer { background: var(--brand-deep); color: rgba(255, 255, 255, 0.72); padding-block: 1.8rem; }
    .footer-inner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.8rem; font-size: 0.78rem; }
    .footer-brand { display: flex; align-items: center; gap: 0.6rem; color: #FFFFFF; font-weight: 700; }
    .footer-brand img { height: 1.4rem; width: auto; }
    .footer-meta { display: flex; flex-wrap: wrap; gap: 0.8rem; }
    .footer a { color: #FFFFFF; }
    .footer-wordmark { margin-top: 1.4rem; padding-top: 1.2rem; border-top: 1px solid rgba(255, 255, 255, 0.12); font-family: var(--font-headline); font-size: clamp(2.6rem, 8vw, 6.8rem); line-height: 0.82; letter-spacing: -0.045em; color: rgba(255, 255, 255, 0.11); overflow: hidden; white-space: nowrap; text-overflow: clip; }
    .mobile-cta { position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; display: flex; align-items: center; justify-content: space-between; gap: 0.8rem; padding: 0.7rem 1rem calc(0.7rem + env(safe-area-inset-bottom)); background: rgba(255, 255, 255, 0.96); border-top: 1px solid var(--line); backdrop-filter: blur(14px); box-shadow: 0 -12px 30px -20px rgba(15, 32, 28, 0.35); }
    .mobile-cta-copy { min-width: 0; }
    .mobile-cta-label { margin: 0; font-family: var(--font-mono); font-size: 0.58rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); }
    .mobile-cta-price { margin: 0; font-family: var(--font-headline); font-size: 1.15rem; font-weight: 700; color: var(--brand-primary); white-space: nowrap; }
    .mobile-cta .btn { width: auto; min-height: 2.8rem; padding-inline: 1rem; white-space: nowrap; }
    a:focus-visible, .btn:focus-visible { outline: 3px solid color-mix(in srgb, var(--brand-accent) 70%, #FFFFFF); outline-offset: 3px; }
    @media (min-width: 768px) {
      .wrap { width: min(var(--wrap), 100% - 3.5rem); }
      .header-cta { display: inline-flex; min-height: 2.5rem; padding: 0.55rem 0.9rem; border-radius: 0.55rem; background: var(--brand-primary); color: var(--on-brand); font-weight: 700; font-size: 0.8rem; text-decoration: none; }
      .story-grid { grid-template-columns: minmax(0, 1.35fr) minmax(18rem, 0.65fr); gap: 3.5rem; align-items: center; }
      .story { padding-top: 0; }
      .story-grid { margin-top: -5.5rem; position: relative; z-index: 3; align-items: start; }
      .story-copy { padding-top: 6.8rem; }
      .booking-card { position: relative; top: auto; }
      .hero-reference { display: none; }
      .inclusion-grid { grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); column-gap: 2.5rem; }
      .gallery-mosaic { grid-template-columns: repeat(12, minmax(0, 1fr)); grid-auto-rows: 16rem; }
      .gallery-count-1 { grid-auto-rows: auto; }
      .gallery-count-1 .gallery-item { grid-column: span 12; aspect-ratio: 16 / 7; }
      .gallery-count-2 .gallery-item-1 { grid-column: span 7; }
      .gallery-count-2 .gallery-item-2 { grid-column: span 5; }
      .gallery-count-3 .gallery-item-1 { grid-column: span 7; grid-row: span 2; }
      .gallery-count-3 .gallery-item-2, .gallery-count-3 .gallery-item-3 { grid-column: span 5; }
      .gallery-item { aspect-ratio: auto; }
      .gallery-count-2 .gallery-item, .gallery-count-3 .gallery-item { aspect-ratio: auto; height: 100%; }
      .rates-grid, .conditions-grid { grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr); gap: 4rem; }
      .stay-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
      .location-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr); gap: 4rem; }
      .faq-grid { grid-template-columns: minmax(0, 0.75fr) minmax(0, 1.25fr); gap: 4rem; }
      .gallery-many .gallery-item { flex-basis: 22rem; }
      .final-inner { grid-template-columns: minmax(0, 1.5fr) auto; }
      .final .btn { justify-self: end; }
      .mobile-cta { display: none; }
    }
    @media (min-width: 1024px) {
      .header-nav { display: flex; align-items: center; gap: 1.4rem; margin-left: auto; margin-right: 1.2rem; font-family: var(--font-mono); font-size: 0.64rem; letter-spacing: 0.08em; text-transform: uppercase; }
      .header-nav a { text-decoration: none; color: var(--muted); }
      .header-nav a:hover { color: var(--brand-strong); }
    }
    @media (max-width: 767px) {
      body { padding-bottom: calc(4.8rem + env(safe-area-inset-bottom)); }
      .hero { min-height: 35rem; }
      .hero-monogram { right: 1rem; bottom: 0.5rem; opacity: 0.8; }
      .offer-stamp { width: 5.6rem; height: 5.6rem; top: 1rem; right: 1rem; }
      .offer-stamp strong { font-size: 1.05rem; }
      .offer-stamp span { font-size: 0.5rem; }
      .footer-wordmark { white-space: normal; font-size: clamp(2rem, 12vw, 3.2rem); line-height: 0.95; }
      .hero-actions .btn { width: 100%; }
      .hero-foot { padding-bottom: 1.4rem; }
      .booking-card { border-radius: var(--radius-md); }
      .gallery-count-2, .gallery-count-3 { grid-template-columns: 1fr; }
      .gallery-count-2 .gallery-item, .gallery-count-3 .gallery-item { aspect-ratio: 4 / 3; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
    }
  </style>
</head>
<body data-offer-page="${escapeHtml(input.pageSlug)}" data-page-type="${escapeHtml(pageType)}" data-brand-state="${escapeHtml(brand.identityState)}">
  ${badgeForBrand(brand.identityState, Boolean(input.published))}
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand-lockup" href="#offer-title" aria-label="${escapeHtml(companyName)}">
        ${logoUrl ? `<span class="logo-plate"${logoBackdrop ? ` style="background:${escapeHtml(logoBackdrop)};border-color:${escapeHtml(logoBackdrop)}"` : ""}><img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(companyName)}" onerror="this.parentElement.style.display='none'" /></span>` : ""}
        <span class="brand-name">${escapeHtml(companyName)}</span>
      </a>
      <nav class="header-nav" aria-label="Seções da oferta">
        <a href="#experiencia">A experiência</a>
        <a href="#inclusoes">Inclusões</a>
        <a href="#espaco">O espaço</a>
        <a href="#condicoes">Condições</a>
      </nav>
      ${cta.destination ? `<a class="header-cta" href="${escapeHtml(cta.destination)}" rel="noopener">${escapeHtml(cta.label)}</a>` : ""}
    </div>
  </header>
  <main>
    ${hero}
    <section class="section story" id="experiencia" aria-labelledby="story-title">
      <div class="wrap story-grid">
        <div class="story-copy">
          <p class="eyebrow">${sectionIndex("01", "A experiência")}</p>
          <h2 id="story-title">${escapeHtml(copy.subtitle ?? "Detalhes da oferta")}</h2>
          ${copy.description ? `<p class="lead">${escapeHtml(copy.description)}</p>` : ""}
          <p class="story-note">${brand.contact.whatsapp ? "Atendimento pelo WhatsApp oficial do hotel." : `Atendimento com ${escapeHtml(contactLabel)} pelo canal oficial.`}</p>
        </div>
        ${bookingCard}
      </div>
    </section>
    ${renderInclusions(offer)}
    ${renderDailyRates(offer)}
    ${renderGallery(commonMedia, roomMedia)}
    ${renderConditions(offer)}
    ${renderLocation(brand)}
    ${renderFaq(offer, brand, cta, pageType)}
    <section class="final" aria-labelledby="final-title">
      <div class="final-ghost" aria-hidden="true">${escapeHtml(monogram)}</div>
      <div class="wrap final-inner">
        <div>
          <p class="eyebrow" style="color:rgba(255,255,255,.72)">${isInterest ? "Consulte disponibilidade" : "Reserve pelo canal oficial"}</p>
          <h2 id="final-title">${isInterest ? "Consulte disponibilidade" : "Sua próxima pausa começa aqui."}</h2>
          <p>${isInterest
            ? `Fale com ${escapeHtml(contactLabel)} para consultar datas e condições desta oferta.`
            : `Fale com ${escapeHtml(contactLabel)} pelo canal oficial e informe a referência ${escapeHtml(reference)}.`}</p>
        </div>
        <div>
          ${finalCta}
          <p class="final-ref" style="margin-top:.8rem">Ref. ${escapeHtml(reference)}</p>
        </div>
      </div>
    </section>
  </main>
  <footer class="footer">
    <div class="wrap footer-inner">
      <span class="footer-brand">${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="" onerror="this.style.display='none'" />` : ""}${escapeHtml(companyName)}</span>
      <span class="footer-meta">
        ${brand.segment ? `<span>${escapeHtml(brand.segment)}</span>` : ""}
        ${brand.contact.whatsapp ? `<a href="${escapeHtml(buildWhatsAppLink(brand.contact.whatsapp, `Olá! Gostaria de falar sobre ${copy.title}.`) ?? "#")}" rel="noopener">WhatsApp</a>` : ""}
        ${brand.contact.email ? `<a href="mailto:${escapeHtml(brand.contact.email)}">${escapeHtml(brand.contact.email)}</a>` : ""}
        ${site ? `<a href="${escapeHtml(site)}" rel="noopener">${escapeHtml(site.replace(/^https?:\/\//, ""))}</a>` : `<span>Ref. ${escapeHtml(reference)}</span>`}
      </span>
    </div>
    <div class="wrap footer-wordmark" aria-hidden="true">${escapeHtml(companyName)}</div>
  </footer>
  <div class="mobile-cta" role="region" aria-label="Resumo e reserva">
    <div class="mobile-cta-copy">
      <p class="mobile-cta-label">${escapeHtml(priceLabel)}</p>
      <p class="mobile-cta-price">${escapeHtml(priceValue)}</p>
    </div>
    ${ctaButton}
  </div>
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
