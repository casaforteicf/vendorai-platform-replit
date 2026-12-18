/** Contrato local do anúncio responsivo de pesquisa: não depende de imagens. */
export type SearchAdDraft = { headlines: string[]; descriptions: string[]; keywords: string[] };

function distinctText(value: unknown, maxLength: number, maxCount: number): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string") continue;
    const text = raw.trim().replace(/\s+/g, " ");
    const key = text.toLocaleLowerCase("pt-BR");
    if (!text || text.length > maxLength || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= maxCount) break;
  }
  return result;
}

export function normalizeSearchAdDraft(value: unknown): SearchAdDraft | null {
  if (!value || typeof value !== "object") return null;
  const draft = value as Record<string, unknown>;
  const headlines = distinctText(draft.headlines, 30, 15);
  const descriptions = distinctText(draft.descriptions, 90, 4);
  const keywords = distinctText(draft.keywords, 80, 15)
    .filter((keyword) => !/[:·\[\]"]/g.test(keyword) && keyword.split(" ").length <= 10);
  if (headlines.length < 3 || descriptions.length < 2 || keywords.length < 1) return null;
  return { headlines, descriptions, keywords };
}

export function parseSearchAdDraft(raw: string): SearchAdDraft | null {
  try {
    return normalizeSearchAdDraft(JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")));
  } catch {
    return null;
  }
}
