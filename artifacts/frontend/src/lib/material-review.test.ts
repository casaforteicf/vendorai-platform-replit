import { describe, expect, it } from "vitest";
import { avaliarMaterial, inferirContexto } from "./material-review";

const pecaHotel = {
  headline: "Planeje suas férias com os pacotes de 2027",
  support: "Café da manhã incluso e diárias a partir de R$ 890 por casal.",
  cta: "Reserve agora",
  hasMedia: true,
};

const pecaObra = {
  headline: "Sua obra entregue em 90 dias com garantia",
  support: "Mais de 120 obras entregues e 15 anos de experiência.",
  cta: "Solicite orçamento",
  hasMedia: true,
};

describe("inferirContexto", () => {
  it("reconhece hotelaria pelo nome da campanha/produto", () => {
    expect(inferirContexto("Pacotes 2027 - AJ Termas Hotel Iraí", "Hotelaria")).toBe("hotelaria");
  });

  it("reconhece construção", () => {
    expect(inferirContexto("Construtora Vale", "obras residenciais")).toBe("construcao");
  });

  it("sem sinal suficiente devolve geral (nunca chuta segmento)", () => {
    expect(inferirContexto("Campanha de janeiro")).toBe("geral");
    expect(inferirContexto(undefined, null, "")).toBe("geral");
  });
});

describe("avaliarMaterial — vocabulário por segmento", () => {
  it("hotelaria nunca recebe sugestão de 'obra entregue'", () => {
    const avaliacao = avaliarMaterial(pecaHotel, "hotelaria");
    expect(avaliacao.contexto).toBe("hotelaria");
    const texto = avaliacao.sugestoes.join(" | ").toLowerCase();
    expect(texto).not.toContain("obra");
    expect(texto).not.toContain("cliente");
  });

  it("hotelaria entende pacote/diária como oferta concreta", () => {
    const avaliacao = avaliarMaterial(pecaHotel, "hotelaria");
    expect(avaliacao.fortes.join(" | ").toLowerCase()).toContain("oferta");
  });

  it("hotelaria pede prova de hóspede/avaliação quando falta", () => {
    const avaliacao = avaliarMaterial(pecaHotel, "hotelaria");
    expect(avaliacao.sugestoes.join(" | ")).toMatch(/hóspedes|avalia/i);
  });

  it("construção mantém a linguagem de obra", () => {
    const avaliacao = avaliarMaterial(pecaObra, "construcao");
    expect(avaliacao.fortes.join(" | ")).toMatch(/obra/i);
    expect(avaliacao.sugestoes.join(" | ").toLowerCase()).not.toContain("diária");
  });

  it("regra de oferta não depende do segmento para valores em R$", () => {
    const semOferta = avaliarMaterial({ headline: "Conheça nosso trabalho", support: "Fale com a equipe para saber mais sobre o que fazemos.", cta: "Fale conosco", hasMedia: false }, "hotelaria");
    expect(semOferta.sugestoes.join(" | ").toLowerCase()).toContain("oferta");
  });

  it("mantém as regras gerais de headline, CTA e mídia", () => {
    const avaliacao = avaliarMaterial({ headline: "Descubra", support: "", cta: "", hasMedia: false }, "geral");
    const texto = avaliacao.sugestoes.join(" | ");
    expect(texto).toMatch(/Headline curta demais/);
    expect(texto).toMatch(/CTA ausente/);
    expect(texto).toMatch(/Sem mídia principal/);
    expect(avaliacao.score).toBeLessThanOrEqual(100);
  });
});
