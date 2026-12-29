import { describe, expect, it } from "vitest";
import { calcularNecessidade, type DadosNecessidade } from "./necessidade-planejamento.js";

/**
 * Motor único de necessidade.
 *
 * O caso central é o do briefing: incluir a ceia de 24/12 e o almoço de 25/12
 * **sem** o café da manhã — e, desde o AB-51, somando também os itens comprados
 * de fornecedor (que antes só o cálculo por intervalo somava).
 */

type Linha<T extends keyof DadosNecessidade> = NonNullable<DadosNecessidade[T]>[number];

const menu = (id: string, data: string, servico: string): Linha<"menus"> =>
  ({ id, tenantId: "t1", data, servico, nome: id, ativo: true }) as unknown as Linha<"menus">;

const previsao = (data: string, servico: string, ocupacao: number, equivalentes?: number): Linha<"previsoes"> =>
  ({ tenantId: "t1", data, servico, ocupacao, adultosEquivalentes: equivalentes ?? null }) as unknown as Linha<"previsoes">;

const itemCardapio = (cardapioId: string, fichaId: string, porcoesPorPax: number): Linha<"itens"> =>
  ({ tenantId: "t1", cardapioId, fichaId, porcoesPorPax: String(porcoesPorPax) }) as unknown as Linha<"itens">;

const ficha = (id: string): Linha<"fichas"> =>
  ({ id, tenantId: "t1", nome: id }) as unknown as Linha<"fichas">;

const insumoFicha = (
  fichaId: string,
  insumoId: string,
  insumoNome: string,
  quantidadePorPorcao: number,
  fatorCorrecao = 1,
): Linha<"insumos"> =>
  ({
    tenantId: "t1",
    fichaId,
    insumoId,
    insumoNome,
    quantidadePorPorcao: String(quantidadePorPorcao),
    unidadeBase: "g",
    fatorCorrecao: String(fatorCorrecao),
  }) as unknown as Linha<"insumos">;

const saldo = (insumoId: string, quantidade: number): Linha<"saldos"> =>
  ({ tenantId: "t1", insumoId, quantidade: String(quantidade) }) as unknown as Linha<"saldos">;

const matriz = (id: string, servico: string, minutosAtras: number): Linha<"matrizes"> =>
  ({
    id,
    tenantId: "t1",
    servico,
    status: "confirmada",
    finalidadeConfirmada: true,
    createdAt: new Date(Date.now() - minutosAtras * 60_000),
  }) as unknown as Linha<"matrizes">;

const comprado = (
  matrizId: string,
  item: string,
  quantidadePorPax: number,
  insumoId: string,
  medida = "un",
): Linha<"comprados"> =>
  ({
    tenantId: "t1",
    matrizId,
    comprado: true,
    ativo: true,
    item,
    quantidadePorPax: String(quantidadePorPax),
    medida,
    insumoId,
    diaSemana: null,
  }) as unknown as Linha<"comprados">;

const catalogoInsumo = (id: string, nome: string, unidade: string): Linha<"catalogo"> =>
  ({ id, tenantId: "t1", nome, unidade, catalogo: "restaurante" }) as unknown as Linha<"catalogo">;

function cenario(): DadosNecessidade {
  return {
    menus: [
      menu("m-cafe-24", "2026-12-24", "cafe_manha"),
      menu("m-ceia-24", "2026-12-24", "jantar"),
      menu("m-almoco-25", "2026-12-25", "almoco"),
    ],
    previsoes: [
      previsao("2026-12-24", "cafe_manha", 100),
      previsao("2026-12-24", "jantar", 80),
      previsao("2026-12-25", "almoco", 120),
    ],
    itens: [
      itemCardapio("m-cafe-24", "f-pao", 1),
      itemCardapio("m-ceia-24", "f-ave", 1),
      itemCardapio("m-almoco-25", "f-ave", 1),
    ],
    fichas: [ficha("f-pao"), ficha("f-ave")],
    insumos: [
      insumoFicha("f-pao", "i-trigo", "Trigo", 60),
      insumoFicha("f-ave", "i-ave", "Ave", 200, 1.2),
    ],
    saldos: [saldo("i-ave", 5_000)],
    matrizes: [matriz("mat-jantar", "jantar", 10), matriz("mat-almoco", "almoco", 20)],
    comprados: [
      comprado("mat-jantar", "Pão de queijo", 0.6, "i-pao"),
      comprado("mat-almoco", "Pão de queijo", 0.6, "i-pao"),
    ],
    catalogo: [
      catalogoInsumo("i-ave", "Ave", "g"),
      catalogoInsumo("i-trigo", "Trigo", "g"),
      catalogoInsumo("i-pao", "Pão de queijo", "un"),
    ],
  };
}

describe("calcularNecessidade — seleção por ocorrência", () => {
  it("inclui só as ocorrências escolhidas (ceia 24 + almoço 25, sem café)", () => {
    const resultado = calcularNecessidade(cenario(), {
      ocorrencias: [
        { data: "2026-12-24", servico: "jantar" },
        { data: "2026-12-25", servico: "almoco" },
      ],
    });

    expect(resultado.dias.map((dia) => `${dia.data}|${dia.servico}`)).toEqual([
      "2026-12-24|jantar",
      "2026-12-25|almoco",
    ]);
    // Trigo é exclusivo do café: não pode aparecer.
    expect(resultado.necessidades.some((linha) => linha.insumoNome === "Trigo")).toBe(false);
  });

  it("soma o mesmo insumo das duas ocorrências", () => {
    const resultado = calcularNecessidade(cenario(), {
      ocorrencias: [
        { data: "2026-12-24", servico: "jantar" },
        { data: "2026-12-25", servico: "almoco" },
      ],
    });

    // 200 g × 1,2 × 80 = 19.200; 200 g × 1,2 × 120 = 28.800
    const ave = resultado.necessidades.find((linha) => linha.insumoNome === "Ave");
    expect(ave?.necessario).toBeCloseTo(48_000, 3);
  });

  it("soma os itens comprados de fornecedor da seleção (AB-51)", () => {
    const resultado = calcularNecessidade(cenario(), {
      ocorrencias: [
        { data: "2026-12-24", servico: "jantar" },
        { data: "2026-12-25", servico: "almoco" },
      ],
    });

    // 0,6 un × 80 = 48; 0,6 un × 120 = 72 → 120 un
    const pao = resultado.necessidades.find((linha) => linha.insumoNome === "Pão de queijo");
    expect(pao?.necessario).toBeCloseTo(120, 3);
    expect(pao?.comprados).toBeCloseTo(120, 3);
  });

  it("não conta comprado de serviço fora da seleção", () => {
    const resultado = calcularNecessidade(cenario(), {
      ocorrencias: [{ data: "2026-12-24", servico: "jantar" }],
    });

    const pao = resultado.necessidades.find((linha) => linha.insumoNome === "Pão de queijo");
    expect(pao?.necessario).toBeCloseTo(48, 3);
  });

  it("desconta o estoque e nunca devolve compra negativa", () => {
    const resultado = calcularNecessidade(cenario(), {
      ocorrencias: [{ data: "2026-12-24", servico: "jantar" }],
    });

    const ave = resultado.necessidades.find((linha) => linha.insumoNome === "Ave");
    expect(ave?.disponivel).toBeCloseTo(5_000, 3);
    expect(ave?.comprar).toBeCloseTo(14_200, 3);
  });

  it("sem seleção, considera todos os cardápios (comportamento por intervalo)", () => {
    const resultado = calcularNecessidade(cenario(), {
      dataInicio: "2026-12-24",
      dataFim: "2026-12-25",
    });

    expect(resultado.dias).toHaveLength(3);
    expect(resultado.necessidades.map((linha) => linha.insumoNome).sort()).toEqual([
      "Ave",
      "Pão de queijo",
      "Trigo",
    ]);
  });

  it("avisa quando a seleção não tem cardápio/previsão", () => {
    const resultado = calcularNecessidade(cenario(), {
      ocorrencias: [{ data: "2026-12-31", servico: "jantar" }],
    });

    expect(resultado.necessidades).toEqual([]);
    expect(resultado.avisos).toContain(
      "Nenhuma das ocorrências selecionadas tem cardápio e previsão confirmada.",
    );
  });

  it("avisa comprado sem porção por hóspede em vez de contar zero", () => {
    const dados = cenario();
    dados.comprados = [comprado("mat-jantar", "Coxinha", 0, "i-pao")];

    const resultado = calcularNecessidade(dados, {
      ocorrencias: [{ data: "2026-12-24", servico: "jantar" }],
    });

    expect(resultado.avisos.some((aviso) => aviso.includes("sem porção por hóspede"))).toBe(true);
  });
});

it("aplica a participação do prato e converte gramas antes de descontar saldo em kg",()=>{
  const dados=cenario();
  dados.catalogo=[catalogoInsumo("i-ave","Ave","kg")];
  dados.saldos=[saldo("i-ave",5)];
  dados.itens=[{...itemCardapio("m-ceia-24","f-ave",1),categoria:"proteina",percentualRateio:"50"}];
  const ave=calcularNecessidade(dados).necessidades.find(i=>i.insumoId==="i-ave");
  expect(ave?.unidade).toBe("kg");
  expect(ave?.necessario).toBeCloseTo(9.6,3);
  expect(ave?.comprar).toBeCloseTo(4.6,3);
});

it("desconta uma retirada vinculada uma única vez e preserva o cálculo sem destino", () => {
  const dados = cenario();
  const retirada = {
    id: "r1", insumoId: "i-ave", status: "entregue", unidadeBase: "g",
    quantidadeBase: "3000", baixaAplicadaEm: new Date("2026-12-24T16:00:00Z"),
    dataServico: "2026-12-24", servicoDestino: "jantar",
  };
  const compra = () => calcularNecessidade(dados).necessidades.find(i => i.insumoId === "i-ave")?.comprar;
  const original = compra();
  expect(original).toBe(43000);
  dados.baixas = [{ ...retirada, dataServico: null, servicoDestino: null }];
  expect(compra()).toBe(original);
  dados.baixas.push(retirada, retirada);
  expect(compra()).toBe(40000);
});
