import { describe, expect, it } from "vitest";
import { applyVariationTextPatch } from "./content-material.js";

describe("applyVariationTextPatch", () => {
  it("altera só o campo enviado e preserva o resto da variação", () => {
    const source = { caption: "Legenda antiga", hashtags: ["#a"], imageUrl: "/x.jpg" };

    const result = applyVariationTextPatch(source, { caption: "Legenda corrigida" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.next).toEqual({ caption: "Legenda corrigida", hashtags: ["#a"], imageUrl: "/x.jpg" });
    expect(result.fields).toEqual(["caption"]);
    expect(source.caption).toBe("Legenda antiga");
  });

  it("normaliza hashtags (trim, vazias, repetidas e limite de 40)", () => {
    const hashtags = Array.from({ length: 45 }, (_, index) => `#tag${index}`);
    const result = applyVariationTextPatch(
      { caption: "x", hashtags: [] },
      { hashtags: [" #a ", "", "#a", ...hashtags] },
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const saved = result.next["hashtags"] as string[];
    expect(saved[0]).toBe("#a");
    expect(saved).not.toContain("");
    expect(saved.length).toBe(40);
    expect(new Set(saved).size).toBe(saved.length);
  });

  it("recusa campo que a peça não exibe", () => {
    const result = applyVariationTextPatch({ caption: "x" }, { cta: "Compre" });

    expect(result).toEqual({ ok: false, error: 'Esta peça não possui o campo "cta". Edite apenas os textos que a peça exibe.' });
  });

  it("recusa edição vazia", () => {
    const result = applyVariationTextPatch({ caption: "x" }, {});

    expect(result).toEqual({ ok: false, error: "Informe ao menos um campo de texto para salvar." });
  });

  it("permite limpar um texto de propósito", () => {
    const result = applyVariationTextPatch({ caption: "x" }, { caption: "" });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.next["caption"]).toBe("");
  });
});
