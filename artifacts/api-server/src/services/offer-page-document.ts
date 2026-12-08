import type { OfferPageData, OfferPageFieldSource } from "@workspace/db";
import mammoth from "mammoth";
import pdfParse from "pdf-parse";
import { callOpenAI } from "../lib/ai-gateway.js";
import { formatCurrencyBRL, normalizeOfferData } from "./offer-page-offer.js";

/**
 * Conferência de documentos anexados.
 *
 * O documento NUNCA altera o cadastro sozinho: extraímos os campos, comparamos
 * com a oferta atual e devolvemos as divergências para o usuário confirmar.
 */

export interface OfferDocumentDivergence {
  field: string;
  label: string;
  registered: string | null;
  document: string | null;
  kind: "divergence" | "new" | "same";
}

export interface OfferDocumentExtraction {
  fileName: string;
  extracted: Partial<OfferPageData>;
  fields: string[];
  divergences: OfferDocumentDivergence[];
  source: "ai" | "heuristic";
  notes: string[];
}

const FIELD_LABELS: Record<string, string> = {
  title: "Título",
  subtitle: "Subtítulo",
  description: "Descrição",
  price: "Valor",
  startDate: "Data de início",
  endDate: "Data de fim",
  inclusions: "Inclusões",
  conditions: "Condições",
  dailyRates: "Diárias",
  contact: "Contato",
};

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function list(value: unknown): string[] {
  return (Array.isArray(value) ? value : [])
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeForCompare(value: unknown): string {
  return String(value ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/r\$\s?/g, "")
    .trim();
}

function normalizeDate(value: string): string {
  const br = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return value.slice(0, 10);
}

export async function extractTextFromDocument(buffer: Buffer, fileName: string, mimeType?: string | null): Promise<string> {
  const lower = fileName.toLowerCase();
  try {
    if (lower.endsWith(".pdf") || mimeType === "application/pdf") {
      const parsed = await pdfParse(buffer);
      return String(parsed.text ?? "").slice(0, 60_000);
    }
    if (lower.endsWith(".docx") || mimeType?.includes("wordprocessingml")) {
      const parsed = await mammoth.extractRawText({ buffer });
      return String(parsed.value ?? "").slice(0, 60_000);
    }
    return buffer.toString("utf8").slice(0, 60_000);
  } catch {
    throw new Error("Não foi possível ler o documento anexado");
  }
}

/** Extração determinística usada quando a IA não está disponível. */
export function heuristicExtractOffer(textValue: string, fileName: string): Partial<OfferPageData> {
  const content = String(textValue ?? "").replace(/\r/g, "");
  if (!content.trim()) return {};
  const lines = content.split("\n").map((line) => line.trim()).filter(Boolean);
  const dates = [...content.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)].map(
    (match) => `${match[3]}-${match[2]!.padStart(2, "0")}-${match[1]!.padStart(2, "0")}`,
  );
  const prices = [...content.matchAll(/R\$\s?([\d.]+(?:,\d{2})?)/g)]
    .map((match) => formatCurrencyBRL(match[1] ?? null))
    .filter((value): value is string => Boolean(value));

  const inclusions: string[] = [];
  const inclusionBlock = content.match(/(?:inclui|inclus[oõ]es|incluso)[^\n]*\n?([\s\S]{0,1200}?)(?:\n\s*\n|condi[cç][oõ]es|valor|investimento|$)/i);
  if (inclusionBlock?.[1]) {
    for (const line of inclusionBlock[1].split(/\n|;|•/)) {
      const item = line.replace(/^[-*\d.\s]+/, "").trim();
      if (item.length >= 3 && item.length <= 160 && !/^R\$/.test(item)) inclusions.push(item);
    }
  }

  const conditions: string[] = [];
  const conditionBlock = content.match(/condi[cç][oõ]es[^\n]*\n?([\s\S]{0,1000})/i);
  if (conditionBlock?.[1]) {
    for (const line of conditionBlock[1].split(/\n|•/)) {
      const item = line.replace(/^[-*\d.\s]+/, "").trim();
      if (item.length >= 4 && item.length <= 300) conditions.push(item);
    }
  }

  const dailyRates = [...content.matchAll(/([^\n]{2,60}?)\s*[:\-–]\s*R\$\s?([\d.,]+)/g)]
    .filter((match) => /di[áa]ria|adulto|crian[cç]a|fim de semana|semana|feriado/i.test(match[1] ?? ""))
    .slice(0, 8)
    .map((match) => ({ label: match[1]!.trim(), price: formatCurrencyBRL(match[2]) ?? match[2]! }));

  const title = lines.find((line) => line.length >= 6 && line.length <= 120 && !/R\$|cpf|cnpj|http/i.test(line)) ?? null;

  return {
    title: title ?? undefined,
    startDate: dates[0] ?? null,
    endDate: dates[1] ?? null,
    price: prices[0] ?? null,
    inclusions: inclusions.slice(0, 20),
    conditions: conditions.slice(0, 10),
    dailyRates,
    documents: [{ name: fileName, importedAt: new Date().toISOString(), fields: [] }],
  };
}

function pickExtracted(raw: unknown): Partial<OfferPageData> {
  const data = record(raw);
  const normalized = normalizeOfferData({
    title: data["title"],
    subtitle: data["subtitle"],
    description: data["description"],
    price: data["price"],
    startDate: data["startDate"],
    endDate: data["endDate"],
    inclusions: data["inclusions"],
    conditions: data["conditions"],
    dailyRates: data["dailyRates"],
  });
  const out: Partial<OfferPageData> = {};
  if (normalized.title) out.title = normalized.title;
  if (normalized.subtitle) out.subtitle = normalized.subtitle;
  if (normalized.description) out.description = normalized.description;
  if (normalized.price) out.price = normalized.price;
  if (normalized.startDate) out.startDate = normalized.startDate;
  if (normalized.endDate) out.endDate = normalized.endDate;
  if (normalized.inclusions?.length) out.inclusions = normalized.inclusions;
  if (normalized.conditions?.length) out.conditions = normalized.conditions;
  if (normalized.dailyRates?.length) out.dailyRates = normalized.dailyRates;
  return out;
}

export type DocumentCompleter = (input: { system: string; prompt: string }) => Promise<string>;

export function compareOfferFields(
  current: OfferPageData,
  extracted: Partial<OfferPageData>,
  fileName: string,
): OfferDocumentDivergence[] {
  const rows: OfferDocumentDivergence[] = [];
  const push = (field: string, registered: string | null, document: string | null) => {
    if (!document) return;
    const same = normalizeForCompare(registered) === normalizeForCompare(document);
    rows.push({
      field,
      label: FIELD_LABELS[field] ?? field,
      registered,
      document,
      kind: registered ? (same ? "same" : "divergence") : "new",
    });
  };

  push("title", text(current.title), text(extracted.title));
  push("price", text(current.price), text(extracted.price));
  push("startDate", text(current.startDate), text(extracted.startDate));
  push("endDate", text(current.endDate), text(extracted.endDate));
  push("inclusions", list(current.inclusions).join(" · ") || null, list(extracted.inclusions).join(" · ") || null);
  push("conditions", list(current.conditions).join(" · ") || null, list(extracted.conditions).join(" · ") || null);
  if (extracted.dailyRates?.length) {
    push(
      "dailyRates",
      (current.dailyRates ?? []).map((rate) => `${rate.label}: ${rate.price}`).join(" · ") || null,
      extracted.dailyRates.map((rate) => `${rate.label}: ${rate.price}`).join(" · "),
    );
  }
  void fileName;
  return rows;
}

/**
 * Extrai campos do documento e devolve divergências. A IA recebe apenas o
 * texto do documento + a oferta atual; não tem permissão de escrever no banco.
 */
export async function extractOfferFromDocument(input: {
  tenantId: string;
  fileName: string;
  text: string;
  current: OfferPageData;
  complete?: DocumentCompleter;
}): Promise<OfferDocumentExtraction> {
  const notes: string[] = [];
  let source: "ai" | "heuristic" = "heuristic";
  let extracted = heuristicExtractOffer(input.text, input.fileName);

  try {
    const complete = input.complete ?? ((args) => callOpenAI(
      input.tenantId,
      "document_extraction",
      [
        { role: "system", content: args.system },
        { role: "user", content: args.prompt },
      ],
      { temperature: 0, maxTokens: 1200, responseFormat: { type: "json_object" } },
    ).then((result) => result.content));

    const raw = await complete({
      system: [
        "Você confere documentos comerciais de um tenant do Vendor.ai.",
        "Extraia SOMENTE campos presentes no documento. Não complete lacunas com suposições.",
        "Responda JSON com title, subtitle, description, price, startDate, endDate, inclusions, conditions, dailyRates.",
        "Datas em ISO YYYY-MM-DD. Preços no formato numérico brasileiro (ex.: 1.250,00).",
      ].join("\n"),
      prompt: JSON.stringify({
        fileName: input.fileName,
        documentText: input.text.slice(0, 24_000),
        registeredOffer: input.current,
      }),
    });
    const parsed = JSON.parse(raw);
    extracted = { ...extracted, ...pickExtracted(parsed) };
    source = "ai";
  } catch (error) {
    notes.push(
      `Extração por IA indisponível (${error instanceof Error ? error.message : "erro"}); usando leitura determinística.`,
    );
  }

  const fields = Object.keys(extracted).filter((key) => key !== "documents");
  if (!fields.length) {
    notes.push("Não encontramos campos comerciais reconhecíveis no documento.");
  }
  extracted.documents = [
    {
      name: input.fileName,
      importedAt: new Date().toISOString(),
      fields,
    },
  ];

  return {
    fileName: input.fileName,
    extracted,
    fields,
    divergences: compareOfferFields(input.current, extracted, input.fileName),
    source,
    notes,
  };
}

/** Aplica no rascunho somente os campos que o usuário confirmou. */
export function applyDocumentFields(
  current: OfferPageData,
  extracted: Partial<OfferPageData>,
  selectedFields: string[],
  fileName: string,
): { offer: OfferPageData; fieldSources: Record<string, OfferPageFieldSource>; applied: string[] } {
  const next: Record<string, unknown> = { ...current };
  const applied: string[] = [];
  for (const field of selectedFields) {
    const value = (extracted as Record<string, unknown>)[field];
    if (value === undefined || value === null) continue;
    next[field] = value;
    applied.push(field);
  }
  const documents = [
    ...(current.documents ?? []).filter((doc) => doc.name !== fileName),
    { name: fileName, importedAt: new Date().toISOString(), fields: applied },
  ].slice(-20);
  next.documents = documents;

  const offer = normalizeOfferData(next);
  const fieldSources: Record<string, OfferPageFieldSource> = {};
  for (const field of applied) fieldSources[field] = "documento";
  return { offer, fieldSources, applied };
}

export function normalizeExtractedDate(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) return normalizeDate(raw);
  return raw.slice(0, 10);
}
