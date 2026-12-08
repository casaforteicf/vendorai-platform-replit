import sharp from "sharp";
import type {
  OfferContact,
  OfferPageBrandSnapshot,
} from "@workspace/db";
import {
  NEUTRAL_PALETTE,
  fontStack,
  normalizeHex,
  resolvePalette,
  rgbToHex,
} from "./offer-page-tokens.js";
import { scopedQuery } from "../lib/tenant-context.js";

/**
 * Perfil de marca da página de oferta.
 *
 * Fonte de verdade: `media_brand_video_kits` do próprio tenant (mesmo kit já
 * usado pelo Brand Studio), complementado por `business_profiles` (tom de
 * voz) e `media_assets` (logo/fotos aprovadas). Nada é lido de outro tenant.
 */

export interface BrandProfileSource {
  tenant: {
    id: string;
    name: string;
    nomeEmpresa: string | null;
    logoUrl: string | null;
    corPrimaria: string | null;
    segmento: string | null;
    site: string | null;
    descricao: string | null;
    cidade: string | null;
    estado: string | null;
  };
  businessProfile: {
    nomeFantasia: string | null;
    telefone: string | null;
    email: string | null;
    endereco: string | null;
    discoveryData: Record<string, unknown> | null;
  } | null;
  brandKit: {
    id: string;
    updatedAt: string | null;
    logoAssetId: string | null;
    visualConfig: Record<string, unknown>;
    metadata: Record<string, unknown>;
  } | null;
  whatsapp: {
    displayPhoneNumber: string | null;
    businessName: string | null;
    isDefault: boolean | null;
  } | null;
  mediaAssets: Array<{
    id: string;
    type: string;
    role: string;
    storageUrl: string;
    originalFilename: string | null;
    metadata: Record<string, unknown>;
  }>;
}

export interface BrandSuggestion {
  palette: string[];
  createdAt: string | null;
  state: "suggested" | "approved";
}

export interface ResolvedBrandProfile extends OfferPageBrandSnapshot {
  companyName: string;
  segment: string | null;
  site: string | null;
  description: string | null;
  suggestions: BrandSuggestion;
  approvedMedia: Array<{ id: string; url: string; title: string }>;
  availableMedia: Array<{ id: string; url: string; title: string; approved: boolean }>;
  pending: Array<{ field: string; label: string; severity: "blocker" | "warning" }>;
}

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

function stringList(value: unknown, max = 12): string[] {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, max)
    : [];
}

function validPalette(value: unknown): string[] {
  return (Array.isArray(value) ? value : [])
    .map((item) => {
      if (typeof item === "string") return normalizeHex(item);
      const row = record(item);
      return normalizeHex(row["hex"]);
    })
    .filter((item): item is string => Boolean(item))
    .slice(0, 6);
}

export function onlyDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

export function normalizeWhatsApp(value: unknown): string | null {
  const digits = onlyDigits(value);
  if (digits.length < 10 || digits.length > 15) return null;
  if (digits.startsWith("55") && digits.length >= 12) return digits;
  return `55${digits}`.slice(0, 13);
}

export function buildWhatsAppLink(rawNumber: unknown, message: string): string | null {
  const number = normalizeWhatsApp(rawNumber);
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

function absoluteMediaUrl(storageUrl: string, baseOrigin?: string): string {
  const raw = String(storageUrl ?? "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^data:image\//i.test(raw)) return raw;
  if (raw.startsWith("/objects/")) {
    return `${baseOrigin ?? ""}/api/storage${raw}`;
  }
  if (raw.startsWith("/")) return `${baseOrigin ?? ""}${raw}`;
  // Qualquer outro esquema (javascript:, file: etc.) é descartado.
  return "";
}

function isApprovedAsset(asset: BrandProfileSource["mediaAssets"][number]): boolean {
  const metadata = record(asset.metadata);
  if (metadata["approved"] === true) return true;
  const rights = record(metadata["rights"]);
  if (rights["status"] === "approved") return true;
  return asset.role === "approved" || asset.role === "offer_page";
}

function assetTitle(asset: BrandProfileSource["mediaAssets"][number]): string {
  const meta = record(asset.metadata);
  return text(meta["title"]) ?? text(asset.originalFilename) ?? "Foto do tenant";
}

function selectedMediaIds(identity: Record<string, unknown>): string[] {
  return stringList(identity["approvedMediaAssetIds"], 20);
}

function discoveryText(profile: BrandProfileSource["businessProfile"], key: string): string[] {
  const discovery = record(profile?.discoveryData);
  const raw = discovery[key];
  if (Array.isArray(raw)) return stringList(raw, 20);
  const single = text(raw);
  return single ? single.split(/[;\n•]+/).map((item) => item.trim()).filter(Boolean).slice(0, 20) : [];
}

function officialContact(source: BrandProfileSource): { contact: OfferContact; source: string | null } {
  const whatsapp = normalizeWhatsApp(source.whatsapp?.displayPhoneNumber);
  if (whatsapp) {
    return {
      contact: {
        whatsapp,
        phone: whatsapp,
        email: source.businessProfile?.email ?? null,
        label: source.whatsapp?.businessName ?? source.tenant.nomeEmpresa ?? source.tenant.name,
      },
      source: "whatsapp_connection",
    };
  }
  const phone = text(source.businessProfile?.telefone);
  if (phone) {
    return {
      contact: {
        whatsapp: normalizeWhatsApp(phone),
        phone,
        email: source.businessProfile?.email ?? null,
        label: source.businessProfile?.nomeFantasia ?? source.tenant.nomeEmpresa ?? source.tenant.name,
      },
      source: "business_profile",
    };
  }
  const email = text(source.businessProfile?.email);
  return {
    contact: {
      whatsapp: null,
      phone: null,
      email,
      label: source.businessProfile?.nomeFantasia ?? source.tenant.nomeEmpresa ?? source.tenant.name,
    },
    source: email ? "business_profile" : null,
  };
}

/**
 * Resolve o snapshot de marca sem tocar no banco. Determinístico e testável.
 */
export function resolveBrandProfile(
  source: BrandProfileSource,
  options: { baseOrigin?: string } = {},
): ResolvedBrandProfile {
  const baseOrigin = options.baseOrigin;
  const metadata = record(source.brandKit?.metadata);
  const identity = record(metadata["brandIdentity"]);
  const visual = record(source.brandKit?.visualConfig);
  const studio = record(visual["brandStudio"]);
  const identityState = text(identity["state"]);
  const approved = identityState === "approved";
  const identityPalette = validPalette(identity["palette"]);
  const studioPalette = validPalette(studio["palette"]);
  const suggestionsPalette = validPalette(metadata["logoColorSuggestions"]);
  const hasSuggestion = suggestionsPalette.length > 0;

  // Cor extraída do logo NUNCA entra na prévia antes da aprovação.
  const activePalette = approved
    ? identityPalette.length
      ? identityPalette
      : studioPalette
    : [];

  const tenantPrimary = normalizeHex(source.tenant.corPrimaria);
  const palette = resolvePalette({
    primaryColor: activePalette[0] ?? (approved ? tenantPrimary : NEUTRAL_PALETTE.primaryColor),
    secondaryColor: activePalette[1] ?? null,
    accentColor: activePalette[2] ?? null,
  });

  const logoAsset = source.mediaAssets.find((asset) => asset.id === source.brandKit?.logoAssetId);
  const rawLogoUrl = logoAsset?.storageUrl ?? source.tenant.logoUrl ?? null;
  const logoUrl = approved && rawLogoUrl ? absoluteMediaUrl(rawLogoUrl, baseOrigin) : null;

  const typography = record(identity["typography"]);
  const studioTypography = record(studio["typography"]);
  const headline = text(typography["headline"]) ?? text(studioTypography["headline"]);
  const body = text(typography["body"]) ?? text(studioTypography["body"]);

  const toneOfVoice = [
    ...stringList(identity["toneOfVoice"], 12),
    ...discoveryText(source.businessProfile, "tomVoz"),
  ].filter((value, index, all) => all.indexOf(value) === index).slice(0, 12);

  const approvedIds = approved ? selectedMediaIds(identity) : [];
  const approvedFallback = approved
    ? source.mediaAssets.filter((asset) => asset.type === "image" && isApprovedAsset(asset)).map((asset) => asset.id)
    : [];
  const mediaIds = approvedIds.length ? approvedIds : approvedFallback;
  const mediaById = new Map(source.mediaAssets.map((asset) => [asset.id, asset]));

  const approvedMedia = mediaIds
    .map((id) => mediaById.get(id))
    .filter((asset): asset is BrandProfileSource["mediaAssets"][number] => Boolean(asset))
    .map((asset) => ({ id: asset.id, url: absoluteMediaUrl(asset.storageUrl, baseOrigin), title: assetTitle(asset) }))
    .slice(0, 8);

  const availableMedia = source.mediaAssets
    .filter((asset) => asset.type === "image")
    .slice(0, 60)
    .map((asset) => ({
      id: asset.id,
      url: absoluteMediaUrl(asset.storageUrl, baseOrigin),
      title: assetTitle(asset),
      approved: isApprovedAsset(asset),
    }));

  const { contact, source: contactSource } = officialContact(source);

  const state: OfferPageBrandSnapshot["identityState"] = approved
    ? "approved"
    : hasSuggestion
      ? "suggested"
      : rawLogoUrl || tenantPrimary
        ? "neutral"
        : "missing";

  const pending: ResolvedBrandProfile["pending"] = [];
  if (!approved) {
    pending.push({
      field: "brandIdentity",
      label: "Perfil de marca aprovado (logo, paleta, tipografia e tom de voz)",
      severity: "blocker",
    });
  }
  if (!approved && hasSuggestion) {
    pending.push({
      field: "brandPaletteSuggestion",
      label: "Cores extraídas do logo aguardando aprovação",
      severity: "warning",
    });
  }
  if (approved && !logoUrl) {
    pending.push({ field: "brandLogo", label: "Logo da marca aprovada", severity: "warning" });
  }
  if (approved && !toneOfVoice.length) {
    pending.push({ field: "brandTone", label: "Tom de voz aprovado", severity: "warning" });
  }
  if (approved && !approvedMedia.length) {
    pending.push({ field: "brandMedia", label: "Fotos aprovadas do tenant", severity: "warning" });
  }
  if (!contact.whatsapp && !contact.phone) {
    pending.push({ field: "brandContact", label: "Canal oficial de atendimento", severity: "blocker" });
  }

  return {
    brandKitId: source.brandKit?.id ?? null,
    brandKitUpdatedAt: source.brandKit?.updatedAt ?? null,
    identityState: state,
    logoAssetId: source.brandKit?.logoAssetId ?? null,
    logoUrl,
    logoBackdrop: normalizeHex(identity["logoBackdrop"])
      ?? normalizeHex(metadata["logoBackdrop"])
      ?? normalizeHex(studio["logoBackdrop"]),
    palette: activePalette.length ? activePalette : [palette.primaryColor, palette.secondaryColor, palette.accentColor],
    primaryColor: palette.primaryColor,
    secondaryColor: palette.secondaryColor,
    accentColor: palette.accentColor,
    typography: {
      headline: fontStack(headline, "headline"),
      body: fontStack(body, "body"),
      notes: text(typography["notes"]) ?? text(studioTypography["notes"]) ?? undefined,
    },
    toneOfVoice,
    approvedAt: approved ? text(identity["approvedAt"]) : null,
    mediaAssetIds: approvedMedia.map((asset) => asset.id),
    contact,
    location: {
      city: source.tenant.cidade,
      state: source.tenant.estado,
      address: source.businessProfile?.endereco ?? null,
    },
    officialContactSource: contactSource,
    companyName: source.businessProfile?.nomeFantasia ?? source.tenant.nomeEmpresa ?? source.tenant.name,
    segment: source.tenant.segmento,
    site: source.tenant.site,
    description: source.tenant.descricao,
    suggestions: {
      palette: suggestionsPalette,
      createdAt: text(metadata["logoColorSuggestionsAt"]),
      state: approved ? "approved" : "suggested",
    },
    approvedMedia,
    availableMedia,
    pending,
  };
}

function rowRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      return record(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return record(value);
}

/**
 * Carrega o contexto de marca SEMPRE filtrando por tenant. As consultas são
 * independentes; uma falha em uma fonte secundária não derruba a prévia.
 */
export async function loadBrandProfileSource(tenantId: string): Promise<BrandProfileSource> {
  const [tenantResult, profileResult, kitResult, whatsappResult, assetsResult] = await Promise.all([
    scopedQuery(
      `SELECT id, name, nome_empresa, logo_url, cor_primaria, segmento, site, descricao, cidade, estado
         FROM tenants WHERE id = $1 LIMIT 1`,
      [tenantId],
    ),
    scopedQuery(
      `SELECT nome_fantasia, telefone, email, endereco, discovery_data
         FROM business_profiles WHERE tenant_id = $1 LIMIT 1`,
      [tenantId],
    ),
    scopedQuery(
      `SELECT id, updated_at, logo_asset_id, visual_config, metadata
         FROM media_brand_video_kits
        WHERE tenant_id = $1 AND status = 'active'
        LIMIT 1`,
      [tenantId],
    ),
    scopedQuery(
      `SELECT display_phone_number, business_name, is_default
         FROM whatsapp_connections
        WHERE tenant_id = $1 AND status = 'active'
        ORDER BY is_default DESC, updated_at DESC
        LIMIT 1`,
      [tenantId],
    ),
    scopedQuery(
      `SELECT id, type, role, storage_url, original_filename, metadata
         FROM media_assets
        WHERE tenant_id = $1 AND type IN ('image')
        ORDER BY created_at DESC
        LIMIT 80`,
      [tenantId],
    ),
  ]);

  const tenant = tenantResult.rows[0];
  if (!tenant) throw new Error("Tenant não encontrado");

  const profile = profileResult.rows[0] ?? null;
  const kit = kitResult.rows[0] ?? null;
  const whatsapp = whatsappResult.rows[0] ?? null;

  return {
    tenant: {
      id: String(tenant.id),
      name: String(tenant.name ?? ""),
      nomeEmpresa: text(tenant.nome_empresa),
      logoUrl: text(tenant.logo_url),
      corPrimaria: text(tenant.cor_primaria),
      segmento: text(tenant.segmento),
      site: text(tenant.site),
      descricao: text(tenant.descricao),
      cidade: text(tenant.cidade),
      estado: text(tenant.estado),
    },
    businessProfile: profile
      ? {
          nomeFantasia: text(profile.nome_fantasia),
          telefone: text(profile.telefone),
          email: text(profile.email),
          endereco: text(profile.endereco),
          discoveryData: rowRecord(profile.discovery_data),
        }
      : null,
    brandKit: kit
      ? {
          id: String(kit.id),
          updatedAt: kit.updated_at ? new Date(kit.updated_at).toISOString() : null,
          logoAssetId: text(kit.logo_asset_id),
          visualConfig: rowRecord(kit.visual_config),
          metadata: rowRecord(kit.metadata),
        }
      : null,
    whatsapp: whatsapp
      ? {
          displayPhoneNumber: text(whatsapp.display_phone_number),
          businessName: text(whatsapp.business_name),
          isDefault: typeof whatsapp.is_default === "boolean" ? whatsapp.is_default : null,
        }
      : null,
    mediaAssets: assetsResult.rows.map((asset) => ({
      id: String(asset.id),
      type: String(asset.type ?? "image"),
      role: String(asset.role ?? "source"),
      storageUrl: String(asset.storage_url ?? ""),
      originalFilename: text(asset.original_filename),
      metadata: rowRecord(asset.metadata),
    })),
  };
}

/**
 * Extrai as cores dominantes do logo. A extração é uma SUGESTÃO: quem chama
 * grava em metadata.logoColorSuggestions e só a aprovação do administrador
 * transforma a paleta em identidade oficial.
 */
export async function extractPaletteFromImage(buffer: Buffer): Promise<string[]> {
  try {
    const { data, info } = await sharp(buffer)
      .resize(72, 72, { fit: "inside", withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    if (!info.width || !info.height) return [];
    const counts = new Map<string, { count: number; r: number; g: number; b: number }>();
    for (let index = 0; index < data.length; index += info.channels) {
      const r = data[index] ?? 0;
      const g = data[index + 1] ?? 0;
      const b = data[index + 2] ?? 0;
      const alpha = info.channels >= 4 ? data[index + 3] ?? 255 : 255;
      if (alpha < 32) continue;
      // Ignora quase-branco e quase-preto: são fundo/contorno, não identidade.
      if (r > 245 && g > 245 && b > 245) continue;
      if (r < 12 && g < 12 && b < 12) continue;
      const key = `${Math.round(r / 24)}-${Math.round(g / 24)}-${Math.round(b / 24)}`;
      const current = counts.get(key);
      if (current) {
        current.count += 1;
        current.r += r;
        current.g += g;
        current.b += b;
      } else {
        counts.set(key, { count: 1, r, g, b });
      }
    }

    return [...counts.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
      .map((bucket) => rgbToHex(bucket.r / bucket.count, bucket.g / bucket.count, bucket.b / bucket.count))
      .filter((hex, index, all) => all.indexOf(hex) === index)
      .slice(0, 5);
  } catch {
    return [];
  }
}

async function validateTenantAsset(tenantId: string, assetId: string, type: "image"): Promise<boolean> {
  const result = await scopedQuery(
    `SELECT 1 FROM media_assets WHERE tenant_id = $1 AND id = $2 AND type = $3 LIMIT 1`,
    [tenantId, assetId, type],
  );
  return result.rowCount === 1;
}

export async function suggestBrandPaletteFromLogo(input: {
  tenantId: string;
  logoAssetId: string;
  userId?: string | null;
}): Promise<{ palette: string[]; brandKitId: string | null }> {
  const asset = await scopedQuery(
    `SELECT storage_url FROM media_assets
      WHERE tenant_id = $1 AND id = $2 AND type = 'image'
      LIMIT 1`,
    [input.tenantId, input.logoAssetId],
  );
  if (!asset.rowCount) throw new Error("Logo inválido para este tenant");
  const storageUrl = String(asset.rows[0]?.storage_url ?? "");

  let palette: string[] = [];
  try {
    let buffer: Buffer | null = null;
    if (storageUrl.startsWith("data:")) {
      const comma = storageUrl.indexOf(",");
      const meta = storageUrl.slice(0, comma);
      const payload = storageUrl.slice(comma + 1);
      buffer = meta.includes(";base64")
        ? Buffer.from(payload, "base64")
        : Buffer.from(decodeURIComponent(payload), "utf8");
    } else {
      const { ObjectStorageService } = await import("../lib/objectStorage.js");
      const storage = new ObjectStorageService();
      const file = await storage.getObjectEntityFile(storageUrl);
      const response = await storage.downloadObject(file, 120);
      buffer = Buffer.from(await response.arrayBuffer());
    }
    if (buffer) palette = await extractPaletteFromImage(buffer);
  } catch {
    palette = [];
  }

  if (!palette.length) throw new Error("Não foi possível extrair cores do logo. Escolha as cores manualmente.");

  const current = await scopedQuery(
    `SELECT id, metadata FROM media_brand_video_kits
      WHERE tenant_id = $1 AND status = 'active' LIMIT 1`,
    [input.tenantId],
  );

  let brandKitId: string | null = null;
  if (current.rowCount) {
    const row = current.rows[0];
    brandKitId = String(row.id);
    const metadata = { ...rowRecord(row.metadata), logoColorSuggestions: palette, logoColorSuggestionsAt: new Date().toISOString() };
    await scopedQuery(
      `UPDATE media_brand_video_kits SET metadata = $3::jsonb, updated_at = NOW()
        WHERE tenant_id = $1 AND id = $2`,
      [input.tenantId, brandKitId, JSON.stringify(metadata)],
    );
  } else {
    const inserted = await scopedQuery(
      `INSERT INTO media_brand_video_kits
        (id, tenant_id, created_by_user_id, name, status, logo_asset_id, caption_preset, visual_config, metadata, created_at, updated_at)
       VALUES (gen_random_uuid()::text, $1, $2, 'Kit principal', 'active', $3, 'reels_bold', '{}'::jsonb, $4::jsonb, NOW(), NOW())
       RETURNING id`,
      [
        input.tenantId,
        input.userId ?? null,
        input.logoAssetId,
        JSON.stringify({ logoColorSuggestions: palette, logoColorSuggestionsAt: new Date().toISOString() }),
      ],
    );
    brandKitId = String(inserted.rows[0]?.id ?? "");
  }

  return { palette, brandKitId };
}

export interface ApproveBrandInput {
  logoAssetId?: string | null;
  logoBackdrop?: string | null;
  palette: string[];
  secondaryColor?: string | null;
  accentColor?: string | null;
  typography?: { headline?: string; body?: string; notes?: string } | null;
  toneOfVoice?: string[];
  mediaAssetIds?: string[];
  applyToTenant?: boolean;
}

/**
 * Aprovação única do administrador do tenant. A partir daqui a paleta deixa
 * de ser sugestão e passa a ser aplicada nas páginas.
 */
export async function approveBrandProfile(input: {
  tenantId: string;
  userId?: string | null;
  data: ApproveBrandInput;
  baseOrigin?: string;
}): Promise<ResolvedBrandProfile> {
  const palette = input.data.palette.map((hex) => normalizeHex(hex)).filter((hex): hex is string => Boolean(hex)).slice(0, 6);
  if (!palette.length) throw new Error("Informe ao menos uma cor aprovada");

  const logoAssetId = input.data.logoAssetId ?? null;
  if (logoAssetId && !(await validateTenantAsset(input.tenantId, logoAssetId, "image"))) {
    throw new Error("O logo precisa ser uma imagem da biblioteca deste tenant");
  }
  const mediaIds = (input.data.mediaAssetIds ?? []).slice(0, 20);
  for (const assetId of mediaIds) {
    if (!(await validateTenantAsset(input.tenantId, assetId, "image"))) {
      throw new Error("Uma das fotos selecionadas não pertence a este tenant");
    }
  }

  const current = await scopedQuery(
    `SELECT id, visual_config, metadata FROM media_brand_video_kits
      WHERE tenant_id = $1 AND status = 'active' LIMIT 1`,
    [input.tenantId],
  );

  const existingMetadata = current.rowCount ? rowRecord(current.rows[0]?.metadata) : {};
  const existingVisual = current.rowCount ? rowRecord(current.rows[0]?.visual_config) : {};
  const existingIdentity = rowRecord(existingMetadata["brandIdentity"]);
  const identity = {
    ...existingIdentity,
    state: "approved",
    source: "offer_page_editor",
    approvedAt: new Date().toISOString(),
    approvedByUserId: input.userId ?? null,
    palette: palette.map((hex, index) => ({
      name: index === 0 ? "Principal" : index === 1 ? "Secundária" : `Apoio ${index - 1}`,
      hex,
      use: index === 0 ? "Cabeçalho, botões e destaques" : index === 1 ? "Fundos e superfícies" : "Detalhes gráficos",
    })),
    logoBackdrop: normalizeHex(input.data.logoBackdrop) ?? normalizeHex(existingIdentity["logoBackdrop"]),
    typography: {
      headline: input.data.typography?.headline?.trim() || String(rowRecord(existingIdentity["typography"])["headline"] ?? ""),
      body: input.data.typography?.body?.trim() || String(rowRecord(existingIdentity["typography"])["body"] ?? ""),
      notes: input.data.typography?.notes?.trim() || String(rowRecord(existingIdentity["typography"])["notes"] ?? ""),
    },
    toneOfVoice: (input.data.toneOfVoice ?? []).map((item) => item.trim()).filter(Boolean).slice(0, 12),
    approvedMediaAssetIds: mediaIds,
  };
  const visualConfig = {
    ...existingVisual,
    brandStudio: {
      ...rowRecord(existingVisual["brandStudio"]),
      palette: identity.palette,
      typography: identity.typography,
    },
  };
  const metadata = { ...existingMetadata, brandIdentity: identity };

  let brandKitId = "";
  if (current.rowCount) {
    brandKitId = String(current.rows[0]?.id ?? "");
    await scopedQuery(
      `UPDATE media_brand_video_kits
          SET logo_asset_id = COALESCE($3, logo_asset_id),
              visual_config = $4::jsonb,
              metadata = $5::jsonb,
              updated_at = NOW()
        WHERE tenant_id = $1 AND id = $2`,
      [input.tenantId, brandKitId, logoAssetId, JSON.stringify(visualConfig), JSON.stringify(metadata)],
    );
  } else {
    const inserted = await scopedQuery(
      `INSERT INTO media_brand_video_kits
        (id, tenant_id, created_by_user_id, name, status, logo_asset_id, caption_preset, visual_config, metadata, created_at, updated_at)
       VALUES (gen_random_uuid()::text, $1, $2, 'Kit principal', 'active', $3, 'reels_bold', $4::jsonb, $5::jsonb, NOW(), NOW())
       RETURNING id`,
      [
        input.tenantId,
        input.userId ?? null,
        logoAssetId,
        JSON.stringify(visualConfig),
        JSON.stringify(metadata),
      ],
    );
    brandKitId = String(inserted.rows[0]?.id ?? "");
  }

  if (input.data.applyToTenant !== false) {
    const asset = logoAssetId
      ? await scopedQuery(
          `SELECT storage_url FROM media_assets WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
          [input.tenantId, logoAssetId],
        )
      : null;
    const logoUrl = text(asset?.rows[0]?.storage_url);
    await scopedQuery(
      `UPDATE tenants
          SET cor_primaria = $2,
              logo_url = COALESCE($3, logo_url),
              updated_at = NOW()
        WHERE id = $1`,
      [input.tenantId, palette[0], logoUrl],
    );
  }

  const source = await loadBrandProfileSource(input.tenantId);
  return resolveBrandProfile(source, { baseOrigin: input.baseOrigin });
}
