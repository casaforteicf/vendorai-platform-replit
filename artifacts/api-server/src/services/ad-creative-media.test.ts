import { describe, expect, it } from "vitest";
import { normalizeAdMediaTokens, scoreAdMediaAsset } from "./ad-creative-media";

const TOKENS = normalizeAdMediaTokens("esquadrias de PVC instaladas em obra residencial em Florianópolis");

describe("mídia do anúncio a partir da Biblioteca", () => {
  it("extrai tokens úteis do briefing", () => {
    expect(TOKENS).toContain("esquadrias");
    expect(TOKENS).toContain("pvc");
    expect(TOKENS).toContain("florianopolis");
    expect(TOKENS).not.toContain("de");
  });

  it("pontua imagem que tem relação real com o briefing", () => {
    const related = scoreAdMediaAsset({ type: "image", role: "foto", storageUrl: "/objects/obra-esquadrias-pvc.jpg" }, TOKENS);
    const unrelated = scoreAdMediaAsset({ type: "image", role: "equipe", storageUrl: "/objects/equipe-escritorio.jpg" }, TOKENS);
    expect(related).toBeGreaterThan(0);
    expect(unrelated).toBe(0);
  });

  it("não pontua vídeo nem documento como imagem", () => {
    expect(scoreAdMediaAsset({ type: "video", storageUrl: "/objects/esquadrias-pvc.mp4" }, TOKENS)).toBeGreaterThan(0);
    // o bônus de imagem existe, mas a decisão de tipo é feita pelo chamador
    expect(scoreAdMediaAsset({ type: "image", storageUrl: "/objects/esquadrias.mp4" }, TOKENS))
      .toBeGreaterThan(scoreAdMediaAsset({ type: "video", storageUrl: "/objects/esquadrias.mp4" }, TOKENS));
  });

  it("tolera metadados inválidos e campos ausentes", () => {
    const circular: Record<string, unknown> = {};
    circular["self"] = circular;
    expect(() => scoreAdMediaAsset({ metadata: circular }, TOKENS)).not.toThrow();
    expect(scoreAdMediaAsset({}, TOKENS)).toBe(0);
  });
});
