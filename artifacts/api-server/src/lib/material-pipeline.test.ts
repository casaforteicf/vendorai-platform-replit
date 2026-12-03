import { describe, expect, it } from "vitest";
import { resolverMaterialPipeline } from "./material-pipeline.js";

const geracaoCompleta = {
  result: {
    variations: [{ caption: "Texto da peça", imageUrl: "https://cdn/exemplo.png" }],
  },
};

describe("resolverMaterialPipeline — o que falta na peça", () => {
  it("peça sem geração: tudo pendente e próximo passo é texto", () => {
    const p = resolverMaterialPipeline({ tipo: "reels", generation: null });
    expect(p.steps.texto.state).toBe("pendente");
    expect(p.steps.midia.state).toBe("pendente");
    expect(p.steps.video.state).toBe("pendente");
    expect(p.nextStep).toBe("texto");
  });

  it("texto e imagem prontos, vídeo pendente: próximo passo é vídeo", () => {
    const p = resolverMaterialPipeline({ tipo: "reels", generation: geracaoCompleta });
    expect(p.steps.texto.state).toBe("pronto");
    expect(p.steps.midia.state).toBe("pronto");
    expect(p.steps.video.state).toBe("pendente");
    expect(p.nextStep).toBe("video");
    expect(p.hasFinalVideo).toBe(false);
  });

  it("com vídeo final, nada mais é chamado (não repete o montador)", () => {
    const p = resolverMaterialPipeline({
      tipo: "reels",
      generation: { result: { variations: [{ caption: "c", imageUrl: "i", videoUrl: "https://cdn/v.mp4" }] } },
    });
    expect(p.steps.video.state).toBe("pronto");
    expect(p.hasFinalVideo).toBe(true);
    expect(p.nextStep).toBeNull();
  });

  it("formato que não é vídeo marca a etapa como não aplicável", () => {
    const p = resolverMaterialPipeline({ tipo: "feed", generation: geracaoCompleta });
    expect(p.isVideo).toBe(false);
    expect(p.steps.video.state).toBe("nao_aplicavel");
    expect(p.nextStep).toBeNull();
  });

  it("texto presente porém sem imagem: próximo passo é mídia", () => {
    const p = resolverMaterialPipeline({ tipo: "feed", generation: { result: { variations: [{ caption: "só texto" }] } } });
    expect(p.steps.texto.state).toBe("pronto");
    expect(p.steps.midia.state).toBe("pendente");
    expect(p.nextStep).toBe("midia");
  });
});
