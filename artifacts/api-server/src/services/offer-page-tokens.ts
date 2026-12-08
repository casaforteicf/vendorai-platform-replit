/**
 * Tokens visuais da página de oferta.
 *
 * Funções puras usadas tanto pelo gerador de HTML quanto pela validação de
 * contraste. Nada aqui consulta banco: o chamador entrega o perfil já
 * resolvido e autorizado do tenant.
 */

export const NEUTRAL_PALETTE = {
  primaryColor: "#1F2937",
  secondaryColor: "#374151",
  accentColor: "#0F766E",
  background: "#F8FAFC",
  surface: "#FFFFFF",
  text: "#111827",
  muted: "#4B5563",
} as const;

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeHex(value: unknown, fallback: string | null = null): string | null {
  if (typeof value !== "string") return fallback;
  const raw = value.trim();
  if (!HEX_RE.test(raw)) return fallback;
  if (raw.length === 4) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toUpperCase();
  }
  return raw.toUpperCase();
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const normalized = normalizeHex(hex) ?? NEUTRAL_PALETTE.primaryColor;
  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  return `#${[r, g, b].map((v) => clamp(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const channel = (value: number) => {
    const srgb = value / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

/** Texto legível (branco/preto) para um fundo arbitrário. */
export function readableTextColor(background: string): string {
  return contrastRatio("#FFFFFF", background) >= contrastRatio("#111827", background)
    ? "#FFFFFF"
    : "#111827";
}

/** Mistura duas cores (0 = a, 1 = b). */
export function mixHex(a: string, b: string, amount: number): string {
  const from = hexToRgb(a);
  const to = hexToRgb(b);
  const t = Math.max(0, Math.min(1, amount));
  return rgbToHex(
    from.r + (to.r - from.r) * t,
    from.g + (to.g - from.g) * t,
    from.b + (to.b - from.b) * t,
  );
}

/** Cor de apoio com contraste suficiente sobre o fundo claro do template. */
export function resolveAccentColor(primary: string, preferred?: string | null): string {
  const candidate = normalizeHex(preferred) ?? normalizeHex(primary) ?? NEUTRAL_PALETTE.accentColor;
  if (contrastRatio(candidate, NEUTRAL_PALETTE.surface) >= 3) return candidate;
  return mixHex(candidate, "#000000", 0.35);
}

export function resolvePalette(input: {
  primaryColor?: string | null;
  secondaryColor?: string | null;
  accentColor?: string | null;
}): {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  background: string;
  surface: string;
  text: string;
  muted: string;
} {
  const primary = normalizeHex(input.primaryColor) ?? NEUTRAL_PALETTE.primaryColor;
  const secondary = normalizeHex(input.secondaryColor) ?? mixHex(primary, "#FFFFFF", 0.55);
  const accent = resolveAccentColor(primary, input.accentColor);
  return {
    primaryColor: primary,
    secondaryColor: secondary,
    accentColor: accent,
    background: NEUTRAL_PALETTE.background,
    surface: NEUTRAL_PALETTE.surface,
    text: NEUTRAL_PALETTE.text,
    muted: NEUTRAL_PALETTE.muted,
  };
}

/** Fontes aprovadas -> stack segura, sem depender de rede para renderizar. */
export function fontStack(value: string | null | undefined, kind: "headline" | "body"): string {
  const raw = String(value ?? "").trim();
  const lower = raw.toLowerCase();
  const fallbackSerif = 'Georgia, "Times New Roman", serif';
  const fallbackSans = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
  if (!raw) return kind === "headline" ? "'Playfair Display', " + fallbackSerif : fallbackSans;
  const family = raw.split(",")[0]!.replace(/["']/g, "").trim().slice(0, 60);
  const knownGoogleSerif = /playfair|fraunces|bodoni|merriweather|lora|cormorant|libre baskerville|dm serif|instrument serif/i.test(lower);
  const knownGoogleSans = /inter|montserrat|poppins|raleway|source sans|nunito|manrope|roboto/i.test(lower);
  if (knownGoogleSerif) return `"${family}", ${fallbackSerif}`;
  if (knownGoogleSans) return `"${family}", ${fallbackSans}`;
  return kind === "headline" ? `"${family}", ${fallbackSerif}` : `"${family}", ${fallbackSans}`;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function slugify(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}

const GOOGLE_FONT_NAMES = new Set([
  "playfair display", "fraunces", "bodoni moda", "instrument serif", "inter", "merriweather", "lora", "cormorant garamond",
  "libre baskerville", "dm serif display", "montserrat", "poppins", "raleway",
  "source sans 3", "source sans pro", "nunito", "manrope", "roboto", "barlow",
  "barlow condensed", "space grotesk", "plus jakarta sans", "dm sans",
  "ibm plex sans", "open sans", "work sans", "figtree", "outfit", "sora",
]);

function firstFontFamily(value: string | null | undefined): string | null {
  const family = String(value ?? "").split(",")[0]?.replace(/["']/g, "").trim();
  return family && family.toLowerCase() !== "system-ui" ? family : null;
}

/** Link do Google Fonts apenas para famílias conhecidas; fallback local segue valendo. */
export function googleFontsHref(headline: string | null | undefined, body: string | null | undefined): string | null {
  const families = [firstFontFamily(headline), firstFontFamily(body)]
    .filter((family): family is string => Boolean(family))
    .filter((family, index, all) => all.indexOf(family) === index)
    .filter((family) => GOOGLE_FONT_NAMES.has(family.toLowerCase()));
  if (!families.length) return null;
  const query = families
    .map((family) => `family=${encodeURIComponent(family).replace(/%20/g, "+")}:wght@400;500;600;700`)
    .join("&");
  return `https://fonts.googleapis.com/css2?${query}&display=swap`;
}

/** Remove caracteres que poderiam fechar a declaração CSS. */
export function sanitizeCssValue(value: unknown): string {
  return String(value ?? "").replace(/[<>{};\\]/g, "").slice(0, 300);
}
