import { describe, expect, it } from "vitest";
import { aiAnalyzeDisabledReason, captionsDisabledReason, exportDisabledReason } from "./editor-hints";

describe("motivos de botão desabilitado (estúdio de vídeo)", () => {
  it("explica por que a IA não pode analisar", () => {
    expect(aiAnalyzeDisabledReason({ hasClips: false, hasCaptions: false, analyzing: false })).toContain("Adicione pelo menos um clipe");
    expect(aiAnalyzeDisabledReason({ hasClips: true, hasCaptions: false, analyzing: false })).toContain("Gere as legendas");
    expect(aiAnalyzeDisabledReason({ hasClips: true, hasCaptions: false, analyzing: true })).toContain("Analisando");
    expect(aiAnalyzeDisabledReason({ hasClips: true, hasCaptions: true, analyzing: false })).toBeNull();
  });

  it("explica por que a exportação está bloqueada", () => {
    expect(exportDisabledReason({ hasClips: false, processing: false })).toContain("Adicione pelo menos um clipe");
    expect(exportDisabledReason({ hasClips: true, processing: true })).toContain("andamento");
    expect(exportDisabledReason({ hasClips: true, processing: false })).toBeNull();
  });

  it("explica por que a transcrição está bloqueada", () => {
    expect(captionsDisabledReason({ hasClips: false, processing: false })).toContain("clipe com fala");
    expect(captionsDisabledReason({ hasClips: true, processing: true })).toContain("Processamento");
    expect(captionsDisabledReason({ hasClips: true, processing: false })).toBeNull();
  });
});
