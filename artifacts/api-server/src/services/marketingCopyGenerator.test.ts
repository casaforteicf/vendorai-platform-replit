import { describe, expect, it } from "vitest";
import { normalizeMarketingCopy } from "./marketingCopyGenerator.js";

describe("normalizeMarketingCopy", () => {
  it("trima e limita os campos", () => {
    const copy = normalizeMarketingCopy({
      headline: `  ${"H".repeat(120)}  `,
      supportingText: `  ${"S".repeat(200)}  `,
      cta: "  Reserve agora  ",
    });
    expect(copy?.headline.length).toBe(80);
    expect(copy?.supportingText.length).toBe(140);
    expect(copy?.cta).toBe("Reserve agora");
  });

  it("exige headline e CTA", () => {
    expect(normalizeMarketingCopy({ headline: "Só headline" })).toBeNull();
    expect(normalizeMarketingCopy({ headline: "  ", cta: "Reserve" })).toBeNull();
    expect(normalizeMarketingCopy({ headline: "Ok", cta: "  " })).toBeNull();
  });

  it("repara repetição na headline sem perder o conteúdo", () => {
    const copy = normalizeMarketingCopy({
      headline: "Orçamento de esquadrias · Orçamento de esquadrias · Orçamento de esquadrias",
      supportingText: "Atendimento consultivo para projetos em Santa Catarina",
      cta: "Solicitar orçamento",
    });

    expect(copy).not.toBeNull();
    expect(copy!.headline).toBe("Orçamento de esquadrias");
    expect(copy!.supportingText).toBe("Atendimento consultivo para projetos em Santa Catarina");
    expect(copy!.cta).toBe("Solicitar orçamento");
  });

  it("corta excesso de caracteres quando o texto não é repetição", () => {
    const copy = normalizeMarketingCopy({
      headline: "Título ".repeat(30),
      supportingText: "Texto ".repeat(60),
      cta: "Falar agora",
    });
    expect(copy!.headline.length).toBeLessThanOrEqual(80);
    expect(copy!.supportingText.length).toBeLessThanOrEqual(140);
  });
});
