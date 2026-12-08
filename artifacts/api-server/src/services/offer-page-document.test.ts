import { describe, expect, it } from "vitest";
import type { OfferPageData } from "@workspace/db";
import {
  applyDocumentFields,
  compareOfferFields,
  heuristicExtractOffer,
} from "./offer-page-document";

const current: OfferPageData = {
  title: "Pacote Tiradentes 2027",
  price: "R$ 1.890,00",
  startDate: "2027-04-18",
  endDate: "2027-04-21",
  inclusions: ["Café da manhã", "Acesso às termas"],
  conditions: ["Sujeito a disponibilidade"],
  dailyRates: [],
};

const documentText = `Pacote Tiradentes 2027
Período: 18/04/2027 a 21/04/2027
Valor: R$ 1.990,00
Inclui:
- Hospedagem 2 noites
- Café da manhã
- Jantar
Condições:
- Reserva mediante disponibilidade
- Pagamento em até 3x
`;

describe("conferência de documentos", () => {
  it("extrai datas, valor e inclusões do texto", () => {
    const extracted = heuristicExtractOffer(documentText, "tiradentes.pdf");
    expect(extracted.startDate).toBe("2027-04-18");
    expect(extracted.endDate).toBe("2027-04-21");
    expect(extracted.price).toBe("R$ 1.990,00");
    expect(extracted.inclusions).toEqual(expect.arrayContaining(["Hospedagem 2 noites", "Jantar"]));
    expect(extracted.documents?.[0]?.name).toBe("tiradentes.pdf");
  });

  it("sinaliza divergência entre documento e cadastro sem alterar a oferta", () => {
    const extracted = heuristicExtractOffer(documentText, "tiradentes.pdf");
    const divergences = compareOfferFields(current, extracted, "tiradentes.pdf");
    const price = divergences.find((row) => row.field === "price");
    expect(price?.kind).toBe("divergence");
    expect(price?.registered).toBe("R$ 1.890,00");
    expect(price?.document).toBe("R$ 1.990,00");
    expect(divergences.find((row) => row.field === "title")?.kind).toBe("same");
    expect(divergences.find((row) => row.field === "inclusions")?.kind).toBe("divergence");
  });

  it("aplica somente os campos confirmados e registra a fonte do documento", () => {
    const extracted = heuristicExtractOffer(documentText, "tiradentes.pdf");
    const applied = applyDocumentFields(current, extracted, ["price", "inclusions"], "tiradentes.pdf");
    expect(applied.offer.price).toBe("R$ 1.990,00");
    expect(applied.offer.inclusions).toEqual(expect.arrayContaining(["Jantar"]));
    expect(applied.offer.startDate).toBe(current.startDate);
    expect(applied.fieldSources.price).toBe("documento");
    expect(applied.offer.documents?.[0]?.fields).toEqual(["price", "inclusions"]);
  });

  it("não reconhece campos quando o documento está vazio", () => {
    const extracted = heuristicExtractOffer("", "vazio.txt");
    expect(extracted).toEqual({});
    const divergences = compareOfferFields(current, extracted, "vazio.txt");
    expect(divergences).toEqual([]);
  });
});
