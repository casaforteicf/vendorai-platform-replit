/**
 * Guarda de exibição para texto gerado por IA no marketing.
 *
 * O servidor já repara repetição (lib/text-sanity.ts), mas a tela não pode
 * depender só disso: plano antigo, cache de resposta ou outro caminho de dados
 * podem trazer o mesmo trecho colado dezenas de vezes e transformar o card em
 * uma parede de texto. Esta função é a última barreira, só na renderização —
 * não altera nada que é salvo.
 */

const SEGMENT_SEPARATORS = /(\s*[·•|;]\s*|\s*\n+\s*)/;

function collapseSpaces(value: string): string {
  return value
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

function collapsePeriodicRepeat(text: string): string {
  if (text.length < 24) return text;
  for (let period = 4; period <= Math.min(240, Math.floor(text.length / 2)); period += 1) {
    if (text.length % period !== 0) continue;
    const unit = text.slice(0, period);
    if (!unit.trim() || !/\s/.test(unit)) continue;
    let repeated = true;
    for (let index = period; index < text.length; index += period) {
      if (text.slice(index, index + period) !== unit) {
        repeated = false;
        break;
      }
    }
    if (repeated) return unit.trim();
  }
  return text;
}

export function collapseRepeatedText(value: unknown): string {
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
    const labeledReplay = key.length >= 12 && previous.endsWith(` ${key}`);
    if (key === previous || labeledReplay) continue;
    previous = key;
    output.push(content);
    if (separator) output.push(separator.includes("\n") ? " · " : separator);
  }
  return output.join("").replace(/[\s·•|;]+$/, "").replace(/\s{2,}/g, " ").trim();
}

export function clampDisplayText(value: unknown, maxLength: number): string {
  const text = collapseRepeatedText(value);
  if (!Number.isFinite(maxLength) || maxLength <= 0 || text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength - 1);
  const boundary = cut.lastIndexOf(" ");
  return `${(boundary > maxLength * 0.6 ? cut.slice(0, boundary) : cut).trimEnd()}…`;
}
