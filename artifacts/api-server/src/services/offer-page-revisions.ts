import type {
  OfferPageBrandSnapshot,
  OfferPageData,
  OfferPageFieldSource,
  OfferPageRevisionConfig,
  OfferPageRevisionDiff,
} from "@workspace/db";
import { formatCurrencyBRL, formatPeriod } from "./offer-page-offer.js";

/**
 * Comparação e reaplicação entre revisões.
 *
 * Regra central: reaplicar marca + dados cria uma NOVA prévia. Ajustes
 * manuais do usuário são preservados e listados explicitamente; a versão
 * publicada só muda depois de uma nova aprovação.
 */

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

function dailyRatesLabel(config: OfferPageRevisionConfig): string | null {
  const rates = config.offer.dailyRates ?? [];
  if (!rates.length) return null;
  return rates.map((rate) => `${rate.label}: ${formatCurrencyBRL(rate.price) ?? rate.price}`).join(" · ");
}

function diffRow(
  field: string,
  label: string,
  before: string | null,
  after: string | null,
  kind: OfferPageRevisionDiff["kind"],
  preservedManual = false,
): OfferPageRevisionDiff | null {
  if ((before ?? "") === (after ?? "")) return null;
  return { field, label, before, after, kind, preservedManual };
}

export function compareRevisionConfigs(
  before: OfferPageRevisionConfig,
  after: OfferPageRevisionConfig,
): OfferPageRevisionDiff[] {
  const rows: Array<OfferPageRevisionDiff | null> = [
    diffRow("offer.title", "Título", before.offer.title, after.offer.title, "offer"),
    diffRow("offer.subtitle", "Subtítulo", text(before.offer.subtitle), text(after.offer.subtitle), "offer"),
    diffRow("offer.description", "Descrição", text(before.offer.description), text(after.offer.description), "offer"),
    diffRow("offer.price", "Valor", text(before.offer.price), text(after.offer.price), "offer"),
    diffRow(
      "offer.period",
      "Período",
      formatPeriod(before.offer.startDate, before.offer.endDate),
      formatPeriod(after.offer.startDate, after.offer.endDate),
      "offer",
    ),
    diffRow("offer.inclusions", "Inclusões", list(before.offer.inclusions).join(" · ") || null, list(after.offer.inclusions).join(" · ") || null, "offer"),
    diffRow("offer.conditions", "Condições", list(before.offer.conditions).join(" · ") || null, list(after.offer.conditions).join(" · ") || null, "offer"),
    diffRow("offer.dailyRates", "Diárias", dailyRatesLabel(before), dailyRatesLabel(after), "offer"),
    diffRow("brand.logo", "Logo", before.brand.logoUrl, after.brand.logoUrl, "brand"),
    diffRow("brand.primaryColor", "Cor principal", before.brand.primaryColor, after.brand.primaryColor, "brand"),
    diffRow("brand.secondaryColor", "Cor secundária", before.brand.secondaryColor, after.brand.secondaryColor, "brand"),
    diffRow("brand.typography", "Tipografia", before.brand.typography.headline, after.brand.typography.headline, "brand"),
    diffRow("brand.media", "Fotos", before.brand.mediaAssetIds.join(", ") || null, after.brand.mediaAssetIds.join(", ") || null, "brand"),
    diffRow("brand.identityState", "Estado da marca", before.brand.identityState, after.brand.identityState, "brand"),
    diffRow("cta.label", "Texto do CTA", before.cta.label, after.cta.label, "cta"),
    diffRow("cta.destination", "Destino do CTA", before.cta.destination, after.cta.destination, "cta"),
  ];
  return rows.filter((row): row is OfferPageRevisionDiff => Boolean(row));
}

/**
 * Mescla um novo perfil de marca/oferta preservando campos manuais do usuário.
 * Retorna também a lista do que será alterado e do que foi preservado.
 */
export function reapplyOfferPage(input: {
  previous: OfferPageRevisionConfig;
  brand: OfferPageBrandSnapshot;
  offer: OfferPageData;
  fieldSources?: Record<string, OfferPageFieldSource>;
  cta: OfferPageRevisionConfig["cta"];
}): {
  config: OfferPageRevisionConfig;
  changes: OfferPageRevisionDiff[];
  preserved: OfferPageRevisionDiff[];
  manualFields: string[];
} {
  const manualFromSources = Object.entries(input.previous.fieldSources ?? {})
    .filter(([, source]) => source === "manual")
    .map(([field]) => field);
  const manualFields = [...new Set([...(input.previous.manualFields ?? []), ...manualFromSources])].filter(Boolean);
  const nextOffer: OfferPageData = { ...input.offer };
  const preserved: OfferPageRevisionDiff[] = [];

  for (const field of manualFields) {
    const key = field as keyof OfferPageData;
    const previousValue = input.previous.offer[key];
    if (previousValue === undefined) continue;
    const nextValue = (input.offer as unknown as Record<string, unknown>)[field];
    if (JSON.stringify(previousValue) === JSON.stringify(nextValue)) continue;
    (nextOffer as unknown as Record<string, unknown>)[field] = previousValue;
    const label = fieldLabel(field);
    preserved.push({
      field,
      label,
      before: stringifyValue(nextValue),
      after: stringifyValue(previousValue),
      kind: "manual",
      preservedManual: true,
    });
  }

  const fieldSources: Record<string, OfferPageFieldSource> = { ...(input.previous.fieldSources ?? {}) };
  for (const [field, source] of Object.entries(input.fieldSources ?? {})) {
    if (manualFields.includes(field)) continue;
    fieldSources[field] = source;
  }

  const config: OfferPageRevisionConfig = {
    ...input.previous,
    brand: input.brand,
    offer: nextOffer,
    fieldSources,
    manualFields,
    cta: input.cta,
  };
  const changes = compareRevisionConfigs(input.previous, config).filter(
    (change) => !preserved.some((item) => item.field === change.field),
  );
  return { config, changes, preserved, manualFields };
}

export function fieldLabel(field: string): string {
  const labels: Record<string, string> = {
    title: "Título",
    subtitle: "Subtítulo",
    description: "Descrição",
    startDate: "Data de início",
    endDate: "Data de fim",
    price: "Valor",
    dailyRates: "Diárias",
    inclusions: "Inclusões",
    conditions: "Condições",
    contact: "Contato",
    mediaAssetIds: "Fotos",
    ctaLabel: "Texto do CTA",
    ctaDestination: "Destino do CTA",
    notes: "Observações",
  };
  return labels[field] ?? field;
}

function stringifyValue(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "object" ? JSON.stringify(item) : String(item)))
      .join(" · ")
      .slice(0, 600) || null;
  }
  return String(value).slice(0, 600);
}

/** Versão "resumo" usada na comparação com a publicação. */
export function summarizeRevisionDiff(diffs: OfferPageRevisionDiff[]): {
  changed: number;
  brand: number;
  offer: number;
  manual: number;
  cta: number;
} {
  return {
    changed: diffs.length,
    brand: diffs.filter((diff) => diff.kind === "brand").length,
    offer: diffs.filter((diff) => diff.kind === "offer").length,
    manual: diffs.filter((diff) => diff.preservedManual || diff.kind === "manual").length,
    cta: diffs.filter((diff) => diff.kind === "cta").length,
  };
}
