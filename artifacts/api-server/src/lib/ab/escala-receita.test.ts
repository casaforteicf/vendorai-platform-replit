import { describe, expect, it } from "vitest";
import {
  escalarReceita,
  fichaAptaParaCompra,
  pesoProntoNecessario,
  type ReceitaEscalavel,
} from "./escala-receita.js";

const arroz: ReceitaEscalavel = {
  id: "arroz",
  nome: "Arroz Branco",
  rendimentoPorcoes: 50,
  ingredientes: [
    { nome: "Arroz", unidade: "g", quantidadeTotal: 2000 },
    { nome: "Água", unidade: "ml", quantidadeTotal: 3000 },
    { nome: "Alho", unidade: "g", quantidadeTotal: 20 },
    { nome: "Óleo", unidade: "ml", quantidadeTotal: 100 },
  ],
};

describe("escala de receita — caso obrigatório do arroz", () => {
  it("50 → 150 porções multiplica por 3 sem alterar a proporção", () => {
    const resultado = escalarReceita(arroz, 150);
    const porNome = new Map(resultado.ingredientes.map((item) => [item.nome, item]));
    expect(porNome.get("Arroz")!.bruto).toBe(6000);
    expect(porNome.get("Água")!.bruto).toBe(9000);
    expect(porNome.get("Alho")!.bruto).toBe(60);
    expect(porNome.get("Óleo")!.bruto).toBe(300);
    expect(resultado.fatorEscala).toBe(3);
    expect(resultado.pendencias).toEqual([]);
  });

  it("capacidade do equipamento determina 3 lotes, não meio lote", () => {
    const resultado = escalarReceita(arroz, 150, {
      equipamento: { nome: "Forno combinado", porcoesPorLote: 50, minutosPorLote: 40 },
    });
    expect(resultado.equipamento.lotes).toBe(3);
    expect(resultado.equipamento.capacidadeOciosaPorcoes).toBe(0);
    expect(resultado.equipamento.minutosTotais).toBe(120);
  });

  it("capacidade menor gera lote adicional e ociosidade explícita", () => {
    const resultado = escalarReceita(arroz, 150, {
      equipamento: { nome: "Caldeirão", porcoesPorLote: 40 },
    });
    expect(resultado.equipamento.lotes).toBe(4);
    expect(resultado.equipamento.capacidadeOciosaPorcoes).toBe(10);
  });

  it("sem capacidade informada não inventa lotes", () => {
    const resultado = escalarReceita(arroz, 150, {
      equipamento: { nome: "Forno", porcoesPorLote: null },
    });
    expect(resultado.equipamento.lotes).toBeNull();
    expect(resultado.pendencias.join(" ")).toMatch(/capacidade/i);
  });
});

describe("escala de receita — fator de correção e unidades", () => {
  it("aplica o FC uma vez quando a quantidade é líquida", () => {
    const receita: ReceitaEscalavel = {
      id: "carne",
      nome: "Carne",
      rendimentoPorcoes: 10,
      ingredientes: [{ nome: "Acém", unidade: "g", quantidadeTotal: 1000, fatorCorrecao: 1.2 }],
    };
    const resultado = escalarReceita(receita, 20);
    expect(resultado.ingredientes[0]!.liquido).toBe(2000);
    expect(resultado.ingredientes[0]!.bruto).toBe(2400);
    expect(resultado.ingredientes[0]!.fatorCorrecaoAplicado).toBe(1.2);
  });

  it("não aplica o FC de novo quando a quantidade já é bruta", () => {
    const receita: ReceitaEscalavel = {
      id: "carne-bruta",
      nome: "Carne bruta",
      rendimentoPorcoes: 10,
      ingredientes: [{ nome: "Acém", unidade: "g", quantidadeTotal: 1200, fatorCorrecao: 1.2, baseCalculo: "bruto" }],
    };
    const resultado = escalarReceita(receita, 10);
    expect(resultado.ingredientes[0]!.bruto).toBe(1200);
    expect(resultado.ingredientes[0]!.fatorCorrecaoAplicado).toBe(1);
  });

  it("recusa unidade fora de g/ml/un em vez de somar errado", () => {
    const receita: ReceitaEscalavel = {
      id: "x",
      nome: "X",
      rendimentoPorcoes: 2,
      ingredientes: [
        { nome: "Sal", unidade: "kg" as never, quantidadeTotal: 1 },
        { nome: "Pimenta", unidade: "g", quantidadeTotal: 0 },
      ],
    };
    const resultado = escalarReceita(receita, 4);
    expect(resultado.ingredientes).toHaveLength(0);
    expect(resultado.pendencias).toHaveLength(2);
    expect(fichaAptaParaCompra(resultado).apta).toBe(false);
  });

  it("consolida o mesmo insumo vindo de sub-receita sem duplicar", () => {
    const molho: ReceitaEscalavel = {
      id: "molho",
      nome: "Molho",
      rendimentoPorcoes: 10,
      ingredientes: [
        { nome: "Tomate", unidade: "g", quantidadeTotal: 500 },
        { nome: "Sal", unidade: "g", quantidadeTotal: 10 },
      ],
    };
    const prato: ReceitaEscalavel = {
      id: "prato",
      nome: "Prato",
      rendimentoPorcoes: 10,
      ingredientes: [
        { nome: "Tomate", unidade: "g", quantidadeTotal: 300 },
        { nome: "Molho", unidade: "un", quantidadeTotal: 5, subReceitaId: "molho" },
      ],
    };
    const resultado = escalarReceita(prato, 20, { subReceitas: new Map([["molho", molho]]) });
    const tomate = resultado.ingredientes.find((item) => item.nome === "Tomate")!;
    // 300 g × 2 (prato) + 5 porções de molho × 2 (sub) × 50 g/porção = 600 + 500
    expect(tomate.bruto).toBe(1100);
    expect(tomate.origem).toEqual(["Prato", "Molho"]);
  });

  it("bloqueia referência circular entre receitas", () => {
    const a: ReceitaEscalavel = {
      id: "a", nome: "A", rendimentoPorcoes: 10,
      ingredientes: [{ nome: "B", unidade: "un", quantidadeTotal: 1, subReceitaId: "b" }],
    };
    const b: ReceitaEscalavel = {
      id: "b", nome: "B", rendimentoPorcoes: 10,
      ingredientes: [{ nome: "A", unidade: "un", quantidadeTotal: 1, subReceitaId: "a" }],
    };
    expect(() => escalarReceita(a, 10, { subReceitas: new Map([["a", a], ["b", b]]) }))
      .toThrow(/circular/i);
  });

  it("converte porções × gramatura em peso pronto", () => {
    expect(pesoProntoNecessario(193, 300)).toBe(57900);
  });
});
