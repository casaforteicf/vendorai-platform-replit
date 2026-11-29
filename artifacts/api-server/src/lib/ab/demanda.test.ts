import { describe, expect, it } from "vitest";
import {
  calcularAdultosEquivalentes,
  calcularDemandaServico,
  consolidarDemandaPeriodo,
  type ParametrosServico,
} from "./demanda.js";

const parametrosBase: ParametrosServico = {
  servico: "almoco",
  adesao: 1,
  equivalenciaInfantil: 0.5,
  margemSeguranca: 0,
};

describe("motor de demanda — equivalência infantil", () => {
  it("mantém pessoas reais separadas da base de produção", () => {
    const resultado = calcularAdultosEquivalentes({ adultos: 177, criancas: 32 }, 0.5);
    expect(resultado.pessoas).toBe(209);
    expect(resultado.adultosEquivalentes).toBe(193);
  });

  it("não reduz atendimento quando a equivalência é menor", () => {
    const demanda = calcularDemandaServico({ adultos: 100, criancas: 20 }, {
      ...parametrosBase,
      equivalenciaInfantil: 0.3,
    });
    expect(demanda.pessoas).toBe(120);
    expect(demanda.adultosEquivalentes).toBe(106);
    expect(demanda.pessoasPrevistas).toBe(120);
    expect(demanda.equivalentesPrevistos).toBe(106);
  });

  it("aplica adesão e margem somente na demanda prevista", () => {
    const demanda = calcularDemandaServico({ adultos: 100, criancas: 0, funcionarios: 10 }, {
      servico: "jantar",
      adesao: 0.9,
      equivalenciaInfantil: 0.5,
      margemSeguranca: 0.1,
    });
    expect(demanda.pessoas).toBe(100);
    expect(demanda.pessoasPrevistas).toBe(108.9);
    expect(demanda.equivalentesPrevistos).toBe(108.9);
  });

  it("soma visitantes do dia às pessoas e à base de produção", () => {
    const demanda = calcularDemandaServico({ adultos: 10, criancas: 4, visitantes: 3 }, parametrosBase);
    expect(demanda.pessoas).toBe(17);
    expect(demanda.adultosEquivalentes).toBe(15); // 10 + 4×0,5 + 3
    expect(demanda.pessoasPrevistas).toBe(17);
    expect(demanda.equivalentesPrevistos).toBe(15);
  });

  it("não presume adesão nem equivalência ausentes", () => {
    const demanda = calcularDemandaServico({ adultos: 50, criancas: 10 }, {
      servico: "cafe_manha",
      adesao: null,
      equivalenciaInfantil: null,
      margemSeguranca: null,
    });
    expect(demanda.pessoasPrevistas).toBeNull();
    expect(demanda.equivalentesPrevistos).toBeNull();
    expect(demanda.adultosEquivalentes).toBe(50); // não soma crianças sem fator
    expect(demanda.pendencias).toHaveLength(2);
  });

  it("distingue dia sem dado de dia com zero confirmado", () => {
    const consolidado = consolidarDemandaPeriodo(
      [
        { data: "2026-11-28", ocupacao: { adultos: 88, criancas: 24 } },
        { data: "2026-11-29", ocupacao: null },
        { data: "2026-11-30", ocupacao: { adultos: 0, criancas: 0 } },
      ],
      parametrosBase,
    );
    expect(consolidado.diasSemDados).toEqual(["2026-11-29"]);
    expect(consolidado.dias[2]!.demanda!.pessoasPrevistas).toBe(0);
    // demandaConfirmada soma PESSOAS previstas (88 + 24); a base de produção é 100.
    expect(consolidado.demandaConfirmada).toBe(112);
    expect(consolidado.baseProducao).toBe(100);
  });

  it("recusa percentuais fora de 0..1", () => {
    expect(() => calcularDemandaServico({ adultos: 10, criancas: 0 }, {
      ...parametrosBase,
      adesao: 1.2,
    })).toThrow(/adesão/);
  });
});
