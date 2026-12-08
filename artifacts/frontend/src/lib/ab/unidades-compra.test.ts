import { describe, expect, it } from "vitest";
import { formatarQuantidadeCompra, totaisPorUnidade } from "./unidades-compra";

describe("unidades de compra", () => {
  it("converte gramas e mililitros grandes para kg e L", () => {
    expect(formatarQuantidadeCompra(1_558_936.469, "g")).toBe("1.558,94 kg");
    expect(formatarQuantidadeCompra(101_850, "ml")).toBe("101,85 L");
    expect(formatarQuantidadeCompra(2_000_000, "g")).toBe("2.000 kg");
  });

  it("mantém a unidade base quando o número é pequeno", () => {
    expect(formatarQuantidadeCompra(500, "g")).toBe("500 g");
    expect(formatarQuantidadeCompra(750, "ml")).toBe("750 ml");
    expect(formatarQuantidadeCompra(36, "un")).toBe("36 un");
  });

  it("não soma g com ml e un: total por família", () => {
    expect(totaisPorUnidade([
      { valor: 1_558_936.469, unidade: "g" },
      { valor: 101_850, unidade: "ml" },
      { valor: 36, unidade: "un" },
    ])).toBe("1.558,94 kg · 101,85 L · 36 un");
    expect(totaisPorUnidade([])).toBe("—");
  });
});
