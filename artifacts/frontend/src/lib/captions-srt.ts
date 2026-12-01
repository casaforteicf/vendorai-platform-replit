/**
 * SRT das legendas para queima no servidor (ffmpeg/libass).
 *
 * O editor desenha legenda no canvas do navegador; a versão nativa usa o mesmo
 * conteúdo em SRT, então a tipografia e o posicionamento não dependem do browser.
 */

export interface CaptionWordLike {
  start: number;
  end: number;
  text?: string;
  word?: string;
}

export interface CaptionLayerLike {
  contentKind?: string;
  text?: string;
  start?: number;
  end?: number;
  captionWords?: CaptionWordLike[];
}

function srtTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hh = Math.floor(safe / 3600);
  const mm = Math.floor((safe % 3600) / 60);
  const ss = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (value: number, size = 2) => String(value).padStart(size, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)},${pad(ms, 3)}`;
}

function cleanCue(text: string): string {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

/** Agrupa palavras em blocos curtos (4–5 palavras) legíveis na tela. */
export function buildCaptionSrt(layers: CaptionLayerLike[], options: { wordsPerCue?: number } = {}): string {
  const wordsPerCue = Math.max(2, Math.min(8, Math.round(options.wordsPerCue ?? 5)));
  const cues: Array<{ start: number; end: number; text: string }> = [];

  for (const layer of layers) {
    if ((layer.contentKind ?? "caption") !== "caption") continue;
    const words = Array.isArray(layer.captionWords)
      ? layer.captionWords.filter((word) => Number.isFinite(word.start) && Number.isFinite(word.end))
      : [];

    if (words.length > 0) {
      for (let index = 0; index < words.length; index += wordsPerCue) {
        const chunk = words.slice(index, index + wordsPerCue);
        const first = chunk[0]!;
        const last = chunk[chunk.length - 1]!;
        const text = cleanCue(chunk.map((word) => word.text ?? word.word ?? "").join(" "));
        if (!text) continue;
        cues.push({ start: first.start, end: Math.max(last.end, first.start + 0.4), text });
      }
      continue;
    }

    const text = cleanCue(layer.text ?? "");
    if (!text) continue;
    const start = Number.isFinite(layer.start) ? Number(layer.start) : 0;
    const end = Number.isFinite(layer.end) ? Number(layer.end) : start + 2;
    cues.push({ start, end: Math.max(end, start + 0.6), text });
  }

  if (cues.length === 0) return "";
  cues.sort((a, b) => a.start - b.start);
  return cues
    .map((cue, index) => `${index + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.text}\n`)
    .join("\n");
}
