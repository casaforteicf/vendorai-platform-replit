/**
 * Saneamento de texto vindo de IA para o marketing.
 *
 * Modelos em produção às vezes entram em repetição degenerada e devolvem um
 * único valor com o mesmo trecho colado dezenas de vezes, por exemplo:
 *
 *   "Aumentar vendas para condomínio monticiano · Aumentar vendas para
 *    condomínio monticiano · Aumentar vendas para condomínio monticiano · …"
 *
 * Esse texto atravessava o plano de mídia, virava `marketingContext.primaryKpi`
 * e explodia no card de segmentação do anúncio. Nada no servidor limitava
 * repetição ou tamanho. As funções abaixo reparam o texto sem inventar
 * conteúdo: só removem repetições consecutivas e cortam excesso.
 */

const SEGMENT_SEPARATORS = /(\s*[·•|;]\s*|\s*\n+\s*)/;
const MAX_PERIODIC_SCAN = 240;

function normalizeSpaces(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Colapsa espaços/tabs preservando quebras de linha (que são separador). */
function collapseSpaces(value: string): string {
  return value
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

/** Detecta um texto formado por N repetições exatas do mesmo bloco. */
function collapsePeriodicRepeat(text: string): string {
  const length = text.length;
  if (length < 24) return text;
  for (let period = 4; period <= Math.min(MAX_PERIODIC_SCAN, Math.floor(length / 2)); period += 1) {
    if (length % period !== 0) continue;
    const unit = text.slice(0, period);
    // Só trata como repetição degenerada quando o bloco parece uma frase:
    // sequências de caractere repetido (ex.: "HHHH...") não são loop de IA.
    if (!unit.trim() || !/\s/.test(unit)) continue;
    let repeated = true;
    for (let index = period; index < length; index += period) {
      if (text.slice(index, index + period) !== unit) {
        repeated = false;
        break;
      }
    }
    if (repeated) return unit.trim();
  }
  return text;
}

/**
 * Remove segmentos consecutivos idênticos (separados por `·`, `|`, `;`, `•`
 * ou quebra de linha). Preserva a ordem e o separador original.
 */
export function collapseRepeatedSegments(value: unknown): string {
  let text = collapseSpaces(String(value ?? ""));
  if (!text) return "";
  text = collapsePeriodicRepeat(text);

  const parts = text.split(SEGMENT_SEPARATORS);
  const output: string[] = [];
  let previous = "";
  for (let index = 0; index < parts.length; index += 2) {
    const content = (parts[index] ?? "").trim();
    const separator = parts[index + 1] ?? "";
    if (!content) continue;
    const key = content.toLocaleLowerCase("pt-BR");
    // Repetição direta OU repetição "rotulada": "KPI: X · X · X" — o primeiro
    // segmento carrega o rótulo e os seguintes repetem só o valor.
    const isLabeledReplay = key.length >= 12 && previous.endsWith(` ${key}`);
    if (key === previous || isLabeledReplay) continue;
    previous = key;
    output.push(content);
    if (separator) output.push(separator.includes("\n") ? " · " : separator);
  }
  // O separador da última repetição fica pendurado ("KPI ·") e não deve sobrar.
  return normalizeSpaces(output.join("")).replace(/[\s·•|;]+$/, "");
}

/** Corta no limite de caracteres respeitando palavra e sinalizando o corte. */
export function clampText(value: unknown, maxLength: number): string {
  const text = String(value ?? "").trim();
  if (!Number.isFinite(maxLength) || maxLength <= 0 || text.length <= maxLength) return text;
  const cut = text.slice(0, Math.max(1, maxLength - 1));
  const boundary = cut.lastIndexOf(" ");
  const base = boundary > maxLength * 0.6 ? cut.slice(0, boundary) : cut;
  return `${base.trimEnd()}…`;
}

/** Repara repetição e aplica limite; devolve "" quando não sobra conteúdo. */
export function sanitizeCampaignText(value: unknown, maxLength = 320): string {
  return clampText(collapseRepeatedSegments(value), maxLength);
}
