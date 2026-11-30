import { asc, eq } from "drizzle-orm";
import { adCreativesTable, db } from "@workspace/db";

/**
 * Identificação da versão do criativo para medir resultado.
 *
 * O anúncio publicado carrega `utm_content=v{n}` na URL final. Quando o clique
 * chega numa página nossa, o lead guarda esse utm_content (e o `ad_campaign_id`),
 * então dá para atribuir leads e vendas por versão sem depender de insights
 * por anúncio da plataforma — que exigiriam publicar cada variação como anúncio
 * separado.
 *
 * O rótulo é estável: posição da versão na ordem de geração da campanha.
 */

export function variantLabel(index: number): string {
  const safe = Number.isFinite(index) ? Math.max(0, Math.trunc(index)) : 0;
  return `v${safe + 1}`;
}

/** Adiciona o marcador da versão na URL final, preservando o que já existe. */
export function withVariantUtm(url: string, label: string | null | undefined): string {
  if (!url || !label) return url;
  try {
    const parsed = new URL(url);
    if (!parsed.searchParams.get("utm_content")) parsed.searchParams.set("utm_content", label);
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Rótulo da versão (v1, v2, ...) de um criativo dentro da campanha. */
export async function resolveCreativeVariantLabel(campaignId: string, creativeId: string): Promise<string | null> {
  const rows = await db
    .select({ id: adCreativesTable.id })
    .from(adCreativesTable)
    .where(eq(adCreativesTable.campaignId, campaignId))
    .orderBy(asc(adCreativesTable.geradoEm), asc(adCreativesTable.id));
  const index = rows.findIndex((row) => row.id === creativeId);
  return index >= 0 ? variantLabel(index) : null;
}
