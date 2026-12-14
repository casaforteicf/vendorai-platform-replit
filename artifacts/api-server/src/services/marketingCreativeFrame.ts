import sharp from "sharp";

/**
 * Camada de design determinística para criativos do Marketing.
 *
 * A IA gera a FOTOGRAFIA. Texto, CTA, cor e logo entram por código — assim não
 * há texto torto/embutido pela IA e a peça fica sempre na identidade do tenant.
 * Puro de rede (o logo é passado como buffer); o chamador resolve storage.
 */

export type CreativeFormat = "feed" | "stories" | "carousel";

/** Preset de composição: muda hierarquia, não o conteúdo. */
export type CreativePreset = "oferta" | "institucional";

export interface MarketingFrameInput {
  source: Buffer;
  format: CreativeFormat;
  brandName?: string | null;
  headline: string;
  cta: string;
  brandColor?: string | null;
  logo?: Buffer | null;
  /** Linha curta acima da headline (ex.: "PACOTES 2027"). */
  kicker?: string | null;
  /** Oferta em destaque no topo direito (ex.: "A partir de R$ 1.290"). */
  offer?: string | null;
  preset?: CreativePreset | null;
}

const WIDTH = 1080;

function heightFor(format: CreativeFormat): number {
  if (format === "stories") return 1920;
  return 1080;
}

function normalizeHex(value: string | null | undefined): string {
  const clean = String(value ?? "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : "#A78BFA";
}

function luminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const words = String(text ?? "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    } else {
      current = next;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1]!;
    if (last.length > maxChars - 1) lines[maxLines - 1] = `${last.slice(0, maxChars - 1).trimEnd()}…`;
  }
  return lines.length > 0 ? lines : [""];
}

function pillWidth(text: string, fontSize: number, width: number): number {
  return Math.min(width - 160, Math.max(220, Math.round(text.length * fontSize * 0.58) + 72));
}

export interface MarketingOverlayInput {
  format: CreativeFormat;
  brandName?: string | null;
  headline: string;
  cta: string;
  brandColor?: string | null;
  logo?: Buffer | null;
  kicker?: string | null;
  offer?: string | null;
  preset?: CreativePreset;
}

/**
 * Composição v2 — mais "peça de agência" que "foto com texto":
 * selo de marca no topo, oferta em chip no canto, fio de acento + kicker acima
 * da headline, headline maior com entrelinha curta e CTA em pílula com seta.
 * Tudo determinístico (SVG), sem depender de fonte exótica.
 */
function overlaySvg(input: MarketingOverlayInput, height: number, hasLogo: boolean): Buffer {
  const width = WIDTH;
  const primary = normalizeHex(input.brandColor);
  const onPrimary = luminance(primary) > 150 ? "#111827" : "#FFFFFF";
  const brand = String(input.brandName ?? "").trim();
  const headline = String(input.headline ?? "").trim();
  const cta = String(input.cta ?? "").trim();
  const kicker = String(input.kicker ?? "").trim();
  const offer = String(input.offer ?? "").trim();
  const preset = resolvePreset(input);
  const margem = 72;

  const headlineSize = input.format === "stories" ? 80 : 70;
  const headlineLines = wrap(headline, input.format === "stories" ? 20 : 23, 3);
  const lineHeight = Math.round(headlineSize * 1.06);
  const blocoHeadline = headlineLines.length * lineHeight;

  const ctaHeight = 96;
  const ctaY = height - margem - ctaHeight;
  const kickerSize = 30;
  const kickerGap = kicker ? 52 : 0;
  const headlineBaseY = ctaY - 56 - (kicker ? kickerSize + 24 : 0) - blocoHeadline + Math.round(headlineSize * 0.78);
  const fioY = headlineBaseY - Math.round(headlineSize * 0.78) - (kicker ? kickerSize + 26 : 0);
  const kickerY = fioY - 22;

  const headlineSvg = headlineLines
    .map((line, index) => `<text x="${margem + 26}" y="${headlineBaseY + index * lineHeight}" fill="#FFFFFF" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="${headlineSize}" font-weight="800" letter-spacing="-1">${escapeXml(line)}</text>`)
    .join("");

  const kickerSvg = kicker
    ? `<text x="${margem + 26}" y="${kickerY}" fill="${primary}" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="${kickerSize}" font-weight="700" letter-spacing="4">${escapeXml(kicker.toUpperCase().slice(0, 34))}</text>`
    : "";

  const ctaTextSize = 38;
  const ctaTexto = cta.slice(0, 30);
  // largura = texto + respiro + espaço da seta; antes a seta caía em cima do texto
  const ctaLarguraTexto = Math.round(ctaTexto.length * ctaTextSize * 0.63);
  const ctaWidth = Math.min(width - margem * 2, Math.max(260, 46 + ctaLarguraTexto + 46));

  const seloMarca = brand
    ? `<rect x="${margem}" y="64" width="${Math.min(width - margem * 2, Math.round(brand.length * 20 + 76))}" height="52" rx="26" fill="#0B0B0B" fill-opacity="0.55" />
       <text x="${margem + 24}" y="99" fill="#FFFFFF" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="22" font-weight="700" letter-spacing="3">${escapeXml(brand.toUpperCase().slice(0, 30))}</text>`
    : "";

  const larguraOferta = Math.min(560, Math.max(240, Math.round(offer.length * 15 + 56)));
  // No institucional a oferta não vira chip: ela só aparece se existir e o
  // preset for de oferta — evita peça "promocional" quando a campanha é de marca.
  const seloOferta = offer && preset === "oferta"
    ? `<rect x="${width - margem - larguraOferta}" y="64" width="${larguraOferta}" height="52" rx="26" fill="${primary}" />
       <text x="${width - margem - larguraOferta / 2}" y="99" text-anchor="middle" fill="${onPrimary}" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="22" font-weight="700">${escapeXml(offer.slice(0, 40))}</text>`
    : "";

  return Buffer.from(`
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.42" stop-color="#000000" stop-opacity="0" />
          <stop offset="0.66" stop-color="#000000" stop-opacity="0.32" />
          <stop offset="0.86" stop-color="#000000" stop-opacity="0.74" />
          <stop offset="1" stop-color="#000000" stop-opacity="0.9" />
        </linearGradient>
        <radialGradient id="sombraTexto" cx="0.2" cy="0.86" r="0.9">
          <stop offset="0" stop-color="#000000" stop-opacity="0.35" />
          <stop offset="1" stop-color="#000000" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="top" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#000000" stop-opacity="0.45" />
          <stop offset="1" stop-color="#000000" stop-opacity="0" />
        </linearGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#fade)" />
      <rect width="100%" height="26%" fill="url(#top)" />
      <rect width="100%" height="100%" fill="url(#sombraTexto)" />
      ${hasLogo ? "" : seloMarca}
      ${seloOferta}
      <rect x="${margem}" y="${fioY}" width="86" height="8" rx="4" fill="${primary}" />
      ${kickerSvg}
      ${headlineSvg}
      <rect x="${margem}" y="${ctaY}" width="${ctaWidth}" height="${ctaHeight}" rx="${ctaHeight / 2}" fill="${preset === "oferta" ? primary : "none"}" stroke="${preset === "oferta" ? "none" : primary}" stroke-width="3" />
      <text x="${margem + 46}" y="${ctaY + 61}" fill="${preset === "oferta" ? onPrimary : primary}" font-family="DejaVu Sans, Liberation Sans, sans-serif" font-size="${ctaTextSize}" font-weight="700">${escapeXml(ctaTexto)}</text>
    </svg>
  `);
}

async function logoPng(logo?: Buffer | null): Promise<Buffer | null> {
  if (!logo) return null;
  try {
    return await sharp(logo).resize({ height: 96, fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    return null;
  }
}

/** Com oferta → preset de oferta; sem oferta → institucional (CTA discreto). */
function resolvePreset(input: MarketingOverlayInput): CreativePreset {
  if (input.preset === "oferta" || input.preset === "institucional") return input.preset;
  return String(input.offer ?? "").trim() ? "oferta" : "institucional";
}

/** Overlay transparente (PNG) com gradiente, marca, headline e CTA. */
export async function renderMarketingOverlay(input: MarketingOverlayInput): Promise<Buffer> {
  const height = heightFor(input.format);
  const logo = await logoPng(input.logo);
  const base = sharp(overlaySvg(input, height, Boolean(logo))).png();
  if (!logo) return base.toBuffer();
  return base
    .composite([{ input: logo, top: 48, left: 72 }])
    .png()
    .toBuffer();
}

/** Renderiza a peça final: foto + overlay de marca (PNG) + logo. */
export async function renderMarketingCreative(input: MarketingFrameInput): Promise<Buffer> {
  const height = heightFor(input.format);
  const overlay = await renderMarketingOverlay({
    format: input.format,
    brandName: input.brandName,
    headline: input.headline,
    cta: input.cta,
    brandColor: input.brandColor,
    logo: input.logo,
    kicker: input.kicker,
    offer: input.offer,
  });
  // Tratamento de foto: leve saturação/contraste + nitidez. Faz foto de celular
  // ou banco genérico ler como imagem editorial, sem alterar a cena.
  return sharp(input.source)
    .resize(WIDTH, height, { fit: "cover", position: "attention" })
    .modulate({ saturation: 1.06, brightness: 1.02 })
    .sharpen({ sigma: 1.1 })
    .composite([{ input: overlay, top: 0, left: 0 }])
    .jpeg({ quality: 92 })
    .toBuffer();
}
