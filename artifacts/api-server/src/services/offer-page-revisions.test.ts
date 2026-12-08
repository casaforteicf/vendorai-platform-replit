import { describe, expect, it } from "vitest";
import type { OfferPageBrandSnapshot, OfferPageRevisionConfig } from "@workspace/db";
import { compareRevisionConfigs, reapplyOfferPage, summarizeRevisionDiff } from "./offer-page-revisions";

const brandA: OfferPageBrandSnapshot = {
  brandKitId: "kit-a",
  brandKitUpdatedAt: "2026-12-01T00:00:00.000Z",
  identityState: "approved",
  logoAssetId: "logo-a",
  logoUrl: "https://cdn/logo-a.png",
  palette: ["#0E7490"],
  primaryColor: "#0E7490",
  secondaryColor: "#155E75",
  accentColor: "#0F766E",
  typography: { headline: "Playfair Display", body: "Inter" },
  toneOfVoice: ["acolhedor"],
  approvedAt: "2026-12-01T00:00:00.000Z",
  mediaAssetIds: ["foto-a"],
  media: [{ id: "foto-a", url: "https://cdn/foto-a.jpg", title: "Foto A" }],
  contact: { whatsapp: "5555999990000", label: "AJ" },
  officialContactSource: "whatsapp_connection",
};

const brandB: OfferPageBrandSnapshot = {
  ...brandA,
  brandKitId: "kit-b",
  logoAssetId: "logo-b",
  logoUrl: "https://cdn/logo-b.png",
  primaryColor: "#7C2D12",
  secondaryColor: "#9A3412",
  accentColor: "#C2410C",
  typography: { headline: "Lora", body: "Manrope" },
  mediaAssetIds: ["foto-b"],
  media: [{ id: "foto-b", url: "https://cdn/foto-b.jpg", title: "Foto B" }],
  contact: { whatsapp: "5511999999999", label: "Hotel B" },
};

const base: OfferPageRevisionConfig = {
  pageType: "pacote_completo",
  offer: {
    title: "Pacote Tiradentes 2027",
    description: "Hospedagem e café da manhã.",
    price: "R$ 1.890,00",
    startDate: "2027-04-18",
    endDate: "2027-04-21",
    inclusions: ["Café da manhã"],
    conditions: ["Sujeito a disponibilidade"],
  },
  brand: brandA,
  fieldSources: { title: "pacote", price: "pacote" },
  manualFields: ["price"],
  cta: { label: "Reservar", destination: "https://wa.me/5555999990000", channel: "whatsapp", reference: "ref-1" },
  generatedBy: "ai",
};

describe("comparação de revisões", () => {
  it("lista apenas o que mudou entre prévia e publicação", () => {
    const next: OfferPageRevisionConfig = {
      ...base,
      offer: { ...base.offer, price: "R$ 1.990,00", conditions: [] },
      brand: brandB,
    };
    const diffs = compareRevisionConfigs(base, next);
    expect(diffs.map((diff) => diff.field)).toEqual(
      expect.arrayContaining(["offer.price", "offer.conditions", "brand.primaryColor", "brand.logo"]),
    );
    expect(diffs.find((diff) => diff.field === "offer.price")?.before).toBe("R$ 1.890,00");
    expect(diffs.find((diff) => diff.field === "offer.price")?.after).toBe("R$ 1.990,00");
    expect(summarizeRevisionDiff(diffs).brand).toBeGreaterThan(0);
  });

  it("não lista campos iguais", () => {
    expect(compareRevisionConfigs(base, { ...base })).toEqual([]);
  });
});

describe("reaplicar marca e dados", () => {
  it("preserva ajustes manuais e indica o que será alterado", () => {
    const nextBrand = brandB;
    const freshOffer = {
      ...base.offer,
      title: "Pacote Tiradentes 2027 — nova redação",
      price: "R$ 2.100,00",
      inclusions: ["Café da manhã", "Jantar"],
    };
    const result = reapplyOfferPage({
      previous: base,
      brand: nextBrand,
      offer: freshOffer,
      fieldSources: { title: "pacote", inclusions: "pacote", price: "pacote" },
      cta: { label: "Reservar", destination: "https://wa.me/5511999999999", channel: "whatsapp", reference: "ref-1" },
    });

    expect(result.config.offer.price).toBe("R$ 1.890,00");
    expect(result.config.offer.title).toBe(freshOffer.title);
    expect(result.config.offer.inclusions).toEqual(["Café da manhã", "Jantar"]);
    expect(result.preserved).toHaveLength(1);
    expect(result.preserved[0]?.field).toBe("price");
    expect(result.preserved[0]?.preservedManual).toBe(true);
    expect(result.changes.map((change) => change.field)).toEqual(
      expect.arrayContaining(["offer.title", "offer.inclusions", "brand.primaryColor"]),
    );
    expect(result.changes.some((change) => change.field === "offer.price")).toBe(false);
    expect(result.manualFields).toEqual(["price"]);
  });

  it("não inventa ajuste manual quando o campo não mudou na fonte", () => {
    const result = reapplyOfferPage({
      previous: base,
      brand: brandA,
      offer: { ...base.offer },
      cta: base.cta,
    });
    expect(result.preserved).toEqual([]);
    expect(result.changes).toEqual([]);
  });

  it("considera fonte manual mesmo quando manualFields ainda não foi materializado", () => {
    const previous = { ...base, manualFields: [], fieldSources: { ...base.fieldSources, conditions: "manual" as const } };
    const result = reapplyOfferPage({
      previous,
      brand: brandA,
      offer: { ...base.offer, conditions: ["Outra condição vinda da fonte"] },
      cta: base.cta,
    });
    expect(result.config.offer.conditions).toEqual(["Sujeito a disponibilidade"]);
    expect(result.preserved.some((item) => item.field === "conditions")).toBe(true);
    expect(result.manualFields).toContain("conditions");
  });
});