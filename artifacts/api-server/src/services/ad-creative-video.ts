import { and, desc, eq, inArray } from "drizzle-orm";
import { db, mediaAssetsTable, pool, type AdCampaign, type AdCreative } from "@workspace/db";
import { sanitizeCampaignText } from "../lib/text-sanity.js";
import { createVendorAiMediaGenerationJob } from "./vendorai-media-engine.js";
import { mediaProviderAvailable } from "./media-provider-router.js";

/**
 * Vídeo do anúncio.
 *
 * O criativo tinha só texto e imagem. Aqui o vídeo é gerado pelo Media Engine
 * (com provedor de IA quando existe; sem provedor ele monta o vídeo com as
 * fotos reais do criativo/Biblioteca, sem custo de IA) e fica salvo no próprio
 * criativo, podendo ser trocado ou removido depois.
 */

export const AD_VIDEO_SECONDS = 15;

/**
 * Sem provedor de vídeo de IA o Media Engine monta o vídeo com as fotos — e
 * nesse modo a trilha escolhida NÃO é aplicada. A tela precisa saber disso
 * antes de prometer música.
 */
export function adVideoProviderReady(): boolean {
  return mediaProviderAvailable("google-vertex", "video_standard")
    || mediaProviderAvailable("replicate", "video_standard");
}


export interface AdVideoMusicChoice {
  /** auto = trilha padrão do Brand Video Kit ou a mais recente da Biblioteca. */
  mode?: "auto" | "none" | "asset";
  assetId?: string | null;
}

/** Insere as imagens do criativo e, quando houver, a trilha (role music). */
export function buildAdVideoMediaInputs(input: {
  imageAssetIds: string[];
  musicAssetId?: string | null;
}): Array<{ assetId: string; type: "image" | "audio"; role: string }> {
  return [
    ...input.imageAssetIds.slice(0, 6).map((assetId) => ({ assetId, type: "image" as const, role: "auto" })),
    ...(input.musicAssetId ? [{ assetId: input.musicAssetId, type: "audio" as const, role: "music" }] : []),
  ];
}

/**
 * Com mídia (foto/trilha) o modo é híbrido — o motor usa o material real.
 * Sem mídia nenhuma, ai_only (só prompt).
 */
export function resolveAdVideoGenerationMode(input: {
  imageAssetIds: string[];
  musicAssetId?: string | null;
}): "hybrid" | "ai_only" {
  return input.imageAssetIds.length > 0 || Boolean(input.musicAssetId) ? "hybrid" : "ai_only";
}

/** Trilha do vídeo: escolha explícita > padrão do Brand Video Kit > mais recente da Biblioteca. */
export async function resolveAdVideoMusicAssetId(
  tenantId: string,
  choice?: AdVideoMusicChoice | null,
): Promise<string | null> {
  if (choice?.mode === "none") return null;

  if (choice?.assetId) {
    const [asset] = await db
      .select({ id: mediaAssetsTable.id })
      .from(mediaAssetsTable)
      .where(and(eq(mediaAssetsTable.tenantId, tenantId), eq(mediaAssetsTable.id, choice.assetId)))
      .limit(1);
    if (asset) return asset.id;
  }

  try {
    const kit = await pool.query(
      `SELECT default_music_asset_id FROM media_brand_video_kits WHERE tenant_id = $1 AND status = 'active' LIMIT 1`,
      [tenantId],
    );
    const defaultMusic = kit.rows[0]?.default_music_asset_id;
    if (defaultMusic) return String(defaultMusic);
  } catch {
    // Brand kit é opcional; segue para a Biblioteca.
  }

  const [track] = await db
    .select({ id: mediaAssetsTable.id })
    .from(mediaAssetsTable)
    .where(and(eq(mediaAssetsTable.tenantId, tenantId), eq(mediaAssetsTable.type, "audio")))
    .orderBy(desc(mediaAssetsTable.createdAt))
    .limit(1);
  return track?.id ?? null;
}

/** Prompt do vídeo: parte do criativo aprovado, não inventa preço/garantia. */
export function buildAdVideoPrompt(input: {
  headline?: string | null;
  primaryText?: string | null;
  description?: string | null;
  campaignName?: string | null;
  product?: string | null;
  audience?: string | null;
}): string {
  const headline = sanitizeCampaignText(input.headline, 90);
  const body = sanitizeCampaignText(input.primaryText, 220);
  const description = sanitizeCampaignText(input.description, 120);
  const product = sanitizeCampaignText(input.product, 90);
  const audience = sanitizeCampaignText(input.audience, 120);

  return [
    "Vídeo publicitário vertical (9:16) de 15 segundos, ritmo dinâmico, câmera em movimento suave, cortes limpos, luz natural.",
    "ESTRUTURA: 0-3s gancho visual forte (resultado, detalhe ou transformação, sem introdução lenta); 3-9s aplicação real com close e contexto de uso; 9-15s fechamento com assinatura da marca em cena e convite ao próximo passo.",
    "ESTÉTICA: paleta da marca, contraste alto, profundidade de campo, movimento de câmera intencional, transições no ritmo (corte no beat).",
    "Reserve a faixa inferior da tela (últimos 20%) para legenda e CTA que serão aplicados por cima — não coloque elemento importante ali.",
    product ? `Produto/serviço em cena: ${product}.` : "",
    audience ? `Contexto de uso para: ${audience}.` : "",
    headline ? `Mensagem principal a comunicar visualmente: ${headline}.` : "",
    body ? `Apoio: ${body}.` : "",
    description ? `Reforço: ${description}.` : "",
    "Mostrar aplicação real, detalhe e resultado. Sem texto queimado, sem logo desenhado, sem marca d'água, sem pessoa famosa, sem preço ou selo inventado.",
  ].filter(Boolean).join(" ");
}

/** Só aceita mídia do próprio VendorAI ou URL https. */
export function isAllowedAdVideoUrl(url: string): boolean {
  const value = String(url ?? "").trim();
  return value.startsWith("/objects/")
    || value.startsWith("/api/storage/")
    || /^https:\/\//i.test(value);
}

async function creativeImageAssetIds(tenantId: string, images: string[]): Promise<string[]> {
  if (images.length === 0) return [];
  const candidates = images.map((image) => {
    const value = image.trim();
    return value.startsWith("/api/storage/") ? value.slice("/api/storage".length) : value;
  });
  const rows = await db
    .select({ id: mediaAssetsTable.id })
    .from(mediaAssetsTable)
    .where(and(eq(mediaAssetsTable.tenantId, tenantId), inArray(mediaAssetsTable.storageUrl, candidates)));
  return rows.map((row) => row.id);
}

/**
 * Dispara a geração do vídeo do criativo. Devolve o projeto/job do Media
 * Engine — o vídeo fica pronto em minutos e é anexado ao criativo quando o
 * projeto termina (a tela acompanha).
 */
export async function startAdCreativeVideo(input: {
  tenantId: string;
  userId?: string | null;
  campaign: AdCampaign;
  creative: AdCreative;
  music?: AdVideoMusicChoice | null;
}): Promise<{ projectId: string; jobId: string; musicAssetId: string | null; providerReady: boolean }> {
  const headline = Array.isArray(input.creative.headlines) ? input.creative.headlines[0] ?? null : null;
  const primaryText = Array.isArray(input.creative.headlines) ? input.creative.headlines[1] ?? null : null;
  const description = Array.isArray(input.creative.descriptions) ? input.creative.descriptions[0] ?? null : null;
  const prompt = buildAdVideoPrompt({
    headline,
    primaryText,
    description,
    campaignName: input.campaign.itemLabel ?? null,
    product: input.campaign.vertical,
    audience: null,
  });

  const assetIds = await creativeImageAssetIds(input.tenantId, Array.isArray(input.creative.imagens) ? input.creative.imagens : []);
  const musicAssetId = await resolveAdVideoMusicAssetId(input.tenantId, input.music ?? { mode: "auto" });
  const mediaInputs = buildAdVideoMediaInputs({ imageAssetIds: assetIds, musicAssetId });
  const generationMode = resolveAdVideoGenerationMode({ imageAssetIds: assetIds, musicAssetId });
  const job = await createVendorAiMediaGenerationJob({
    tenantId: input.tenantId,
    userId: input.userId ?? null,
    title: `Vídeo do anúncio — ${sanitizeCampaignText(input.campaign.itemLabel, 60) || "campanha"}`,
    operation: "video_generate",
    context: {
      prompt,
      style: "commercial, photorealistic, dynamic, high-contrast, brand-led",
      aspectRatio: "portrait",
      duration: AD_VIDEO_SECONDS,
      generationMode,
      mediaInputs,
      effects: { preset: "social", intensity: "medium", transition: "smooth", motion: "ken_burns" },
      adsContext: { campaignId: input.campaign.id, creativeId: input.creative.id },
    },
  });

  return { projectId: job.projectId, jobId: job.jobId, musicAssetId, providerReady: adVideoProviderReady() };
}
