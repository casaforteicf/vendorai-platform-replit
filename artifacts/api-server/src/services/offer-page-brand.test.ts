import { describe, expect, it } from "vitest";
import type { BrandProfileSource } from "./offer-page-brand";
import { buildWhatsAppLink, extractPaletteFromImage, normalizeWhatsApp, resolveBrandProfile } from "./offer-page-brand";

function source(overrides: Partial<BrandProfileSource> = {}): BrandProfileSource {
  return {
    tenant: {
      id: "tenant-aj",
      name: "AJ Termas Hotel Iraí",
      nomeEmpresa: "AJ Termas Hotel Iraí",
      logoUrl: null,
      corPrimaria: "#0E7490",
      segmento: "Hotelaria",
      site: "https://ajtermas.com.br",
      descricao: "Hotel termas",
      cidade: null,
      estado: null,
    },
    businessProfile: {
      nomeFantasia: "AJ Termas",
      telefone: "(55) 99999-0000",
      email: "reservas@ajtermas.com.br",
      endereco: null,
      discoveryData: { tomVoz: "acolhedor; familiar" },
    },
    brandKit: {
      id: "kit-aj",
      updatedAt: "2026-12-01T10:00:00.000Z",
      logoAssetId: "logo-aj",
      visualConfig: {},
      metadata: {
        brandIdentity: {
          state: "approved",
          approvedAt: "2026-12-01T10:00:00.000Z",
          palette: [
            { name: "Principal", hex: "#0E7490" },
            { name: "Secundária", hex: "#155E75" },
          ],
          typography: { headline: "Playfair Display", body: "Inter" },
          toneOfVoice: ["acolhedor", "familiar"],
          approvedMediaAssetIds: ["foto-1"],
        },
      },
    },
    whatsapp: {
      displayPhoneNumber: "+55 55 99999-0000",
      businessName: "AJ Termas",
      isDefault: true,
    },
    mediaAssets: [
      {
        id: "logo-aj",
        type: "image",
        role: "source",
        storageUrl: "/objects/uploads/logo.png",
        originalFilename: "logo.png",
        metadata: {},
      },
      {
        id: "foto-1",
        type: "image",
        role: "source",
        storageUrl: "/objects/uploads/termas.jpg",
        originalFilename: "termas.jpg",
        metadata: {},
      },
      {
        id: "foto-2",
        type: "image",
        role: "source",
        storageUrl: "https://cdn.example.com/foto-2.jpg",
        originalFilename: "foto-2.jpg",
        metadata: {},
      },
    ],
    ...overrides,
  };
}

describe("resolveBrandProfile", () => {
  it("aplica logo, paleta, tipografia, tom e fotos aprovadas", () => {
    const brand = resolveBrandProfile(source(), { baseOrigin: "https://app.appvendorai.com" });
    expect(brand.identityState).toBe("approved");
    expect(brand.primaryColor).toBe("#0E7490");
    expect(brand.secondaryColor).toBe("#155E75");
    expect(brand.typography.headline).toContain("Playfair Display");
    expect(brand.toneOfVoice).toEqual(expect.arrayContaining(["acolhedor", "familiar"]));
    expect(brand.logoUrl).toBe("https://app.appvendorai.com/api/storage/objects/uploads/logo.png");
    expect(brand.mediaAssetIds).toEqual(["foto-1"]);
    expect(brand.approvedMedia[0]?.url).toBe("https://app.appvendorai.com/api/storage/objects/uploads/termas.jpg");
    expect(brand.contact.whatsapp).toBe("5555999990000");
    expect(brand.pending.filter((item) => item.severity === "blocker")).toHaveLength(0);
  });

  it("mantém cores extraídas do logo como sugestão e usa prévia neutra até aprovar", () => {
    const brand = resolveBrandProfile(source({
      brandKit: {
        id: "kit-aj",
        updatedAt: null,
        logoAssetId: "logo-aj",
        visualConfig: {},
        metadata: { logoColorSuggestions: ["#FF0055", "#00AA77"], logoColorSuggestionsAt: "2026-12-02T00:00:00.000Z" },
      },
    }));
    expect(brand.identityState).toBe("suggested");
    expect(brand.primaryColor).toBe("#1F2937");
    expect(brand.suggestions.palette).toEqual(["#FF0055", "#00AA77"]);
    expect(brand.logoUrl).toBeNull();
    expect(brand.pending.some((item) => item.field === "brandIdentity" && item.severity === "blocker")).toBe(true);
    expect(brand.pending.some((item) => item.field === "brandPaletteSuggestion")).toBe(true);
  });

  it("não vaza mídia de outro tenant: só usa os IDs aprovados no kit do próprio tenant", () => {
    const brand = resolveBrandProfile(source({
      brandKit: {
        id: "kit-aj",
        updatedAt: null,
        logoAssetId: "logo-aj",
        visualConfig: {},
        metadata: {
          brandIdentity: {
            state: "approved",
            palette: [{ hex: "#0E7490" }],
            approvedMediaAssetIds: ["foto-1", "foto-de-outro-tenant"],
          },
        },
      },
    }));
    expect(brand.mediaAssetIds).toEqual(["foto-1"]);
    expect(brand.approvedMedia.map((item) => item.id)).toEqual(["foto-1"]);
  });

  it("marca como pendência o canal oficial ausente", () => {
    const brand = resolveBrandProfile(source({
      whatsapp: null,
      businessProfile: { nomeFantasia: "AJ Termas", telefone: null, email: null, endereco: null, discoveryData: null },
    }));
    expect(brand.contact.whatsapp).toBeNull();
    expect(brand.pending.some((item) => item.field === "brandContact" && item.severity === "blocker")).toBe(true);
  });
});

describe("WhatsApp oficial", () => {
  it("normaliza número brasileiro e gera link com referência", () => {
    expect(normalizeWhatsApp("(55) 99999-0000")).toBe("5555999990000");
    const link = buildWhatsAppLink("(55) 99999-0000", "Olá, ref pacote:1");
    expect(link).toContain("https://wa.me/5555999990000");
    expect(link).toContain(encodeURIComponent("ref pacote:1"));
  });
});

describe("extração de cores do logo", () => {
  it("extrai a cor dominante como sugestão", async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="100%" height="100%" fill="#0E7490"/></svg>',
    );
    const palette = await extractPaletteFromImage(svg);
    expect(palette[0]).toBe("#0E7490");
  });
});
