import { describe, expect, it } from "vitest";
import { buildAdVideoPrompt, isAllowedAdVideoUrl } from "./ad-creative-video";

describe("vídeo do anúncio", () => {
  it("monta prompt vertical com a mensagem do criativo", () => {
    const prompt = buildAdVideoPrompt({
      headline: "Esquadrias de PVC sob medida",
      primaryText: "Atendimento consultivo em Santa Catarina",
      product: "esquadrias de PVC",
      audience: "construtoras e arquitetos",
    });
    expect(prompt).toContain("9:16");
    expect(prompt).toContain("esquadrias de PVC");
    expect(prompt).toContain("Esquadrias de PVC sob medida");
    expect(prompt).toMatch(/sem texto queimado/i);
    expect(prompt).toMatch(/sem preço ou selo inventado/i);
  });

  it("repara repetição vinda de criativo contaminado", () => {
    const repeated = Array.from({ length: 30 }, () => "Aumentar vendas para condomínio monticiano").join(" · ");
    const prompt = buildAdVideoPrompt({ primaryText: repeated });
    expect(prompt.match(/Aumentar vendas para condomínio monticiano/g)).toHaveLength(1);
  });

  it("não gera prompt vazio e tolera campos ausentes", () => {
    const prompt = buildAdVideoPrompt({});
    expect(prompt.length).toBeGreaterThan(60);
  });

  it("aceita só mídia interna ou https", () => {
    expect(isAllowedAdVideoUrl("/objects/tenants/t/generated/a.mp4")).toBe(true);
    expect(isAllowedAdVideoUrl("/api/storage/objects/a.mp4")).toBe(true);
    expect(isAllowedAdVideoUrl("https://cdn.appvendorai.com/a.mp4")).toBe(true);
    expect(isAllowedAdVideoUrl("http://inseguro.com/a.mp4")).toBe(false);
    expect(isAllowedAdVideoUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedAdVideoUrl("")).toBe(false);
  });
});

describe("mídia e modo do vídeo do anúncio", () => {
  it("inclui a trilha como áudio role music", async () => {
    const { buildAdVideoMediaInputs } = await import("./ad-creative-video");
    const inputs = buildAdVideoMediaInputs({ imageAssetIds: ["img-1", "img-2"], musicAssetId: "track-1" });
    expect(inputs).toEqual([
      { assetId: "img-1", type: "image", role: "auto" },
      { assetId: "img-2", type: "image", role: "auto" },
      { assetId: "track-1", type: "audio", role: "music" },
    ]);
  });

  it("sem trilha e sem imagem cai para ai_only", async () => {
    const { buildAdVideoMediaInputs, resolveAdVideoGenerationMode } = await import("./ad-creative-video");
    expect(resolveAdVideoGenerationMode({ imageAssetIds: [], musicAssetId: null })).toBe("ai_only");
    expect(resolveAdVideoGenerationMode({ imageAssetIds: ["a"], musicAssetId: null })).toBe("hybrid");
    expect(resolveAdVideoGenerationMode({ imageAssetIds: [], musicAssetId: "t" })).toBe("hybrid");
    expect(buildAdVideoMediaInputs({ imageAssetIds: [] })).toEqual([]);
  });

  it("limita a 6 imagens no insumo", async () => {
    const { buildAdVideoMediaInputs } = await import("./ad-creative-video");
    const inputs = buildAdVideoMediaInputs({ imageAssetIds: ["1","2","3","4","5","6","7"] });
    expect(inputs).toHaveLength(6);
  });
});
