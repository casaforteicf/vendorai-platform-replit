import { describe, expect, it } from "vitest";
import type { OfferPageData } from "@workspace/db";
import {
  buildOfferFromCampaign,
  buildOfferFromPackage,
  formatCurrencyBRL,
  formatPeriod,
  mergeOfferPatch,
  normalizeOfferData,
  resolveOfferCta,
} from "./offer-page-offer";

const brand = {
  contact: { whatsapp: "5555999990000", phone: "5555999990000", email: "reservas@ajtermas.com.br", label: "AJ Termas" },
  site: "https://ajtermas.com.br",
  companyName: "AJ Termas Hotel Iraí",
};

describe("importação estruturada da oferta", () => {
  it("monta a oferta a partir do pacote e mantém a origem de cada campo", () => {
    const built = buildOfferFromPackage({
      id: "pacote-tiradentes",
      tenantId: "tenant-aj",
      nome: "Pacote Tiradentes 2027",
      descricao: "Três dias de descanso nas termas.",
      precoPacote: "1890.00",
      ativo: true,
      updatedAt: "2026-12-01T00:00:00.000Z",
      itens: [
        { produtoNome: "Hospedagem 2 noites", quantidade: 1 },
        { produtoNome: "Café da manhã", quantidade: 2 },
        { produtoNome: "Acesso às termas", quantidade: 1 },
      ],
    });
    expect(built.offer.title).toBe("Pacote Tiradentes 2027");
    expect(built.offer.price).toBe("R$ 1.890,00");
    expect(built.offer.inclusions).toEqual(["Hospedagem 2 noites", "2x Café da manhã", "Acesso às termas"]);
    expect(built.fieldSources.title).toBe("pacote");
    expect(built.fieldSources.startDate).toBe("ausente");
    expect(built.fieldSources.contact).toBe("contato_oficial");
  });

  it("não inventa datas nem diárias ao importar campanha", () => {
    const built = buildOfferFromCampaign({
      id: "campanha-1",
      tenantId: "tenant-aj",
      nome: "Campanha de inverno",
      mensagem: "Venha conhecer as termas.",
      status: "rascunho",
      contexto: { offer: "Inverno nas Termas", productNames: ["Hospedagem", "Jantar"] },
      updatedAt: null,
    });
    expect(built.offer.title).toBe("Inverno nas Termas");
    expect(built.offer.startDate).toBeNull();
    expect(built.offer.dailyRates).toEqual([]);
    expect(built.fieldSources.startDate).toBe("ausente");
  });

  it("formata preço e período sem alterar os dados", () => {
    expect(formatCurrencyBRL("1890.00")).toBe("R$ 1.890,00");
    expect(formatCurrencyBRL("R$ 1.890,00")).toBe("R$ 1.890,00");
    expect(formatPeriod("2027-04-18", "2027-04-21")).toBe("18/04/2027 a 21/04/2027");
  });
});

describe("edição manual", () => {
  const current: OfferPageData = {
    title: "Pacote Tiradentes 2027",
    price: "R$ 1.890,00",
    inclusions: ["Café da manhã"],
    conditions: [],
    startDate: "2027-04-18",
    endDate: "2027-04-21",
  };

  it("altera somente os campos enviados e registra ajuste manual", () => {
    const merged = mergeOfferPatch(current, { price: "R$ 1.990,00" });
    expect(merged.offer.price).toBe("R$ 1.990,00");
    expect(merged.offer.title).toBe(current.title);
    expect(merged.changedFields).toEqual(["price"]);
    expect(merged.manualFields).toEqual(["price"]);
  });

  it("importação de documento não marca ajuste manual", () => {
    const merged = mergeOfferPatch(current, { inclusions: ["Café da manhã", "Jantar"] }, { manual: false });
    expect(merged.offer.inclusions).toEqual(["Café da manhã", "Jantar"]);
    expect(merged.manualFields).toEqual([]);
  });

  it("normaliza campos sem inventar valores", () => {
    const normalized = normalizeOfferData({ title: "  Oferta  ", inclusions: ["A", "", "B"] });
    expect(normalized.title).toBe("Oferta");
    expect(normalized.inclusions).toEqual(["A", "B"]);
    expect(normalized.price).toBeNull();
  });
});

describe("CTA oficial", () => {
  const offer: OfferPageData = {
    title: "Pacote Tiradentes 2027",
    inclusions: ["Café da manhã"],
    conditions: [],
    startDate: "2027-04-18",
    endDate: "2027-04-21",
  };

  it("usa o WhatsApp oficial mesmo quando o rascunho pede outro número", () => {
    const cta = resolveOfferCta({
      offer: { ...offer, ctaDestination: "https://wa.me/5511999999999" },
      brand,
      pageReference: "pacote:tiradentes",
      pageType: "pacote_completo",
    });
    expect(cta.channel).toBe("whatsapp");
    expect(cta.destination).toContain("wa.me/5555999990000");
    expect(cta.issues.join(" ")).toContain("não é o WhatsApp oficial");
  });

  it("gera CTA de consulta para captação de interesse", () => {
    const cta = resolveOfferCta({
      offer: { ...offer, title: "Pacote Tiradentes 2027" },
      brand,
      pageReference: "pacote:tiradentes",
      pageType: "captacao_interesse",
    });
    expect(decodeURIComponent(cta.destination ?? "")).toContain("Gostaria de saber mais");
    expect(decodeURIComponent(cta.destination ?? "")).toContain("ref: pacote:tiradentes");
  });

  it("não aceita domínio externo como destino do CTA", () => {
    const cta = resolveOfferCta({
      offer: { ...offer, ctaDestination: "https://site-invasor.example.com/promo" },
      brand,
      pageReference: "ref-1",
      pageType: "pacote_completo",
    });
    expect(cta.channel).toBe("whatsapp");
    expect(cta.issues.join(" ")).toContain("não pertence");
  });
});
