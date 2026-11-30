import { describe, expect, it } from "vitest";
import { pruneUnverifiedImages } from "./site-required-images";

const ALLOWED = [
  "https://app.appvendorai.com/api/storage/objects/uploads/real-1.png",
  "https://cdn.cliente.com.br/fotos/obra.jpg",
];

function html(body: string): string {
  return `<!DOCTYPE html><html><body>${body}</body></html>`;
}

describe("pruneUnverifiedImages", () => {
  it("mantém mídia interna, Data URI, relativa e URLs fornecidas pelo tenant", () => {
    const input = html([
      '<img src="/api/storage/objects/uploads/real-2.png" alt="interna relativa">',
      '<img src="https://app.appvendorai.com/api/storage/objects/uploads/real-3.png" alt="interna absoluta">',
      '<img src="/api/sites/meu-site/media/abc" alt="proxy publicado">',
      '<img src="data:image/png;base64,AAAA" alt="inline">',
      '<img src="./assets/foto.png" alt="relativa ao site">',
      '<img src="https://cdn.cliente.com.br/fotos/obra.jpg" alt="fornecida">',
      '<img src="https://app.appvendorai.com/api/storage/objects/uploads/real-1.png" alt="fornecida em outro formato">',
    ].join(""));

    const result = pruneUnverifiedImages(input, ALLOWED);
    expect(result.removed).toEqual([]);
    expect(result.html).toBe(input);
  });

  it("remove imagens externas inventadas (unsplash, pexels, placeholder, exemplo)", () => {
    const input = html([
      '<section><img src="https://images.unsplash.com/photo-123?w=1600" alt="Esquadria de PVC instalada" loading="lazy"></section>',
      '<img src="https://source.unsplash.com/1600x900/?window" alt="hero">',
      '<img src="https://via.placeholder.com/1200x600" alt="placeholder">',
      '<img src="//images.pexels.com/photos/1/x.jpg" alt="protocol relative">',
      '<img src="https://example.com/hero.jpg" alt="exemplo">',
    ].join(""));

    const result = pruneUnverifiedImages(input, ALLOWED);
    expect(result.removed).toHaveLength(5);
    expect(result.html).not.toContain("<img");
    expect(result.html).toContain("<section></section>");
  });

  it("remove imagem sem fonte, mas preserva <img> que só tem srcset", () => {
    const input = html('<img alt="sem fonte"><img srcset="/a.png 1x, /b.png 2x" alt="responsiva">');
    const result = pruneUnverifiedImages(input, []);
    expect(result.removed).toEqual(["(sem src)"]);
    expect(result.html).toContain('srcset="/a.png 1x, /b.png 2x"');
    expect(result.html).not.toContain('alt="sem fonte"');
  });

  it("mantém imagens internas mesmo sem lista de mídia do tenant", () => {
    const input = html('<img src="/api/storage/objects/uploads/x.png" alt="ok">');
    const result = pruneUnverifiedImages(input, []);
    expect(result.removed).toEqual([]);
    expect(result.html).toBe(input);
  });

  it("não quebra HTML sem imagens", () => {
    const input = html("<p>Sem mídia</p>");
    expect(pruneUnverifiedImages(input, ALLOWED)).toEqual({ html: input, removed: [] });
  });
});
