import fs from "node:fs";
import { describe, expect, it } from "vitest";
import type { OfferPageBrandSnapshot, OfferPageData } from "@workspace/db";
import {
  buildOfferPageHtml,
  deterministicOfferCopy,
  generateOfferCopyWithAI,
  getPendingOfferFields,
  scanUnsupportedClaims,
  validateOfferPage,
} from "./offer-page-generator";
import { contrastRatio, readableTextColor } from "./offer-page-tokens";

const brand: OfferPageBrandSnapshot & {
  companyName: string;
  segment: string;
  site: string;
} = {
  brandKitId: "kit-aj",
  brandKitUpdatedAt: "2026-12-01T00:00:00.000Z",
  identityState: "approved",
  logoAssetId: "logo-aj",
  logoUrl: "https://app.appvendorai.com/api/storage/objects/logo.png",
  palette: ["#0E7490", "#155E75", "#0F766E"],
  primaryColor: "#0E7490",
  secondaryColor: "#155E75",
  accentColor: "#0F766E",
  typography: { headline: "Playfair Display", body: "Inter" },
  toneOfVoice: ["acolhedor", "familiar"],
  approvedAt: "2026-12-01T00:00:00.000Z",
  mediaAssetIds: ["foto-1", "foto-2"],
  media: [
    { id: "foto-1", url: "https://app.appvendorai.com/api/storage/objects/termas.jpg", title: "Piscina termal" },
    { id: "foto-2", url: "https://app.appvendorai.com/api/storage/objects/quarto.jpg", title: "Quarto Master" },
  ],
  location: { city: "Iraí", state: "RS", address: null },
  contact: { whatsapp: "5555999990000", phone: "5555999990000", email: "reservas@ajtermas.com.br", label: "AJ Termas" },
  officialContactSource: "whatsapp_connection",
  companyName: "AJ Termas Hotel Iraí",
  segment: "Hotelaria",
  site: "https://ajtermas.com.br",
};

const offer: OfferPageData = {
  title: "Pacote Tiradentes 2027",
  subtitle: "Três dias nas termas",
  description: "Hospedagem, café da manhã e acesso às termas.",
  startDate: "2027-04-18",
  endDate: "2027-04-21",
  price: "R$ 1.890,00",
  inclusions: ["Hospedagem 2 noites", "Café da manhã", "Acesso às termas"],
  conditions: ["Reserva mediante disponibilidade", "Pagamento em até 3x"],
  reference: "pacote:tiradentes-2027",
  dailyRates: [],
};

function doc(overrides: Partial<Parameters<typeof buildOfferPageHtml>[0]> = {}) {
  return buildOfferPageHtml({
    pageSlug: "pacote-tiradentes-2027",
    pageType: "pacote_completo",
    offer,
    brand,
    fieldSources: { title: "pacote", price: "pacote" },
    ...overrides,
  });
}

describe("geração da página de oferta", () => {
  it("aplica a identidade aprovada e mostra período, inclusões e CTA oficial", () => {
    const result = doc();
    if (process.env.OFFER_PREVIEW_OUT) fs.writeFileSync(process.env.OFFER_PREVIEW_OUT, result.html);
    expect(result.validation.ok).toBe(true);
    expect(result.validation.blockers).toEqual([]);
    expect(result.html).toContain("#0E7490");
    expect(result.html).toContain("Playfair Display");
    expect(result.html).toContain("fonts.googleapis.com/css2");
    expect(result.html).not.toContain("--font-headline: &quot;");
    expect(result.html).toContain("18/04/2027 a 21/04/2027");
    expect(result.html).toContain("Café da manhã");
    expect(result.html).toContain("wa.me/5555999990000");
    expect(result.html).toContain("name=\"viewport\"");
    expect(result.html).toContain("@media (min-width: 768px)");
    expect(result.html).toContain("data-brand-state=\"approved\"");
    expect(result.html).not.toContain("Prévia neutra");
    expect(result.cta.channel).toBe("whatsapp");
    expect(result.html).toContain('class="hero-facts"');
    expect(result.html).toContain('class="mobile-cta"');
    expect(result.html).not.toMatch(/[📅✓]/);
    expect(result.html).toContain("Onde você vai ficar");
    expect(result.html).toContain("Perguntas frequentes");
    expect(result.html).toContain("Localização");
  });

  it("usa URL pública de mídia na versão publicada", () => {
    const result = doc({ published: true });
    expect(result.html).toContain("/api/public/offer-pages/pacote-tiradentes-2027/media/foto-1");
    expect(result.html).toContain("/api/public/offer-pages/pacote-tiradentes-2027/media/logo-aj");
  });

  it("bloqueia pacote completo sem período, valor e inclusões", () => {
    const result = doc({
      offer: { title: "Pacote Tiradentes 2027", inclusions: [], conditions: [], dailyRates: [] },
    });
    expect(result.validation.ok).toBe(false);
    expect(result.validation.blockers.map((item) => item.code)).toEqual(
      expect.arrayContaining(["essential_period", "essential_price", "essential_inclusions"]),
    );
    expect(result.validation.checks.essential.missing).toEqual(
      expect.arrayContaining(["period", "price", "inclusions"]),
    );
  });

  it("permite prévia de captação de interesse com dados faltantes e texto de consulta", () => {
    const result = doc({
      pageType: "captacao_interesse",
      offer: { title: "Pacote Tiradentes 2027", inclusions: [], conditions: [], dailyRates: [] },
    });
    expect(result.validation.ok).toBe(true);
    expect(result.validation.checks.essential.missing).toEqual([]);
    expect(result.html).toContain("Consulta de disponibilidade");
    expect(result.html).toContain("Consulte disponibilidade");
    expect(result.html).toContain("wa.me/5555999990000");
  });

  it("usa prévia neutra identificada quando a marca não foi aprovada", () => {
    const neutral = {
      ...brand,
      identityState: "suggested" as const,
      logoUrl: null,
      primaryColor: "#1F2937",
      secondaryColor: "#374151",
      accentColor: "#0F766E",
      palette: ["#1F2937"],
      mediaAssetIds: [],
      media: [],
      approvedAt: null,
    };
    const result = doc({ brand: neutral });
    expect(result.html).toContain("Prévia neutra");
    expect(result.html).toContain("#1F2937");
    expect(result.validation.ok).toBe(false);
    expect(result.validation.blockers.some((item) => item.field === "brandIdentity")).toBe(true);

    const interest = doc({ brand: neutral, pageType: "captacao_interesse" });
    expect(interest.validation.ok).toBe(true);
    expect(interest.validation.warnings.some((item) => item.code === "brand_neutral")).toBe(true);
  });

  it("lista pendências com origem do campo ausente", () => {
    const pending = getPendingOfferFields({
      pageType: "pacote_completo",
      offer: { title: "", inclusions: [], conditions: [], dailyRates: [] },
      brand,
      fieldSources: { title: "ausente", price: "ausente" },
    });
    expect(pending.some((item) => item.field === "title" && item.source === "ausente")).toBe(true);
    expect(pending.some((item) => item.field === "period" && item.severity === "blocker")).toBe(true);
  });

  it("mantém a identidade de uma marca clara (amarelo AJ) com texto escuro e contraste", () => {
    const lightBrand = {
      ...brand,
      primaryColor: "#F2CB16",
      secondaryColor: "#1A2E40",
      accentColor: "#0089F7",
      palette: ["#F2CB16", "#1A2E40", "#0089F7"],
    };
    const result = doc({ brand: lightBrand });
    expect(result.validation.ok).toBe(true);
    expect(result.validation.checks.contrast.foreground).toBe("#111827");
    expect(result.html).toContain("--on-brand: #111827");
    expect(result.html).toContain("--brand-strong: #1A2E40");
    expect(result.html).toContain("--brand-deep: #1A2E40");
  });
});

describe("revisão de alegações da IA", () => {
  it("remove preço, diárias e gratuidade sem lastro nos dados", () => {
    const checked = scanUnsupportedClaims(
      {
        title: "Pacote Tiradentes 2027",
        subtitle: "Aproveite 3 diárias grátis",
        description: "Reserve por R$ 999,00 e ganhe brinde. O pacote inclui café da manhã.",
        ctaLabel: "Reservar",
      },
      offer,
      brand,
    );
    expect(checked.warnings.length).toBeGreaterThanOrEqual(2);
    expect(checked.copy.subtitle).toBeNull();
    expect(checked.copy.description).not.toContain("999");
    expect(checked.copy.description).not.toContain("brinde");
  });

  it("mantém alegações que existem nos dados da oferta", () => {
    const checked = scanUnsupportedClaims(
      {
        title: "Pacote Tiradentes 2027",
        subtitle: null,
        description: "O pacote custa R$ 1.890,00 e inclui café da manhã.",
        ctaLabel: "Reservar",
      },
      offer,
      brand,
    );
    expect(checked.warnings).toEqual([]);
    expect(checked.copy.description).toContain("R$ 1.890,00");
  });

  it("adapta a redação com IA e sinaliza quando precisa cair no texto estruturado", async () => {
    const ai = await generateOfferCopyWithAI({
      tenantId: "tenant-aj",
      pageType: "pacote_completo",
      offer,
      brand,
      complete: async () => JSON.stringify({
        title: "Tiradentes 2027 nas Termas",
        subtitle: "Descanso em família",
        description: "Hospedagem com café da manhã e acesso às termas.",
        ctaLabel: "Reservar agora",
      }),
    });
    expect(ai.generatedBy).toBe("ai");
    expect(ai.copy.title).toBe("Tiradentes 2027 nas Termas");

    const fallback = await generateOfferCopyWithAI({
      tenantId: "tenant-aj",
      pageType: "pacote_completo",
      offer,
      brand,
      complete: async () => {
        throw new Error("sem provedor");
      },
    });
    expect(fallback.generatedBy).toBe("deterministic");
    expect(fallback.copy.title).toBe("Pacote Tiradentes 2027");
    expect(fallback.notes.join(" ")).toContain("indisponível");
  });
});

describe("validação de contraste e CTA", () => {
  it("calcula contraste e escolhe texto legível", () => {
    expect(contrastRatio("#FFFFFF", "#0E7490")).toBeGreaterThan(4.5);
    expect(readableTextColor("#0E7490")).toBe("#FFFFFF");
    expect(readableTextColor("#FDE68A")).toBe("#111827");
  });

  it("bloqueia CTA que não aponta para o WhatsApp oficial", () => {
    const result = validateOfferPage({
      pageType: "pacote_completo",
      offer,
      brand,
      html: doc().html,
      cta: {
        label: "Reservar",
        destination: "https://wa.me/5511999999999",
        channel: "whatsapp",
        issues: [],
      },
    });
    expect(result.ok).toBe(false);
    expect(result.blockers.some((item) => item.code === "cta_destination")).toBe(true);
  });

  it("texto determinístico não inventa fatos", () => {
    const copy = deterministicOfferCopy("pacote_completo", { ...offer, subtitle: undefined }, brand);
    expect(copy.title).toBe(offer.title);
    expect(copy.description).toBe(offer.description);
    expect(copy.subtitle).toContain("18/04/2027");
  });
});
