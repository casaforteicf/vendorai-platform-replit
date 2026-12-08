/**
 * Regras puras da edição manual de material (texto e imagem).
 *
 * Ficam fora do componente para poderem ser testadas sem React e para que a
 * fila de produção e o editor usem exatamente o mesmo critério de "o que mudou".
 */

export const MATERIAL_TEXT_FIELDS = [
  { key: "hook", label: "Gancho", help: "Primeira frase que prende a atenção antes da legenda.", multiline: true },
  { key: "caption", label: "Legenda", help: "Corpo do texto que vai na publicação.", multiline: true },
  { key: "text", label: "Texto", help: "Texto exibido nesta peça.", multiline: true },
  { key: "cta", label: "Chamada para ação (CTA)", help: "O que a pessoa deve fazer depois de ler.", multiline: false },
] as const;

export type MaterialTextField = (typeof MATERIAL_TEXT_FIELDS)[number]["key"];

export interface MaterialTextDraft {
  fields: Partial<Record<MaterialTextField, string>>;
  hashtags: string;
}

export const MAX_MATERIAL_HASHTAGS = 40;

export function materialVariationOf(
  generation: { result?: { variations?: unknown[] } | null } | null | undefined,
  variationIndex = 0,
): Record<string, unknown> | null {
  const variations = Array.isArray(generation?.result?.variations) ? generation!.result!.variations! : [];
  const raw = variations[variationIndex] ?? variations[0];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

export function hasMaterialHashtags(variation: Record<string, unknown> | null): boolean {
  return Array.isArray(variation?.["hashtags"]);
}

export function splitMaterialHashtags(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, MAX_MATERIAL_HASHTAGS);
}

export function buildMaterialDraft(variation: Record<string, unknown> | null): MaterialTextDraft {
  const fields: Partial<Record<MaterialTextField, string>> = {};
  for (const field of MATERIAL_TEXT_FIELDS) {
    const value = variation?.[field.key];
    if (typeof value === "string") fields[field.key] = value;
  }
  const rawHashtags = variation?.["hashtags"];
  return {
    fields,
    hashtags: Array.isArray(rawHashtags)
      ? rawHashtags.filter((tag): tag is string => typeof tag === "string").join(" ")
      : "",
  };
}

/**
 * Diferença entre o rascunho e o que está salvo. Só devolve campos alterados —
 * salvar sem mudança não pode gerar PATCH vazio nem resetar aprovação à toa.
 */
export function buildMaterialTextPatch(
  draft: MaterialTextDraft,
  original: MaterialTextDraft,
  options: { hasHashtags: boolean },
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const field of MATERIAL_TEXT_FIELDS) {
    if (!(field.key in draft.fields)) continue;
    if ((draft.fields[field.key] ?? "") !== (original.fields[field.key] ?? "")) {
      patch[field.key] = draft.fields[field.key] ?? "";
    }
  }
  if (options.hasHashtags && draft.hashtags !== original.hashtags) {
    patch["hashtags"] = splitMaterialHashtags(draft.hashtags);
  }
  return patch;
}

export function materialImagesOf(variation: Record<string, unknown> | null): string[] {
  if (!variation) return [];
  const list = Array.isArray(variation["imageUrls"])
    ? variation["imageUrls"].filter((url): url is string => typeof url === "string" && url.trim().length > 0)
    : [];
  const single = typeof variation["imageUrl"] === "string" && variation["imageUrl"].trim().length > 0
    ? [variation["imageUrl"] as string]
    : [];
  return Array.from(new Set([...list, ...single]));
}

export function normalizeMaterialMediaUrl(storageUrl: string): string {
  if (storageUrl.startsWith("/objects/")) return `/api/storage${storageUrl}`;
  return storageUrl;
}

/** A rota de imagem espera objectPath (`/objects/...`), não a URL da API. */
export function materialObjectPath(storageUrl: string): string {
  if (storageUrl.startsWith("/api/storage/objects/")) {
    return `/objects/${storageUrl.slice("/api/storage/objects/".length)}`;
  }
  return storageUrl;
}
