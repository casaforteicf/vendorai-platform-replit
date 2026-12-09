/**
 * Merge dos "Dados adicionais" do lead (metadata jsonb).
 *
 * A rota genérica PATCH /leads/:id bloqueia `metadata` de propósito — auditoria
 * e vínculos do Prospector vivem lá. Só que a tela de Cadastro do lead também
 * oferece campos livres, e eles eram descartados sem aviso ao salvar. Aqui
 * fica a regra única: o usuário manda apenas os campos livres; chaves internas
 * nunca são sobrescritas nem apagadas.
 */

export type LeadMetadataField = { key: string; value: string };

/** Chaves/prefixos controlados pelo sistema: nunca editáveis pela tela. */
const PROTECTED_KEYS = new Set([
  "place_id",
  "donome",
  "socios",
  "coldProspectDossier",
  "responsibilityHistory",
  "representativeOperatorHistory",
  "representativeOperationalUserId",
  "registrationRequestId",
  "registrationActorId",
  "registrationPayloadHash",
  "attributionCode",
  "attributedBy",
]);

const PROTECTED_PREFIXES = ["prospector_", "registration", "responsibility", "representative", "coldProspect"];

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$/;

export function isProtectedLeadMetadataKey(key: string): boolean {
  if (PROTECTED_KEYS.has(key)) return true;
  const lower = key.toLowerCase();
  return PROTECTED_PREFIXES.some((prefix) => lower.startsWith(prefix.toLowerCase()));
}

function isEditableValue(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

export function editableMetadataEntries(metadata: Record<string, unknown>): Array<LeadMetadataField> {
  return Object.entries(metadata)
    .filter(([key, value]) => !isProtectedLeadMetadataKey(key) && isEditableValue(value))
    .map(([key, value]) => ({ key, value: String(value) }));
}

export type MergeLeadMetadataResult = {
  ok: boolean;
  error?: string;
  metadata: Record<string, unknown>;
  added: number;
  updated: number;
  removed: number;
};

/**
 * Substitui apenas o conjunto editável pela tela: chaves editáveis ausentes do
 * payload são removidas (o usuário apagou o campo), chaves protegidas e valores
 * estruturados permanecem intactos.
 */
export function mergeLeadMetadata(
  current: Record<string, unknown>,
  fields: LeadMetadataField[],
): MergeLeadMetadataResult {
  if (fields.length > 50) {
    return { ok: false, error: "Máximo de 50 dados adicionais por lead.", metadata: current, added: 0, updated: 0, removed: 0 };
  }

  const next: Record<string, unknown> = { ...current };
  const incoming = new Map<string, string>();
  for (const field of fields) {
    const key = field.key.trim();
    const value = field.value.trim();
    if (!key) continue;
    if (!KEY_PATTERN.test(key)) {
      return {
        ok: false,
        error: `Campo "${key}" inválido: use até 60 caracteres com letras, números, ponto, hífen ou sublinhado.`,
        metadata: current,
        added: 0,
        updated: 0,
        removed: 0,
      };
    }
    if (isProtectedLeadMetadataKey(key)) {
      return {
        ok: false,
        error: `O campo "${key}" é controlado pelo sistema e não pode ser editado aqui.`,
        metadata: current,
        added: 0,
        updated: 0,
        removed: 0,
      };
    }
    if (!value) continue;
    if (value.length > 2_000) {
      return { ok: false, error: `O valor de "${key}" passa de 2000 caracteres.`, metadata: current, added: 0, updated: 0, removed: 0 };
    }
    incoming.set(key, value);
  }

  let added = 0;
  let updated = 0;
  let removed = 0;

  for (const [key, value] of Object.entries(current)) {
    if (!isEditableValue(value) || isProtectedLeadMetadataKey(key)) continue;
    if (!incoming.has(key)) {
      delete next[key];
      removed += 1;
    }
  }

  for (const [key, value] of incoming) {
    if (Object.prototype.hasOwnProperty.call(current, key)) {
      if (String(current[key]) !== value) updated += 1;
    } else {
      added += 1;
    }
    next[key] = value;
  }

  return { ok: true, metadata: next, added, updated, removed };
}
