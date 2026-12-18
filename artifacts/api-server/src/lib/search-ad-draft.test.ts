import { describe, expect, it } from "vitest";
import { normalizeSearchAdDraft, parseSearchAdDraft } from "./search-ad-draft.js";

const valid = {
  headlines: ["Pacotes de hospedagem", "Reserve sua estadia", "Solicite um orçamento"],
  descriptions: ["Conheça as opções de hospedagem e consulte as condições com nossa equipe.", "Planeje sua estadia. Solicite informações."],
  keywords: ["pacotes de hospedagem", "hotel em Iraí", "reservar hospedagem"],
};

describe("Search Ads do plano", () => {
  it("valida um RSA sem imagens e mantém os termos de pesquisa", () => {
    expect(normalizeSearchAdDraft(valid)).toEqual(valid);
  });
  it("descarta título longo, duplicado ou vazio, sem cortar a mensagem", () => {
    expect(normalizeSearchAdDraft({ ...valid, headlines: [" ", "x".repeat(31), ...valid.headlines, "PACOTES DE HOSPEDAGEM"] })).toEqual(valid);
  });
  it("recusa texto social e anúncios com menos de três títulos ou duas descrições", () => {
    expect(normalizeSearchAdDraft({ hook: "Hotel", caption: "Conheça" })).toBeNull();
    expect(normalizeSearchAdDraft({ ...valid, headlines: valid.headlines.slice(0, 2) })).toBeNull();
    expect(normalizeSearchAdDraft({ ...valid, descriptions: ["x".repeat(91), valid.descriptions[0]] })).toBeNull();
  });
  it("recusa palavras-chave que são rótulos internos ou vazias", () => {
    expect(normalizeSearchAdDraft({ ...valid, keywords: ["Canal: Google Search", " ", "[reservar]"] })).toBeNull();
  });
  it("interpreta JSON cercado por markdown e recusa resposta inválida", () => {
    expect(parseSearchAdDraft("\x60\x60\x60json\n" + JSON.stringify(valid) + "\n\x60\x60\x60")).toEqual(valid);
    expect(parseSearchAdDraft("texto fora do JSON")).toBeNull();
  });
});
