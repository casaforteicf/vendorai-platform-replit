import { collapseRepeatedText } from "./text-display";

export interface AudienceSummaryEntry {
  label: string;
  value: string;
}

const MAX_LABEL_LENGTH = 34;

/**
 * A segmentação do anúncio é gravada como um texto corrido:
 * "Campanha: X · Público: Y · Oferta: Z · KPI: W".
 *
 * Renderizar isso como parágrafo vira parede de texto impossível de revisar.
 * Aqui o mesmo conteúdo vira pares rótulo/valor para a tela mostrar em linhas
 * curtas — sem alterar o dado salvo.
 */
export function parseAudienceSummary(summary: unknown): AudienceSummaryEntry[] {
  const text = collapseRepeatedText(summary);
  if (!text) return [];

  const entries: AudienceSummaryEntry[] = [];
  const seen = new Set<string>();
  for (const part of text.split(" · ")) {
    const chunk = part.trim();
    if (!chunk) continue;
    const separator = chunk.indexOf(":");
    const label = separator > 0 ? chunk.slice(0, separator).trim() : "";
    const value = separator > 0 ? chunk.slice(separator + 1).trim() : chunk;
    const usableLabel = label && label.length <= MAX_LABEL_LENGTH && /[a-zà-ú]/i.test(label) ? label : "";
    const finalValue = usableLabel ? value : chunk;
    if (!finalValue) continue;
    const key = `${usableLabel}|${finalValue}`.toLocaleLowerCase("pt-BR");
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ label: usableLabel, value: finalValue });
  }
  return entries;
}
