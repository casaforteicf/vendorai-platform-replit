import { describe, expect, it } from "vitest";
import { custoExtras, dimensionarEquipe, indicadoresProdutividade } from "./equipe.js";

describe("dimensionamento de equipe", () => {
  it("usa produtividade diferente por função", () => {
    const resultado = dimensionarEquipe({
      refeicoes: 300,
      funcoes: [
        { funcao: "Cozinheiro", refeicoesPorHora: 50, horasDisponiveis: 8, profissionaisDisponiveis: 1, custoHora: 30 },
        { funcao: "Auxiliar de copa", refeicoesPorHora: 150, horasDisponiveis: 8, profissionaisDisponiveis: 0, custoHora: 20 },
      ],
    });
    expect(resultado.porFuncao[0]!.profissionaisNecessarios).toBe(1);
    expect(resultado.porFuncao[1]!.profissionaisNecessarios).toBe(1);
    expect(resultado.deficitTotal).toBe(1);
    expect(resultado.custoPrevisto).toBe(400);
  });

  it("complexidade do cardápio aumenta horas necessárias", () => {
    const simples = dimensionarEquipe({ refeicoes: 300, funcoes: [{ funcao: "Cozinheiro", refeicoesPorHora: 50, horasDisponiveis: 8, profissionaisDisponiveis: 1 }] });
    const complexo = dimensionarEquipe({ refeicoes: 300, funcoes: [{ funcao: "Cozinheiro", refeicoesPorHora: 50, horasDisponiveis: 8, profissionaisDisponiveis: 1 }], fatorComplexidade: 1.5 });
    expect(complexo.porFuncao[0]!.horasNecessarias).toBe(9);
    expect(complexo.porFuncao[0]!.deficit).toBe(1);
    expect(simples.porFuncao[0]!.deficit).toBe(0);
  });

  it("não inventa custo quando a função não tem valor/hora", () => {
    const resultado = dimensionarEquipe({
      refeicoes: 100,
      funcoes: [{ funcao: "Cozinheiro", refeicoesPorHora: 50, horasDisponiveis: 8, profissionaisDisponiveis: 1 }],
    });
    expect(resultado.custoPrevisto).toBeNull();
    expect(resultado.pendencias.join(" ")).toMatch(/sem custo\/hora/);
  });
});

describe("custo de extras", () => {
  const valores = [
    { tipoDia: "util" as const, valor: 150, base: "dia" as const },
    { tipoDia: "sabado" as const, valor: 200, base: "dia" as const },
    { tipoDia: "domingo" as const, valor: 250, base: "dia" as const },
    { tipoDia: "feriado" as const, valor: 320, base: "dia" as const },
  ];

  it("aplica valor diferente por tipo de dia", () => {
    const custo = custoExtras({
      convocacoes: [
        { tipoDia: "util", quantidade: 2 },
        { tipoDia: "sabado", quantidade: 1 },
        { tipoDia: "domingo", quantidade: 1 },
        { tipoDia: "feriado", quantidade: 1 },
      ],
      valores,
    });
    expect(custo.custo).toBe(1070);
    expect(custo.pendencias).toEqual([]);
  });

  it("não usa valor de dia útil para domingo não cadastrado", () => {
    const custo = custoExtras({
      convocacoes: [{ tipoDia: "domingo", quantidade: 1 }],
      valores: [{ tipoDia: "util", valor: 150, base: "dia" }],
    });
    expect(custo.custo).toBe(0);
    expect(custo.pendencias.join(" ")).toMatch(/domingo/);
  });

  it("calcula por hora quando é a única base cadastrada", () => {
    const custo = custoExtras({
      convocacoes: [{ tipoDia: "util", quantidade: 1, horas: 6 }],
      valores: [{ tipoDia: "util", valor: 25, base: "hora" }],
    });
    expect(custo.custo).toBe(150);
  });
});

describe("produtividade", () => {
  it("calcula atendimentos por hora e custo por atendimento", () => {
    expect(indicadoresProdutividade({ atendimentos: 900, horasTrabalhadas: 120, custoMaoDeObra: 3600 }))
      .toEqual({ atendimentosPorHora: 7.5, custoPorAtendimento: 4 });
  });

  it("devolve nulo quando não há denominador", () => {
    expect(indicadoresProdutividade({ atendimentos: 0, horasTrabalhadas: 0, custoMaoDeObra: 0 }))
      .toEqual({ atendimentosPorHora: null, custoPorAtendimento: null });
  });
});
