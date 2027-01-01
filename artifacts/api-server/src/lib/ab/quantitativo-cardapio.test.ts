import { describe, expect, it } from "vitest";
import {
  calcularQuantitativo,
  diaSemanaISO,
  entradaDemandaDoServico,
  grupoDoItem,
  type ItemModeloQuantitativo,
} from "./quantitativo-cardapio.js";

function item(parcial: Partial<ItemModeloQuantitativo> & Pick<ItemModeloQuantitativo, "id">): ItemModeloQuantitativo {
  return {
    secao: "buffet",
    posicao: "1",
    tipo: "Gado",
    diaSemana: 1,
    item: "Parmegiana",
    porcentagem: null,
    quantidadePorPax: null,
    medida: null,
    ativo: true,
    ...parcial,
  };
}

describe("quantitativo do cardápio — rateio por gramatura", () => {
  it("300 g de proteína por adulto equivalente, divididos por percentual", () => {
    const resultado = calcularQuantitativo({
      itens: [
        item({ id: "a", posicao: "1", porcentagem: 60, item: "Bife" }),
        item({ id: "b", posicao: "3", tipo: "Frango", porcentagem: 40, item: "Frango" }),
      ],
      diaSemana: 1,
      paxHospedes: 100,
      paxRefeitorio: 0,
    });

    // 100 pax × 300 g = 30.000 g de proteína
    expect(resultado.grupos.find((grupo) => grupo.grupo === "proteina")?.totalG).toBe(30000);
    expect(resultado.itens.find((linha) => linha.matrizItemId === "a")?.quantidadeG).toBe(18000);
    expect(resultado.itens.find((linha) => linha.matrizItemId === "b")?.quantidadeG).toBe(12000);
    expect(resultado.avisos).toEqual([]);
  });

  it("aceita `numeric` vindo do banco como string (senão o grupo vira NaN)", () => {
    const resultado = calcularQuantitativo({
      itens: [
        item({ id: "a", posicao: "1", porcentagem: "60.0000" as unknown as number }),
        item({ id: "b", posicao: "3", porcentagem: "40.0000" as unknown as number }),
      ],
      diaSemana: 1,
      paxHospedes: 100,
      paxRefeitorio: 0,
    });
    expect(resultado.grupos[0]?.percentualTotal).toBe(100);
    expect(resultado.itens.find((linha) => linha.matrizItemId === "a")?.quantidadeG).toBe(18000);
  });

  it("avisa quando o grupo não fecha 100% e NÃO corrige sozinho", () => {
    const resultado = calcularQuantitativo({
      itens: [
        item({ id: "a", posicao: "1", porcentagem: 100 }),
        item({ id: "b", posicao: "3", porcentagem: 47 }),
      ],
      diaSemana: 1,
      paxHospedes: 100,
      paxRefeitorio: 0,
    });

    expect(resultado.grupos[0]?.percentualTotal).toBe(147);
    expect(resultado.avisos.join(" ")).toContain("147%");
    expect(resultado.itens.find((linha) => linha.matrizItemId === "b")?.quantidadeG).toBe(14100);
  });

  it("item sem percentual fica pendente, com quantidade zero", () => {
    const resultado = calcularQuantitativo({
      itens: [item({ id: "a", porcentagem: 100 }), item({ id: "b", posicao: "2", porcentagem: null })],
      diaSemana: 1,
      paxHospedes: 10,
      paxRefeitorio: 0,
    });
    const semPercentual = resultado.itens.find((linha) => linha.matrizItemId === "b");
    expect(semPercentual?.quantidadeG).toBe(0);
    expect(semPercentual?.pendencias.length).toBeGreaterThan(0);
  });

  it("refeitório usa o pax de colaboradores, não o de hóspedes", () => {
    const resultado = calcularQuantitativo({
      itens: [
        item({ id: "r1", secao: "refeitorio", posicao: "1", tipo: "PROTEÍNA", porcentagem: 100, item: "Sobrecoxa" }),
      ],
      diaSemana: 1,
      paxHospedes: 500,
      paxRefeitorio: 50,
    });
    expect(resultado.itens[0]?.quantidadeG).toBe(7500); // 50 × 150 g
  });

  it("churrasco sem gramatura não inventa número", () => {
    const resultado = calcularQuantitativo({
      itens: [item({ id: "c1", secao: "churrasco", posicao: null, diaSemana: null, tipo: "Churrasco", item: "Picanha" })],
      diaSemana: 1,
      paxHospedes: 100,
      paxRefeitorio: 0,
    });
    expect(resultado.itens[0]?.quantidadeG).toBeNull();
    expect(resultado.itens[0]?.pendencias[0]).toContain("sem gramatura");
  });
});

describe("quantitativo — porção por hóspede (confeitaria)", () => {
  it("0,6 pão de queijo por pessoa não entra no rateio de gramatura", () => {
    const resultado = calcularQuantitativo({
      itens: [
        item({
          id: "p1",
          secao: "buffet",
          posicao: "1",
          tipo: "ESTUFA",
          porcentagem: null,
          quantidadePorPax: 0.6,
          medida: "unidade",
          item: "Pão de queijo",
        }),
      ],
      diaSemana: 1,
      paxHospedes: 100,
      paxRefeitorio: 0,
    });
    const linha = resultado.itens[0]!;
    expect(linha.grupo).toBe("porcao_por_pax");
    expect(linha.quantidade).toBe(60);
    expect(linha.medida).toBe("unidade");
    expect(linha.quantidadeG).toBeNull();
    expect(resultado.grupos).toEqual([]);
  });
});

describe("quantitativo — item comprado de fornecedor", () => {
  it("comprado usa a porção por hóspede e fica fora do rateio de gramatura", () => {
    const resultado = calcularQuantitativo({
      itens: [
        item({ id: "proteina", posicao: "1", porcentagem: 100, item: "Bife" }),
        item({
          id: "chips",
          posicao: "2",
          tipo: "ESTUFA",
          comprado: true,
          quantidadePorPax: 2,
          medida: "unidade",
          item: "Chips",
        }),
      ],
      diaSemana: 1,
      paxHospedes: 100,
      paxRefeitorio: 0,
    });

    const comprado = resultado.itens.find((linha) => linha.matrizItemId === "chips")!;
    expect(comprado.grupo).toBe("comprado");
    expect(comprado.quantidade).toBe(200); // 100 pax × 2 unidades
    expect(comprado.quantidadeG).toBeNull();
    expect(comprado.pendencias).toEqual([]);
    // A proteína continua sozinha no rateio: 100% e sem aviso de soma.
    expect(resultado.grupos.map((grupo) => grupo.grupo)).toEqual(["proteina"]);
    expect(resultado.grupos[0]?.percentualTotal).toBe(100);
    expect(resultado.avisos).toEqual([]);
  });

  it("comprado sem porção por hóspede fica pendente, não vira zero silencioso", () => {
    const resultado = calcularQuantitativo({
      itens: [item({ id: "coxinha", comprado: true, quantidadePorPax: null, medida: "unidade", item: "Coxinha" })],
      diaSemana: 1,
      paxHospedes: 50,
      paxRefeitorio: 0,
    });
    const linha = resultado.itens[0]!;
    expect(linha.quantidade).toBe(0);
    expect(linha.quantidadeG).toBeNull();
    expect(linha.pendencias[0]).toContain("Comprado de fornecedor");
  });

  it("comprado do refeitório usa o pax de colaboradores", () => {
    const resultado = calcularQuantitativo({
      itens: [item({ id: "suco", secao: "refeitorio", posicao: "9", comprado: true, quantidadePorPax: 1, medida: "litro", item: "Suco" })],
      diaSemana: 1,
      paxHospedes: 500,
      paxRefeitorio: 40,
    });
    expect(resultado.itens[0]?.quantidade).toBe(40); // 40 colaboradores × 1 L
    expect(resultado.itens[0]?.base).toBe(40);
    expect(resultado.itens[0]?.quantidadeG).toBeNull();
  });
});

describe("quantitativo — dia e ocupação", () => {
  it("só o dia pedido entra, mas churrasco e saladas valem para todos", () => {
    const resultado = calcularQuantitativo({
      itens: [
        item({ id: "seg", diaSemana: 1 }),
        item({ id: "ter", diaSemana: 2 }),
        item({ id: "salada", secao: "saladas", posicao: "1", diaSemana: null, tipo: "MAIONESE", porcentagem: 100 }),
      ],
      diaSemana: 1,
      paxHospedes: 10,
      paxRefeitorio: 0,
    });
    const ids = resultado.itens.map((linha) => linha.matrizItemId);
    expect(ids).toContain("seg");
    expect(ids).toContain("salada");
    expect(ids).not.toContain("ter");
  });

  it("sem ocupação não calcula e avisa em vez de produzir zero silencioso", () => {
    const resultado = calcularQuantitativo({
      itens: [item({ id: "a", porcentagem: 100 })],
      diaSemana: 1,
      paxHospedes: 0,
      paxRefeitorio: 0,
    });
    expect(resultado.avisos.join(" ")).toContain("Sem ocupação");
  });

  it("diaSemanaISO respeita segunda=1 e domingo=7", () => {
    expect(diaSemanaISO("2026-12-07")).toBe(1); // segunda
    expect(diaSemanaISO("2026-12-13")).toBe(7); // domingo
  });
});

describe("demanda por serviço", () => {
  it("refeitório vem de funcionários, almoço soma day use e passantes", () => {
    const ocupacao = { adultos: 100, criancas: 10, funcionarios: 40, dayUse: 5, passantes: 3, jantarExtra: 7 };
    expect(entradaDemandaDoServico(ocupacao, "refeitorio")).toEqual({ adultos: 0, criancas: 0, visitantes: 0, funcionarios: 40 });
    expect(entradaDemandaDoServico(ocupacao, "almoco")).toEqual({ adultos: 100, criancas: 10, criancas06:null, criancas712:null, visitantes: 8, funcionarios: 0 });
    expect(entradaDemandaDoServico(ocupacao, "jantar")?.visitantes).toBe(10);
  });

  it("sem ocupação devolve null em vez de zero", () => {
    expect(entradaDemandaDoServico(undefined, "almoco")).toBeNull();
    expect(entradaDemandaDoServico({ funcionarios: null }, "refeitorio")).toBeNull();
    expect(entradaDemandaDoServico({ adultos: 73, criancas: 22 }, "refeitorio")).toBeNull();
    expect(entradaDemandaDoServico({ adultos: 73, criancas: 22 }, "evento")).toBeNull();
    expect(entradaDemandaDoServico({ adultos: 73, criancas: 22, eventos: 12 }, "evento")).toEqual({ adultos: 0, criancas: 0, visitantes: 12, funcionarios: 0 });
    expect(entradaDemandaDoServico({ adultos: 73, criancas: 22, funcionarios: 50 }, "lanche_tarde")).toMatchObject({ adultos: 73, criancas: 22, funcionarios: 0 });
  });
});

describe("grupo do item", () => {
  it("classificação explícita precede nome e posição", () => {
    expect(grupoDoItem({ secao: "buffet", posicao: "1", tipo: "Gado", quantidadePorPax: null })).toBe("proteina");
    expect(grupoDoItem({ secao: "buffet", posicao: "9", tipo: "Arroz", quantidadePorPax: null })).toBe("cereais");
    expect(grupoDoItem({ secao: "buffet", posicao: "1", tipo: "Acompanhamentos", item:"Arroz", quantidadePorPax: null })).toBe("acompanhamento");
    expect(grupoDoItem({ secao: "buffet", posicao: "20", tipo: "Especial", quantidadePorPax: null })).toBe("sem_gramatura");
    expect(grupoDoItem({ secao: "buffet", posicao: "20", tipo: "Cebola na chapa", quantidadePorPax: null })).toBe("hortalicas");
    expect(grupoDoItem({ secao: "refeitorio", posicao: "2", tipo: "ACOMPANHAMENTO 1", quantidadePorPax: null })).toBe("refeitorio_acompanhamento");
    expect(grupoDoItem({ secao: "refeitorio", posicao: "6", tipo: "SALADA 1", quantidadePorPax: null })).toBe("refeitorio_salada");
  });

  it("comprado vence posição e tipo: o item não é produzido", () => {
    expect(grupoDoItem({ secao: "buffet", posicao: "1", tipo: "Gado", quantidadePorPax: null, comprado: true })).toBe("comprado");
    expect(grupoDoItem({ secao: "buffet", posicao: "9", tipo: "Arroz", quantidadePorPax: 0.5, comprado: true })).toBe("comprado");
  });
});

it("referência 125 PAX e distribuição de acompanhamentos com 128% sem normalização",()=>{
  const calcular = (fatias:number[])=>calcularQuantitativo({
    diaSemana:1,paxHospedes:125,paxRefeitorio:0,
    itens:[item({id:"p",tipo:"Proteína",porcentagem:100}),
      item({id:"s",tipo:"Salada",secao:"saladas",porcentagem:100}),
      ...fatias.map((porcentagem,i)=>item({id:"a"+i,tipo:"Acompanhamento",posicao:"6",porcentagem}))]});
  const r=calcular([100]);
  expect(r.grupos.map(g=>g.totalG).sort((a,b)=>a-b)).toEqual([7500,18750,37500]);
  expect(r.grupos.reduce((n,g)=>n+g.totalG,0)).toBe(63750);
  const excesso=calcular([10,10,12,18,18,12,6,10,5,8,4,5,4,3,3]);
  expect(excesso.avisos.join(" ")).toContain("128%");
  expect(excesso.grupos.find(g=>g.grupo==="acompanhamento")?.percentualTotal).toBe(128);
});
