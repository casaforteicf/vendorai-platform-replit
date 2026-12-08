import { describe, expect, it } from "vitest";
import {
  calcularNecessidadesDe,
  type DadosNecessidade,
} from "./necessidade-cardapio.js";

/**
 * Testes da regra de necessidade por ocorrência.
 *
 * O caso central é o do briefing: incluir a ceia de 24/12 e o almoço de 25/12
 * **sem** o café da manhã dos dois dias. Antes a seleção era um intervalo de
 * datas e o café entrava de qualquer forma.
 */

type Linha<T extends keyof DadosNecessidade> = DadosNecessidade[T][number];

function menu(dados: { id: string; data: string; servico: string; nome?: string }): Linha<"menus"> {
  return {
    id: dados.id,
    tenantId: "t1",
    data: dados.data,
    servico: dados.servico,
    nome: dados.nome ?? dados.id,
    ativo: true,
  } as unknown as Linha<"menus">;
}

function previsao(dados: { data: string; servico: string; ocupacao: number; equivalentes?: number }): Linha<"previsoes"> {
  return {
    tenantId: "t1",
    data: dados.data,
    servico: dados.servico,
    ocupacao: dados.ocupacao,
    adultosEquivalentes: dados.equivalentes ?? null,
  } as unknown as Linha<"previsoes">;
}

function itemCardapio(cardapioId: string, fichaId: string, porcoesPorPax: number): Linha<"itens"> {
  return { tenantId: "t1", cardapioId, fichaId, porcoesPorPax: String(porcoesPorPax) } as unknown as Linha<"itens">;
}

function ficha(id: string): Linha<"fichas"> {
  return { id, tenantId: "t1", nome: id } as unknown as Linha<"fichas">;
}

function insumoFicha(dados: {
  fichaId: string;
  insumoId: string | null;
  insumoNome: string;
  quantidadePorPorcao: number;
  unidadeBase?: string;
  fatorCorrecao?: number;
}): Linha<"insumos"> {
  return {
    tenantId: "t1",
    fichaId: dados.fichaId,
    insumoId: dados.insumoId,
    insumoNome: dados.insumoNome,
    quantidadePorPorcao: String(dados.quantidadePorPorcao),
    unidadeBase: dados.unidadeBase ?? "g",
    fatorCorrecao: String(dados.fatorCorrecao ?? 1),
  } as unknown as Linha<"insumos">;
}

function saldo(insumoId: string, quantidade: number): Linha<"saldos"> {
  return { tenantId: "t1", insumoId, quantidade: String(quantidade) } as unknown as Linha<"saldos">;
}

/** Dois dias, três serviços: café (24 e 25), ceia (24) e almoço (25). */
function cenario(): DadosNecessidade {
  return {
    menus: [
      menu({ id: "m-cafe-24", data: "2026-12-24", servico: "cafe_manha" }),
      menu({ id: "m-ceia-24", data: "2026-12-24", servico: "jantar" }),
      menu({ id: "m-cafe-25", data: "2026-12-25", servico: "cafe_manha" }),
      menu({ id: "m-almoco-25", data: "2026-12-25", servico: "almoco" }),
    ],
    previsoes: [
      previsao({ data: "2026-12-24", servico: "cafe_manha", ocupacao: 100 }),
      previsao({ data: "2026-12-24", servico: "jantar", ocupacao: 80 }),
      previsao({ data: "2026-12-25", servico: "cafe_manha", ocupacao: 90 }),
      previsao({ data: "2026-12-25", servico: "almoco", ocupacao: 120 }),
    ],
    itens: [
      itemCardapio("m-cafe-24", "f-pao", 1),
      itemCardapio("m-ceia-24", "f-ave", 1),
      itemCardapio("m-cafe-25", "f-pao", 1),
      itemCardapio("m-almoco-25", "f-ave", 1),
    ],
    fichas: [ficha("f-pao"), ficha("f-ave")],
    insumos: [
      insumoFicha({ fichaId: "f-pao", insumoId: "i-pao", insumoNome: "Pão", quantidadePorPorcao: 60 }),
      insumoFicha({ fichaId: "f-ave", insumoId: "i-ave", insumoNome: "Ave", quantidadePorPorcao: 200, fatorCorrecao: 1.2 }),
    ],
    saldos: [saldo("i-ave", 5_000)],
  };
}

describe("calcularNecessidadesDe — seleção por ocorrência", () => {
  it("considera somente as ocorrências escolhidas (ceia 24 + almoço 25, sem café)", () => {
    const resultado = calcularNecessidadesDe(cenario(), {
      ocorrencias: [
        { data: "2026-12-24", servico: "jantar" },
        { data: "2026-12-25", servico: "almoco" },
      ],
    });

    expect(resultado.dias.map((dia) => `${dia.data}|${dia.servico}`)).toEqual([
      "2026-12-24|jantar",
      "2026-12-25|almoco",
    ]);
    // O café não entra: nenhum insumo exclusivo dele (Pão) aparece.
    expect(resultado.necessidades.map((item) => item.insumoNome)).toEqual(["Ave"]);
  });

  it("soma o mesmo insumo de ocorrências diferentes", () => {
    const resultado = calcularNecessidadesDe(cenario(), {
      ocorrencias: [
        { data: "2026-12-24", servico: "jantar" },
        { data: "2026-12-25", servico: "almoco" },
      ],
    });

    // Ceia: 200 g × 1,2 × 80 = 19.200 g. Almoço: 200 g × 1,2 × 120 = 28.800 g.
    const ave = resultado.necessidades.find((linha) => linha.insumoNome === "Ave");
    expect(ave?.necessario).toBeCloseTo(48_000, 3);
  });

  it("desconta o estoque e nunca devolve compra negativa", () => {
    const resultado = calcularNecessidadesDe(cenario(), {
      ocorrencias: [{ data: "2026-12-24", servico: "jantar" }],
    });

    const ave = resultado.necessidades.find((linha) => linha.insumoNome === "Ave");
    expect(ave?.disponivel).toBeCloseTo(5_000, 3);
    expect(ave?.comprar).toBeCloseTo(14_200, 3);
  });

  it("sem seleção, considera todos os cardápios do intervalo", () => {
    const resultado = calcularNecessidadesDe(cenario(), {
      dataInicio: "2026-12-24",
      dataFim: "2026-12-25",
    });

    expect(resultado.dias).toHaveLength(4);
    expect(resultado.necessidades.map((item) => item.insumoNome).sort()).toEqual(["Ave", "Pão"]);
  });

  it("avisa quando nenhuma ocorrência selecionada tem cardápio", () => {
    const resultado = calcularNecessidadesDe(cenario(), {
      ocorrencias: [{ data: "2026-12-31", servico: "jantar" }],
    });

    expect(resultado.necessidades).toEqual([]);
    expect(resultado.avisos).toContain(
      "Nenhuma das ocorrências selecionadas tem cardápio e previsão confirmada.",
    );
  });

  it("conta cardápio sem previsão e item sem ficha como pendência, sem inventar número", () => {
    const dados = cenario();
    dados.menus.push(menu({ id: "m-jantar-25", data: "2026-12-25", servico: "jantar" }));
    dados.itens.push(itemCardapio("m-jantar-25", "f-inexistente", 1));
    // Previsão do jantar existe; é a ficha que falta.
    dados.previsoes.push(previsao({ data: "2026-12-25", servico: "jantar", ocupacao: 50 }));
    // Cardápio de 26/12 sem previsão nenhuma.
    dados.menus.push(menu({ id: "m-almoco-26", data: "2026-12-26", servico: "almoco" }));

    const resultado = calcularNecessidadesDe(dados, {
      dataInicio: "2026-12-24",
      dataFim: "2026-12-26",
    });

    expect(resultado.avisos.some((aviso) => aviso.includes("sem previsão de público"))).toBe(true);
    expect(resultado.avisos.some((aviso) => aviso.includes("sem ficha técnica"))).toBe(true);
  });

  it("avisa item sem porção por hóspede válida", () => {
    const dados = cenario();
    dados.itens.push(itemCardapio("m-ceia-24", "f-ave", 0));

    const resultado = calcularNecessidadesDe(dados, {
      dataInicio: "2026-12-24",
      dataFim: "2026-12-24",
    });

    expect(resultado.avisos.some((aviso) => aviso.includes("sem porções por hóspede"))).toBe(true);
  });
});
