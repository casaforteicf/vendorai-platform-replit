import { desc, eq } from "drizzle-orm";
import { db, mediaPlansTable } from "@workspace/db";
import { findCampaignForItem } from "@workspace/vendor-brain/media-plan-execution";
import { generateMarketingCopy, type MarketingCopy, type MarketingCopyCampaign } from "./marketingCopyGenerator.js";

/**
 * Copy da peça ANTES da arte.
 *
 * Fino de propósito: a regra de redação vive em `generateMarketingCopy`, a mesma
 * que o lote usa. Antes existiam dois prompts (um aqui, outro lá) e a mesma peça
 * saía diferente conforme o botão clicado.
 */
export type CopyDaPeca = MarketingCopy;

export async function gerarCopyDaPeca(input: {
  tenantId: string;
  item: { id: string; canal: string; tipo: string; temaSugerido: string; pilar?: string | null };
  calendarioId?: string | null;
}): Promise<CopyDaPeca | null> {
  const { tenantId, item } = input;

  const [plano] = await db
    .select({ conteudo: mediaPlansTable.conteudo })
    .from(mediaPlansTable)
    .where(eq(mediaPlansTable.tenantId, tenantId))
    .orderBy(desc(mediaPlansTable.createdAt))
    .limit(1);

  const campanhas = Array.isArray((plano?.conteudo as { campanhas?: unknown[] } | null)?.campanhas)
    ? ((plano?.conteudo as unknown as { campanhas: Array<Record<string, unknown>> }).campanhas ?? [])
    : [];
  const campanha = findCampaignForItem(
    campanhas.map((entrada) => ({ ...entrada, id: String(entrada["id"] ?? ""), nome: String(entrada["nome"] ?? "") })),
    { pilar: item.pilar ?? "", id: item.id },
  ) as MarketingCopyCampaign | null;

  return generateMarketingCopy({
    tenantId,
    campaign: campanha,
    item: {
      temaSugerido: item.temaSugerido,
      canal: item.canal,
      tipo: item.tipo,
    },
  }).catch(() => null);
}
