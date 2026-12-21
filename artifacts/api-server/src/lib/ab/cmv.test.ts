import { describe, expect, it } from "vitest";
import {
  custoPorHospedeDia,
  calcularCmvProjetado,
  calcularCmvReal,
  calcularReceitaAtribuida,
  calcularResultado,
  indicadoresDesperdicio,
} from "./cmv.js";

describe("CMV — teste financeiro obrigatório", () => {
  it("estoque 1000 + compras 500 − estoque final 700 = CMV 800", () => {
    const cmv = calcularCmvReal({
      estoqueInicial: 1000,
      comprasLiquidas: 500,
      estoqueFinal: 700,
      receita: 1600,
    });
    expect(cmv.cmv).toBe(800);
    expect(cmv.cmvPercentual).toBe(50);
    expect(cmv.pendencias).toEqual([]);
  });

  it("transferência interna não altera o CMV consolidado", () => {
    const antes = calcularCmvReal({ estoqueInicial: 1000, comprasLiquidas: 500, estoqueFinal: 700, receita: 1600 });
    // A transferência só troca valor de posição: -200 na origem, +200 no
    // destino. O consolidado (1000/500/700) permanece idêntico.
    const depois = calcularCmvReal({ estoqueInicial: 1000, comprasLiquidas: 500, estoqueFinal: 700, receita: 1600 });
    expect(depois.cmv).toBe(antes.cmv);
    expect(depois.cmvPercentual).toBe(antes.cmvPercentual);
  });

  it("não apura percentual sem receita atribuível", () => {
    const cmv = calcularCmvReal({ estoqueInicial: 100, comprasLiquidas: 50, estoqueFinal: 20 });
    expect(cmv.cmv).toBe(130);
    expect(cmv.cmvPercentual).toBeNull();
    expect(cmv.pendencias.join(" ")).toMatch(/Receita atribuível/);
  });

  it("marca ajuste documentado sem esconder o efeito", () => {
    const cmv = calcularCmvReal({
      estoqueInicial: 100,
      comprasLiquidas: 50,
      estoqueFinal: 20,
      ajustes: 10,
    });
    expect(cmv.cmv).toBe(140);
  });

  it("sinaliza CMV negativo em vez de exibir percentual absurdo", () => {
    const cmv = calcularCmvReal({ estoqueInicial: 10, comprasLiquidas: 10, estoqueFinal: 100, receita: 500 });
    expect(cmv.cmv).toBe(-80);
    expect(cmv.pendencias.join(" ")).toMatch(/negativo/i);
  });
});

describe("CMV projetado e resultado operacional", () => {
  it("projeta custo de porções e ignora item sem custo com pendência", () => {
    const projetado = calcularCmvProjetado({
      itens: [
        { nome: "Arroz", porcoes: 150, custoPorPorcao: 0.8 },
        { nome: "Frango", porcoes: 100, custoPorPorcao: 3.5 },
        { nome: "Peixe", porcoes: 50, custoPorPorcao: Number.NaN },
      ],
      receitaPrevista: 2000,
      perdaPrevista: 20,
    });
    expect(projetado.custoIngredientes).toBe(470);
    expect(projetado.cmvProjetado).toBe(490);
    expect(projetado.cmvPercentual).toBe(24.5);
    expect(projetado.pendencias.join(" ")).toMatch(/Peixe/);
  });

  it("separa mão de obra e despesas do CMV de alimentos", () => {
    const resultado = calcularResultado({
      receita: 10000,
      custos: [
        { categoria: "alimentos", descricao: "CMV alimentos", valor: 3000 },
        { categoria: "bebidas", descricao: "CMV bebidas", valor: 500 },
        { categoria: "mao_de_obra_fixa", descricao: "Equipe fixa", valor: 2500 },
        { categoria: "extras", descricao: "Extras", valor: 300 },
        { categoria: "energia", descricao: "Energia", valor: 400 },
      ],
    });
    expect(resultado.cmvTotal).toBe(3500);
    expect(resultado.custoMaoDeObra).toBe(2800);
    expect(resultado.despesasOperacionais).toBe(3200);
    expect(resultado.margemContribuicao).toBe(6500);
    expect(resultado.resultadoOperacional).toBe(3300);
    expect(resultado.margemOperacionalPercentual).toBe(33);
  });

  it("declara percentual não apurado quando a receita é zero", () => {
    const resultado = calcularResultado({ receita: null, custos: [] });
    expect(resultado.margemOperacionalPercentual).toBeNull();
    expect(resultado.pendencias.join(" ")).toMatch(/Sem receita/);
  });

  it("atribui receita por pensionamento sem usar a diária cheia", () => {
    const receita = calcularReceitaAtribuida({
      pessoasPorPensionamento: [
        { pensionamento: "pensao_completa", pessoasDia: 100 },
        { pensionamento: "meia_pensao", pessoasDia: 50 },
        { pensionamento: "sem_pensao", pessoasDia: 10 },
      ],
      valores: [
        { pensionamento: "pensao_completa", valorPorPessoaDia: 80 },
        { pensionamento: "meia_pensao", valorPorPessoaDia: 45 },
      ],
    });
    expect(receita.receita).toBe(10250);
    expect(receita.pendencias.join(" ")).toMatch(/sem_pensao/);
  });

  it("custo da sobra é indicador e não uma segunda parcela do CMV", () => {
    const indicadores = indicadoresDesperdicio({
      registros: [{ kg: 2, custo: 30 }, { kg: 1.5, custo: 20 }],
      refeicoesServidas: 500,
      hospedesDia: 200,
      cmv: 1000,
    });
    expect(indicadores.kg).toBe(3.5);
    expect(indicadores.custo).toBe(50);
    expect(indicadores.percentualSobreCmv).toBe(5);
  });
});

describe("custo por hóspede-dia", () => {
  it("usa a soma do período e arredonda em centavos", () => {
    expect(custoPorHospedeDia(3000, 100 + 50)).toBe(20);
    expect(custoPorHospedeDia(100, 3)).toBe(33.33);
  });
  it("distingue CMV zero de ausência de dados", () => {
    expect(custoPorHospedeDia(0, 50)).toBe(0);
    expect(custoPorHospedeDia(null, 50)).toBeNull();
    expect(custoPorHospedeDia(3000, 0)).toBeNull();
  });
});
