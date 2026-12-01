import { describe, expect, it } from "vitest";
import { clampDisplayText, collapseRepeatedText } from "./text-display";

const KPI = "Aumentar vendas para condomínio monticiano";

describe("guarda de exibição de texto", () => {
  it("colapsa a parede de KPI repetido do card de anúncio", () => {
    const summary = `Campanha: Aquisição · Público: novos clientes · KPI: ${Array.from({ length: 90 }, () => KPI).join(" · ")}`;
    const safe = clampDisplayText(summary, 1200);
    expect(safe.match(/Aumentar vendas para condomínio monticiano/g)).toHaveLength(1);
    expect(safe.startsWith("Campanha: Aquisição · Público: novos clientes · KPI:")).toBe(true);
  });

  it("respeita o limite e sinaliza corte", () => {
    const long = "palavra ".repeat(300);
    const safe = clampDisplayText(long, 80);
    expect(safe.length).toBeLessThanOrEqual(80);
    expect(safe.endsWith("…")).toBe(true);
  });

  it("mantém texto normal intacto", () => {
    expect(clampDisplayText("Solicitar orçamento para esquadrias de PVC", 200)).toBe("Solicitar orçamento para esquadrias de PVC");
    expect(collapseRepeatedText("")).toBe("");
  });
});
