/**
 * Regras da edição manual de texto de uma peça de conteúdo.
 *
 * A fila de produção precisa corrigir a legenda/CTA/hashtags sem gerar outra
 * variação. Estas funções isolam a decisão de "o que pode ser alterado" para
 * que a rota HTTP fique pequena e o comportamento seja testável.
 */

export const VARIATION_TEXT_FIELDS = ["hook", "caption", "text", "cta", "hashtags"] as const;
export type VariationTextField = (typeof VARIATION_TEXT_FIELDS)[number];

export type VariationTextPatch = Partial<Record<VariationTextField, string | string[]>>;

export const MAX_VARIATION_HASHTAGS = 40;

export type VariationTextEditResult =
  | { ok: true; next: Record<string, unknown>; fields: VariationTextField[] }
  | { ok: false; error: string };

function normalizeHashtags(value: string[]): string[] {
  const cleaned = value
    .map((tag) => tag.trim())
    .filter(Boolean);
  return Array.from(new Set(cleaned)).slice(0, MAX_VARIATION_HASHTAGS);
}

export function applyVariationTextPatch(
  variation: Record<string, unknown>,
  patch: VariationTextPatch,
): VariationTextEditResult {
  const fields = VARIATION_TEXT_FIELDS.filter((field) => patch[field] !== undefined);
  if (fields.length === 0) {
    return { ok: false, error: "Informe ao menos um campo de texto para salvar." };
  }

  const unsupported = fields.filter((field) => !(field in variation));
  if (unsupported.length > 0) {
    return {
      ok: false,
      error: `Esta peça não possui o campo "${unsupported[0]}". Edite apenas os textos que a peça exibe.`,
    };
  }

  const next: Record<string, unknown> = { ...variation };
  for (const field of fields) {
    const value = patch[field];
    if (field === "hashtags") {
      const tags = Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : [];
      next[field] = normalizeHashtags(tags);
      continue;
    }
    if (typeof value !== "string") {
      return { ok: false, error: `O campo "${field}" precisa ser um texto.` };
    }
    next[field] = value;
  }

  return { ok: true, next, fields };
}
