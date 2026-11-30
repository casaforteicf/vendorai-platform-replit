import { desc, eq } from "drizzle-orm";
import { db, mediaAssetsTable } from "@workspace/db";

/**
 * Mídia do anúncio a partir da Biblioteca de Mídias do tenant.
 *
 * O criativo de anúncio só usava a foto do item (catálogo) ou gerava uma imagem
 * nova por IA — a Biblioteca da empresa nunca era considerada. Aqui a mídia real
 * do tenant entra primeiro: se existir imagem com relação com o briefing da
 * campanha, ela é usada antes de gastar geração por IA.
 */

const STOPWORDS = new Set([
  "para", "como", "com", "uma", "das", "dos", "que", "seu", "sua", "por", "mais",
  "campanha", "anuncio", "anúncio", "imagem", "foto", "publicidade", "criativo",
  "nos", "nas", "aos", "em", "no", "na", "de", "do", "da", "os", "as", "um", "e",
]);

export function normalizeAdMediaTokens(text: string): string[] {
  return Array.from(new Set(
    String(text ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 3 && !STOPWORDS.has(word)),
  ));
}

export interface AdMediaSource {
  role?: string | null;
  storageUrl?: string | null;
  metadata?: unknown;
  type?: string | null;
}

/** Pontua mídia por relação real com o texto do briefing (0 = sem relação). */
export function scoreAdMediaAsset(asset: AdMediaSource, tokens: string[]): number {
  let metadata = "";
  try {
    metadata = JSON.stringify(asset.metadata ?? {});
  } catch {
    metadata = "";
  }
  const haystack = `${asset.role ?? ""} ${asset.storageUrl ?? ""} ${metadata}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const matches = tokens.reduce((total, token) => total + (haystack.includes(token) ? 1 : 0), 0);
  if (matches === 0) return 0;
  return matches * 10 + (asset.type === "image" ? 3 : 0);
}

/**
 * Devolve as imagens da Biblioteca mais relacionadas ao briefing.
 * Sem relação real, devolve [] — quem chamou decide gerar com IA.
 */
export async function pickLibraryImages(input: {
  tenantId: string;
  contextText: string;
  limit?: number;
}): Promise<string[]> {
  const limit = Math.max(1, Math.min(6, input.limit ?? 3));
  const tokens = normalizeAdMediaTokens(input.contextText);
  if (!tokens.length) return [];

  const assets = await db
    .select({
      type: mediaAssetsTable.type,
      role: mediaAssetsTable.role,
      storageUrl: mediaAssetsTable.storageUrl,
      metadata: mediaAssetsTable.metadata,
    })
    .from(mediaAssetsTable)
    .where(eq(mediaAssetsTable.tenantId, input.tenantId))
    .orderBy(desc(mediaAssetsTable.createdAt))
    .limit(80);

  const ranked = assets
    .filter((asset) => asset.type === "image" && typeof asset.storageUrl === "string" && asset.storageUrl.trim())
    .map((asset) => ({ asset, score: scoreAdMediaAsset(asset, tokens) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.asset.storageUrl.trim());

  return [...new Set(ranked)];
}
