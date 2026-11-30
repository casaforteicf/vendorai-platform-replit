import { and, eq, inArray } from "drizzle-orm";
import { db, mediaAssetsTable, type AdCampaign, type AdCreative } from "@workspace/db";
import { sanitizeCampaignText } from "../lib/text-sanity.js";
import { createVendorAiMediaGenerationJob } from "./vendorai-media-engine.js";

/**
 * Vídeo do anúncio.
 *
 * O criativo tinha só texto e imagem. Aqui o vídeo é gerado pelo Media Engine
 * (com provedor de IA quando existe; sem provedor ele monta o vídeo com as
 * fotos reais do criativo/Biblioteca, sem custo de IA) e fica salvo no próprio
 * criativo, podendo ser trocado ou removido depois.
 */

export const AD_VIDEO_SECONDS = 15;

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
}): Promise<{ projectId: string; jobId: string }> {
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
      generationMode: "ai_only",
      mediaInputs: assetIds.slice(0, 6).map((assetId) => ({ assetId, type: "image", role: "auto" })),
      effects: { preset: "social", intensity: "medium", transition: "smooth", motion: "ken_burns" },
      adsContext: { campaignId: input.campaign.id, creativeId: input.creative.id },
    },
  });

  return { projectId: job.projectId, jobId: job.jobId };
}
