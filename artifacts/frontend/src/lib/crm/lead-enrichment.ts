/**
 * Aplicação do resultado de enriquecimento no formulário de cadastro do lead.
 *
 * Regra de ouro: o que o usuário já digitou nunca é sobrescrito. A busca só
 * completa campo vazio e acrescenta dados adicionais que ainda não existem.
 * Fica fora do componente para poder ser testado sem React.
 */

export type LeadEnrichmentSourceId = "cnpj" | "google" | "google_web" | "site" | "instagram";

export type LeadEnrichmentSource = {
  id: LeadEnrichmentSourceId;
  label: string;
  status: "ok" | "empty" | "unavailable" | "error";
  detail?: string;
};

export type LeadEnrichmentFields = {
  empresa?: string;
  cnpj?: string;
  telefone?: string;
  email?: string;
  endereco?: string;
  websiteUrl?: string;
  logoUrl?: string;
  instagramHandle?: string;
  instagramUrl?: string;
  objetivo?: string;
};

export type LeadEnrichmentResult = {
  generatedAt: string;
  sources: LeadEnrichmentSource[];
  fields: LeadEnrichmentFields;
  extraFields: Array<{ key: string; value: string }>;
  evidence: Array<{ label: string; value: string; source: string }>;
};

export type LeadDadosDraft = {
  nome: string;
  telefone: string;
  email: string;
  empresa: string;
  cnpj: string;
  companyId: string;
  endereco: string;
  assignedTo: string;
  objetivo: string;
  urgencia: string;
  logoUrl: string;
  websiteUrl: string;
  instagramHandle: string;
  extraFields: Array<{ key: string; value: string }>;
};

const FIELD_MAP: Array<{ from: keyof LeadEnrichmentFields; to: keyof LeadDadosDraft; label: string }> = [
  { from: "empresa", to: "empresa", label: "Empresa" },
  { from: "cnpj", to: "cnpj", label: "CNPJ" },
  { from: "telefone", to: "telefone", label: "Telefone" },
  { from: "email", to: "email", label: "E-mail" },
  { from: "endereco", to: "endereco", label: "Endereço" },
  { from: "websiteUrl", to: "websiteUrl", label: "Site" },
  { from: "logoUrl", to: "logoUrl", label: "Logo" },
  { from: "instagramHandle", to: "instagramHandle", label: "Instagram" },
  { from: "objetivo", to: "objetivo", label: "Objetivo" },
];

export type ApplyEnrichmentResult = {
  draft: LeadDadosDraft;
  filled: string[];
  kept: string[];
  extraAdded: number;
};

export function applyLeadEnrichment(draft: LeadDadosDraft, enrichment: LeadEnrichmentResult): ApplyEnrichmentResult {
  const next: LeadDadosDraft = { ...draft, extraFields: [...draft.extraFields] };
  const filled: string[] = [];
  const kept: string[] = [];

  for (const field of FIELD_MAP) {
    const incoming = (enrichment.fields[field.from] ?? "").trim();
    if (!incoming) continue;
    const current = String(next[field.to] ?? "").trim();
    if (current) {
      kept.push(field.label);
      continue;
    }
    (next[field.to] as string) = incoming;
    filled.push(field.label);
  }

  if (filled.includes("Empresa") || filled.includes("CNPJ")) {
    next.companyId = "";
  }

  const existingKeys = new Set(next.extraFields.map((item) => item.key.trim()).filter(Boolean));
  let extraAdded = 0;
  for (const item of enrichment.extraFields) {
    const key = item.key.trim();
    const value = item.value.trim();
    if (!key || !value || existingKeys.has(key)) continue;
    next.extraFields.push({ key, value });
    existingKeys.add(key);
    extraAdded += 1;
  }

  return { draft: next, filled, kept, extraAdded };
}

export function enrichmentSummary(result: ApplyEnrichmentResult): string {
  const parts: string[] = [];
  if (result.filled.length > 0) parts.push(`${result.filled.length} campo(s) preenchido(s): ${result.filled.join(", ")}`);
  if (result.extraAdded > 0) parts.push(`${result.extraAdded} dado(s) adicional(is)`);
  if (result.kept.length > 0) parts.push(`${result.kept.length} mantido(s) por já estar preenchido`);
  return parts.length > 0 ? `${parts.join(" · ")}.` : "Nenhum campo vazio para preencher — nada foi alterado.";
}
