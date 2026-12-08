import { describe, expect, it } from "vitest";
import {
  buildMaterialDraft,
  buildMaterialTextPatch,
  hasMaterialHashtags,
  materialImagesOf,
  materialObjectPath,
  materialVariationOf,
} from "./material-edit";

describe("materialVariationOf", () => {
  it("pega a variação pelo índice e cai na primeira quando o índice não existe", () => {
    const generation = { result: { variations: [{ caption: "primeira" }, { caption: "segunda" }] } };

    expect(materialVariationOf(generation, 1)).toEqual({ caption: "segunda" });
    expect(materialVariationOf(generation, 9)).toEqual({ caption: "primeira" });
    expect(materialVariationOf(null)).toBeNull();
  });
});

describe("buildMaterialDraft", () => {
  it("monta rascunho só com textos que a peça tem", () => {
    const draft = buildMaterialDraft({ caption: "Oi", hashtags: ["#a", "#b"] });

    expect(draft.fields).toEqual({ caption: "Oi" });
    expect(draft.hashtags).toBe("#a #b");
    expect(hasMaterialHashtags({ hashtags: [] })).toBe(true);
    expect(hasMaterialHashtags({ caption: "x" })).toBe(false);
  });
});

describe("buildMaterialTextPatch", () => {
  const original = buildMaterialDraft({ caption: "Antiga", cta: "Saiba mais", hashtags: ["#a"] });

  it("devolve vazio quando nada mudou", () => {
    expect(buildMaterialTextPatch(original, original, { hasHashtags: true })).toEqual({});
  });

  it("devolve apenas os campos alterados", () => {
    const draft = {
      fields: { caption: "Nova", cta: "Saiba mais" },
      hashtags: "#a #b",
    };

    expect(buildMaterialTextPatch(draft, original, { hasHashtags: true })).toEqual({
      caption: "Nova",
      hashtags: ["#a", "#b"],
    });
  });

  it("não envia hashtags quando a peça não tem esse campo", () => {
    const draft = { fields: { caption: "Nova" }, hashtags: "#b" };

    expect(buildMaterialTextPatch(draft, original, { hasHashtags: false })).toEqual({ caption: "Nova" });
  });
});

describe("materialImagesOf", () => {
  it("junta capa e páginas sem repetir", () => {
    expect(materialImagesOf({ imageUrl: "/a.jpg", imageUrls: ["/a.jpg", "/b.jpg"] })).toEqual(["/a.jpg", "/b.jpg"]);
    expect(materialImagesOf({})).toEqual([]);
  });
});

describe("materialObjectPath", () => {
  it("converte a URL da API de volta para objectPath", () => {
    expect(materialObjectPath("/api/storage/objects/tenants/t/1.jpg")).toBe("/objects/tenants/t/1.jpg");
    expect(materialObjectPath("/objects/tenants/t/1.jpg")).toBe("/objects/tenants/t/1.jpg");
  });
});
