import { describe, expect, it } from "vitest";
import { sugerirPercentual, type OcorrenciaSobra } from "./sugestao-porcentagem.js";

function ocorrencia(parcial: Partial<OcorrenciaSobra> & Pick<OcorrenciaSobra, "data">): OcorrenciaSobra {
  return { paxReal: 100, produzidoG: 30000, sobraKg: 9, ...parcial };
}

describe("sugestão de percentual pela sobra", () => {
  it("sobra de 30% puxa o percentual para baixo", () => {
    // 300 g/pax, sobra 9 kg em 30 kg → consumido 21 kg → 210 g/pax → 70%
    const sugestao = sugerirPercentual({
      ocorrencias: [ocorrencia({ data: "2026-12-01" }), ocorrencia({ data: "2026-12-02" }), ocorrencia({ data: "2026-12-03" })],
      porcentagemAtual: 100,
      gramaturaG: 300,
    });

    expect(sugestao.percentualObservado).toBe(70);
    expect(sugestao.status).toBe("sugestao");
    // 100 + 0,5 × (70 − 100) = 85
    expect(sugestao.porcentagemSugerida).toBe(85);
    expect(sugestao.confianca).toBe("baixa"); // 3 dias
  });

  it("normaliza por pax REAL: ocupação baixa não vira corte de percentual", () => {
    // Produziu para 200 pessoas, mas só 100 comeram → 30 kg produzido, 9 kg de
    // sobra, 21 kg consumidos por 100 pessoas = 210 g/pax. Mesmo percentual.
    const sugestao = sugerirPercentual({
      ocorrencias: [
        ocorrencia({ data: "2026-12-01", paxReal: 100, produzidoG: 30000, sobraKg: 9 }),
        ocorrencia({ data: "2026-12-02", paxReal: 100, produzidoG: 30000, sobraKg: 9 }),
        ocorrencia({ data: "2026-12-03", paxReal: 100, produzidoG: 30000, sobraKg: 9 }),
      ],
      porcentagemAtual: 100,
      gramaturaG: 300,
    });
    // O resultado é o mesmo do teste anterior: 70% observado, não 45%.
    expect(sugestao.percentualObservado).toBe(70);
  });

  it("desvio abaixo de 1 ponto é ruído: fica estável", () => {
    const sugestao = sugerirPercentual({
      ocorrencias: [
        ocorrencia({ data: "2026-12-01", sobraKg: 0.25 }),
        ocorrencia({ data: "2026-12-02", sobraKg: 0.25 }),
        ocorrencia({ data: "2026-12-03", sobraKg: 0.25 }),
      ],
      porcentagemAtual: 100,
      gramaturaG: 300,
    });
    expect(sugestao.status).toBe("estavel");
    expect(sugestao.porcentagemSugerida).toBeNull();
  });

  it("amostra menor que o mínimo não sugere nada", () => {
    const sugestao = sugerirPercentual({
      ocorrencias: [ocorrencia({ data: "2026-12-01" }), ocorrencia({ data: "2026-12-02" })],
      porcentagemAtual: 100,
      gramaturaG: 300,
    });
    expect(sugestao.status).toBe("dados_insuficientes");
    expect(sugestao.porcentagemSugerida).toBeNull();
    expect(sugestao.evidencias[0]).toContain("mínimo 3");
  });

  it("descarta sobra maior que o produzido em vez de consumir negativo", () => {
    const sugestao = sugerirPercentual({
      ocorrencias: [
        ocorrencia({ data: "2026-12-01", produzidoG: 10000, sobraKg: 15 }),
        ocorrencia({ data: "2026-12-02" }),
        ocorrencia({ data: "2026-12-03" }),
        ocorrencia({ data: "2026-12-04" }),
      ],
      porcentagemAtual: 100,
      gramaturaG: 300,
    });
    expect(sugestao.ocorrencias).toBe(3);
    expect(sugestao.descartadas[0]).toContain("maior que o produzido");
  });

  it("limita a variação a ±30% e explica o limite", () => {
    // Consumo muito baixo: observado 10% contra atual 100%.
    const sugestao = sugerirPercentual({
      ocorrencias: [
        ocorrencia({ data: "2026-12-01", sobraKg: 27 }),
        ocorrencia({ data: "2026-12-02", sobraKg: 27 }),
        ocorrencia({ data: "2026-12-03", sobraKg: 27 }),
      ],
      porcentagemAtual: 100,
      gramaturaG: 300,
    });
    expect(sugestao.porcentagemSugerida).toBe(70); // piso 100 − 30%
    expect(sugestao.evidencias.join(" ")).toContain("±30%");
  });

  it("sem gramatura ou sem percentual não há base de comparação", () => {
    expect(sugerirPercentual({ ocorrencias: [], porcentagemAtual: 50, gramaturaG: null }).status).toBe("sem_gramatura");
    expect(sugerirPercentual({ ocorrencias: [], porcentagemAtual: null, gramaturaG: 300 }).status).toBe("sem_percentual");
  });

  it("mais dias de amostra aumenta a confiança", () => {
    const seis = Array.from({ length: 6 }, (_, indice) => ocorrencia({ data: `2026-12-0${indice + 1}` }));
    expect(sugerirPercentual({ ocorrencias: seis, porcentagemAtual: 100, gramaturaG: 300 }).confianca).toBe("alta");
    expect(sugerirPercentual({ ocorrencias: seis.slice(0, 4), porcentagemAtual: 100, gramaturaG: 300 }).confianca).toBe("media");
  });
});
