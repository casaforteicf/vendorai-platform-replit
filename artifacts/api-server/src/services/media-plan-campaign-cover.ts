import { desc, eq } from "drizzle-orm";
import { db, tenantsTable, type MediaPlanCampaign } from "@workspace/db";
import { getOpenAIForTenant } from "../lib/agent-engine.js";
import { generateCampaignBrandCover } from "./brandFrame.js";
import { ObjectStorageService } from "../lib/objectStorage.js";
import { sanitizeCampaignText } from "../lib/text-sanity.js";
import { logger } from "../lib/logger.js";
import { captureGeneratedMedia } from "./media-library.js";

/**
 * Capa de campanha gerada por IA.
 *
 * A campanha aprovada abria com "Capa da campanha" vazio e o usuário precisava
 * subir uma imagem manualmente. Aqui a capa nasce do briefing real da campanha
 * (produto, público, oferta, mensagem) — sem inventar preço, logo ou texto na
 * imagem, que é exatamente o tipo de coisa que a plataforma proíbe.
 */

export interface CampaignCoverBrief {
  nome?: string | null;
  objetivo?: string | null;
  produtoServico?: string | null;
  publico?: string | null;
  regiao?: string | null;
  oferta?: string | null;
  mensagemCentral?: string | null;
  kpiPrincipal?: string | null;
}

const MAX_FIELD = 240;

function field(value: string | null | undefined): string {
  return sanitizeCampaignText(value, MAX_FIELD);
}

export function buildCampaignCoverPrompt(
  brief: CampaignCoverBrief,
  extraDirection?: string | null,
): string {
  const produto = field(brief.produtoServico) || field(brief.nome) || "produto ou serviço da campanha";
  const publico = field(brief.publico);
  const oferta = field(brief.oferta);
  const mensagem = field(brief.mensagemCentral);
  const regiao = field(brief.regiao);
  const direcao = sanitizeCampaignText(extraDirection, 400);

  return [
    `Fotografia publicitária horizontal de alta qualidade para a campanha "${field(brief.nome) || produto}".`,
    `Assunto principal: ${produto}.`,
    publico ? `Contexto de uso pensado para: ${publico}.` : "",
    mensagem ? `Ideia visual a comunicar: ${mensagem}.` : "",
    oferta ? `Sugerir o próximo passo comercial (${oferta}) pela composição, sem escrever texto.` : "",
    regiao ? `Ambiente coerente com a região: ${regiao}.` : "",
    direcao ? `Direção adicional do usuário: ${direcao}.` : "",
    "Composição limpa e profissional, iluminação natural, profundidade de campo, cores coerentes com a marca, espaço de respiro para o título da campanha.",
    "REGRAS OBRIGATÓRIAS: nenhum texto, letra, número, logotipo, marca d'água, assinatura ou interface falsa na imagem; não inventar preços, selos, certificados ou pessoas famosas; nada de colagem ou elemento abstrato desconectado do produto.",
  ].filter(Boolean).join(" ");
}

async function requestImage(tenantId: string, prompt: string, model: string, size: string): Promise<Buffer> {
  const openai = await getOpenAIForTenant(tenantId);
  const response = await (openai.images as any).generate({ model, prompt, n: 1, size });
  const item = Array.isArray(response?.data) ? response.data[0] : undefined;
  if (!item) throw new Error("image_empty");
  if (typeof item.b64_json === "string" && item.b64_json) return Buffer.from(item.b64_json, "base64");
  if (typeof item.url === "string" && item.url) {
    const download = await fetch(item.url);
    if (!download.ok) throw new Error(`image_download_${download.status}`);
    return Buffer.from(await download.arrayBuffer());
  }
  throw new Error("image_empty");
}

export async function generateCampaignCover(input: {
  tenantId: string;
  planId: string;
  campaign: CampaignCoverBrief & { id: string };
  extraDirection?: string | null;
}): Promise<{ coverUrl: string; model: string }> {
  const prompt = buildCampaignCoverPrompt(input.campaign, input.extraDirection);
  const attempts: Array<{ model: string; size: string }> = [
    { model: "gpt-image-1", size: "1536x1024" },
    { model: "gpt-image-1", size: "1024x1024" },
    { model: "chatgpt-image-latest", size: "1024x1024" },
  ];

  let buffer: Buffer | null = null;
  let usedModel = "";
  const failures: string[] = [];
  for (const attempt of attempts) {
    try {
      buffer = await requestImage(input.tenantId, prompt, attempt.model, attempt.size);
      usedModel = attempt.model;
      break;
    } catch (error) {
      failures.push(`${attempt.model}/${attempt.size}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (!buffer) {
    logger.warn({ tenantId: input.tenantId, campaignId: input.campaign.id, failures }, "media-plan: capa por IA indisponível");
    throw new Error("Não foi possível gerar a capa agora. Tente novamente em instantes.");
  }

  const captured = await captureGeneratedMedia({
    tenantId: input.tenantId,
    title: `Capa da campanha — ${sanitizeCampaignText(input.campaign.nome, 80) || "campanha"}`,
    operation: "campaign_cover",
    buffer,
    mimeType: "image/png",
    type: "image",
    kind: "mixed",
    originalFilename: `capa-campanha-${input.campaign.id}.png`,
    metadata: {
      module: "media_plan",
      planId: input.planId,
      campaignId: input.campaign.id,
      generatedByAi: true,
      prompt,
      model: usedModel,
    },
  });

  return { coverUrl: captured.storageUrl, model: usedModel };
}


/**
 * Garante identidade visual em toda campanha aprovada.
 *
 * Ao aprovar o planejamento, campanha sem capa recebe uma capa da marca
 * (cor primária + logo do tenant, gerada localmente com sharp). Sem custo de
 * IA e sem depender de o usuário clicar em nada. A capa por IA continua sendo
 * o upgrade explícito, com um clique.
 */
export async function ensureCampaignBrandCovers(input: {
  tenantId: string;
  campaigns: MediaPlanCampaign[];
}): Promise<MediaPlanCampaign[]> {
  const missing = input.campaigns.filter((campaign) => !campaign.coverUrl);
  if (missing.length === 0) return input.campaigns;

  const [tenant] = await db
    .select({ corPrimaria: tenantsTable.corPrimaria, logoUrl: tenantsTable.logoUrl })
    .from(tenantsTable)
    .where(eq(tenantsTable.id, input.tenantId))
    .limit(1);

  const storage = new ObjectStorageService();
  const covers = new Map<string, string>();
  for (const campaign of missing) {
    try {
      const buffer = await generateCampaignBrandCover({
        corPrimaria: tenant?.corPrimaria ?? "#A78BFA",
        logoUrl: tenant?.logoUrl ?? null,
        label: sanitizeCampaignText(campaign.nome, 26),
      });
      const objectPath = await storage.savePrivateBuffer(buffer, "image/jpeg", `capa-campanha-${campaign.id}.jpg`, input.tenantId);
      covers.set(campaign.id, objectPath);
    } catch (error) {
      logger.warn({ error, tenantId: input.tenantId, campaignId: campaign.id }, "media-plan: falha ao gerar capa da marca");
    }
  }

  if (covers.size === 0) return input.campaigns;
  return input.campaigns.map((campaign) =>
    covers.has(campaign.id) ? { ...campaign, coverUrl: covers.get(campaign.id) } : campaign,
  );
}
