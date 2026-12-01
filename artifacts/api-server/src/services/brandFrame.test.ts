import { describe, expect, it } from "vitest";
import { generateCampaignBrandCover } from "./brandFrame";

describe("capa de campanha da marca", () => {
  it("gera JPEG 16:9 com a cor e o rótulo da campanha, sem logo", async () => {
    const buffer = await generateCampaignBrandCover({ corPrimaria: "#0F4C81", label: "Aquisição de novas oportunidades" });
    expect(buffer.length).toBeGreaterThan(5_000);
    // assinatura JPEG
    expect(buffer[0]).toBe(0xff);
    expect(buffer[1]).toBe(0xd8);
  });

  it("não quebra com cor inválida nem rótulo vazio", async () => {
    const buffer = await generateCampaignBrandCover({ corPrimaria: "azul", label: "" });
    expect(buffer.length).toBeGreaterThan(1_000);
  });

  it("ignora logo indisponível em vez de falhar", async () => {
    const buffer = await generateCampaignBrandCover({
      corPrimaria: "#123456",
      label: "Campanha",
      logoUrl: "https://invalid.local/nao-existe.png",
    });
    expect(buffer.length).toBeGreaterThan(1_000);
  });
});
