import { describe, expect, it } from "vitest";
import { gerarAlertas } from "./alertas.js";

describe("central de alertas", () => {
  it("classifica falta de estoque, vencimento e CMV acima da meta", () => {
    const alertas = gerarAlertas({
      hoje: "2026-11-28",
      estoque: [
        { insumoNome: "Arroz", disponivel: 0, minimo: 5000, unidade: "g" },
        { insumoNome: "Feijão", disponivel: 3000, minimo: 5000, unidade: "g" },
      ],
      vencimentos: [{ produtoNome: "Salmão", validade: "2026-11-29", diasParaVencer: 1 }],
      cmv: { real: 38.5, meta: 32 },
    });
    expect(alertas.filter((item) => item.chave.startsWith("estoque_")).length).toBe(2);
    expect(alertas.find((item) => item.chave.startsWith("vencendo"))!.gravidade).toBe("alto");
    expect(alertas.find((item) => item.chave === "cmv_acima_meta")!.gravidade).toBe("critico");
    expect(alertas[0]!.gravidade).toBe("critico"); // ordenado por gravidade
  });

  it("marca compra atrasada e equipamento sobrecarregado", () => {
    const alertas = gerarAlertas({
      hoje: "2026-11-28",
      comprasAtrasadas: [{ fornecedor: "Distribuidora X", dataPrevista: "2026-11-25", diasAtraso: 3 }],
      equipamentosSobrecarregados: [{ nome: "Forno combinado", ocupacaoPercentual: 110 }],
    });
    expect(alertas.find((item) => item.chave.startsWith("compra_atrasada"))!.gravidade).toBe("critico");
    expect(alertas.find((item) => item.chave.startsWith("equipamento"))!.gravidade).toBe("critico");
  });

  it("não alerta desperdício dentro da meta", () => {
    const alertas = gerarAlertas({
      hoje: "2026-11-28",
      desperdicio: { custo: 50, metaCusto: 60, kg: 3, metaKg: 5 },
    });
    expect(alertas).toEqual([]);
  });

  it("alerta cardápio sem ficha e divergência de produção", () => {
    const alertas = gerarAlertas({
      hoje: "2026-11-28",
      cardapiosSemFicha: [{ data: "2026-11-28", servico: "almoco" }],
      producaoAcimaDaNecessidade: [{ data: "2026-11-27", servico: "jantar", produzido: 150, necessario: 100 }],
    });
    expect(alertas.map((item) => item.chave)).toEqual([
      "cardapio_sem_ficha:2026-11-28:almoco",
      "producao_excessiva:2026-11-27:jantar",
    ]);
  });

  it("carrega origem, responsável, prazo e evidência em todo alerta", () => {
    const [alerta] = gerarAlertas({
      hoje: "2026-11-28",
      dadosInconsistentes: [{ descricao: "Ficha sem rendimento", origem: "fichas" }],
    });
    expect(alerta).toMatchObject({
      origem: "dados",
      responsavelSugerido: "Gerente de A&B",
      prazoDias: 3,
    });
    expect(alerta!.evidencias.origem).toBe("fichas");
  });
});
