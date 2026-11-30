import { describe, expect, it } from "vitest";
import { absolutizeInternalMediaUrl, resolvePublicOrigin } from "./site-generator-2-runtime";

const ORIGIN = "https://app.appvendorai.com";

describe("mídia interna do Site Generator 2.0", () => {
  it("converte storageUrl do tenant em URL absoluta da API", () => {
    expect(absolutizeInternalMediaUrl("/objects/uploads/a.png", ORIGIN)).toBe(`${ORIGIN}/api/storage/objects/uploads/a.png`);
    expect(absolutizeInternalMediaUrl("/api/storage/objects/uploads/a.png", ORIGIN)).toBe(`${ORIGIN}/api/storage/objects/uploads/a.png`);
  });

  it("não mexe em URL externa, vazia ou Data URI", () => {
    expect(absolutizeInternalMediaUrl("https://cdn.cliente.com/foto.jpg", ORIGIN)).toBe("https://cdn.cliente.com/foto.jpg");
    expect(absolutizeInternalMediaUrl("", ORIGIN)).toBe("");
    expect(absolutizeInternalMediaUrl("data:image/png;base64,AAA", ORIGIN)).toBe("data:image/png;base64,AAA");
  });

  it("mantém caminho relativo quando a origem não é confiável", () => {
    expect(absolutizeInternalMediaUrl("/objects/a.png", "")).toBe("/api/storage/objects/a.png");
    expect(absolutizeInternalMediaUrl("/objects/a.png", "javascript:alert(1)")).toBe("/api/storage/objects/a.png");
    expect(absolutizeInternalMediaUrl("/objects/a.png", "app.appvendorai.com")).toBe("/api/storage/objects/a.png");
  });

  it("normaliza a origem informada", () => {
    expect(resolvePublicOrigin("https://app.appvendorai.com/preview?x=1")).toBe(ORIGIN);
    expect(resolvePublicOrigin("https://app.appvendorai.com/")).toBe(ORIGIN);
    expect(resolvePublicOrigin(undefined)).toBe("");
  });
});
