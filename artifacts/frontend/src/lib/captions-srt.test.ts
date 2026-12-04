import { describe, expect, it } from "vitest";
import { buildCaptionSrt } from "./captions-srt";

describe("SRT de legendas para queima no servidor", () => {
  it("monta SRT a partir de texto com tempo", () => {
    const srt = buildCaptionSrt([{ contentKind: "caption", text: "Esquadrias de PVC sob medida", start: 1.5, end: 4 }]);
    expect(srt).toContain("00:00:01,500 --> 00:00:04,000");
    expect(srt).toContain("Esquadrias de PVC sob medida");
  });

  it("quebra palavras em blocos curtos", () => {
    const words = Array.from({ length: 12 }, (_, i) => ({ start: i * 0.4, end: i * 0.4 + 0.4, text: `palavra${i + 1}` }));
    const srt = buildCaptionSrt([{ contentKind: "caption", captionWords: words }], { wordsPerCue: 4 });
    expect(srt.match(/-->/g)).toHaveLength(3);
    expect(srt).toContain("palavra1 palavra2 palavra3 palavra4");
  });

  it("ignora camadas que não são legenda e devolve vazio sem texto", () => {
    expect(buildCaptionSrt([{ contentKind: "title", text: "Título" }])).toBe("");
    expect(buildCaptionSrt([])).toBe("");
    expect(buildCaptionSrt([{ contentKind: "caption", text: "   " }])).toBe("");
  });

  it("ordena cues por tempo e não gera tempo negativo", () => {
    const srt = buildCaptionSrt([
      { contentKind: "caption", text: "Segundo", start: 5, end: 6 },
      { contentKind: "caption", text: "Primeiro", start: -2, end: 1 },
    ]);
    expect(srt.indexOf("Primeiro")).toBeLessThan(srt.indexOf("Segundo"));
    expect(srt).toContain("00:00:00,000");
  });
});
