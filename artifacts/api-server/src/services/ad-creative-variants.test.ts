import { describe, expect, it } from "vitest";
import { variantLabel, withVariantUtm } from "./ad-creative-variants";

describe("marcador de versão do criativo", () => {
  it("rotula versões na ordem de geração", () => {
    expect(variantLabel(0)).toBe("v1");
    expect(variantLabel(4)).toBe("v5");
    expect(variantLabel(-3)).toBe("v1");
    expect(variantLabel(Number.NaN)).toBe("v1");
  });

  it("adiciona utm_content preservando utm_campaign", () => {
    const url = withVariantUtm("https://lp.appvendorai.com/?utm_campaign=vai_abc123", "v2");
    const parsed = new URL(url);
    expect(parsed.searchParams.get("utm_campaign")).toBe("vai_abc123");
    expect(parsed.searchParams.get("utm_content")).toBe("v2");
  });

  it("não sobrescreve utm_content já definido na campanha", () => {
    const url = withVariantUtm("https://lp.appvendorai.com/?utm_campaign=x&utm_content=manual", "v3");
    expect(new URL(url).searchParams.get("utm_content")).toBe("manual");
  });

  it("tolera URL inválida, vazia ou sem rótulo", () => {
    expect(withVariantUtm("nao-e-url", "v1")).toBe("nao-e-url");
    expect(withVariantUtm("", "v1")).toBe("");
    expect(withVariantUtm("https://x.com?a=1", null)).toBe("https://x.com?a=1");
  });

  it("marca also URLs de WhatsApp sem quebrar", () => {
    const url = withVariantUtm("https://wa.me/5548999999999?text=Ola", "v1");
    expect(url).toContain("utm_content=v1");
  });
});
