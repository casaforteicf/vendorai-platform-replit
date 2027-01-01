import { describe, expect, it } from "vitest";
import { redistribuirGrupo } from "./percentual-grupo.js";

const irmaos = (valores: number[]) => valores.map((porcentagem, indice) => ({ id: `i${indice}`, porcentagem }));

describe("redistribuição de percentual no grupo", () => {
  it("reduzir um prato devolve a diferença aos irmãos proporcionalmente", () => {
    // antes: 60 + 30 + 10 = 100. risoto cai para 56,79 → sobram 43,21
    const resultado = redistribuirGrupo({
      solicitados: [{ id: "risoto", porcentagem: 56.79 }],
      irmaos: irmaos([30, 10]),
    });
    expect(resultado.percentualTotal).toBe(100);
    expect(resultado.irmaos.map((item) => item.porcentagem)).toEqual([32.41, 10.8]);
  });

  it("aumentar um prato tira dos irmãos na proporção do que tinham", () => {
    // antes: 60 + 30 + 10 = 100. bife sobe para 70 → irmãos cedem 10
    const resultado = redistribuirGrupo({
      solicitados: [{ id: "bife", porcentagem: 70 }],
      irmaos: irmaos([30, 10]),
    });
    expect(resultado.percentualTotal).toBe(100);
    expect(resultado.irmaos.map((item) => item.porcentagem)).toEqual([22.5, 7.5]);
  });

  it("irmãos com fatias diferentes cedem proporcionalmente", () => {
    const resultado = redistribuirGrupo({
      solicitados: [{ id: "a", porcentagem: 40 }],
      irmaos: irmaos([10, 10, 20]),
    });
    expect(resultado.percentualTotal).toBe(100);
    expect(resultado.irmaos.map((item) => item.porcentagem)).toEqual([15, 15, 30]);
  });

  it("fecha exatamente 100,00% mesmo quando o arredondamento gera resíduo", () => {
    const resultado = redistribuirGrupo({
      solicitados: [{ id: "a", porcentagem: 33.33 }],
      irmaos: irmaos([33.33, 33.34]),
    });
    expect(resultado.percentualTotal).toBe(100);
    const soma = resultado.irmaos.reduce((total, item) => total + item.porcentagem, 0) + 33.33;
    expect(Math.round(soma * 100) / 100).toBe(100);
  });

  it("aprovar mais de 100% escala os aprovados para baixo e avisa", () => {
    const resultado = redistribuirGrupo({
      solicitados: [
        { id: "a", porcentagem: 80 },
        { id: "b", porcentagem: 80 },
      ],
      irmaos: [],
    });
    expect(resultado.percentualTotal).toBe(100);
    expect(resultado.solicitados.map((item) => item.porcentagem)).toEqual([50, 50]);
    expect(resultado.avisos.join(" ")).toContain("mais de 100%");
  });

  it("grupo de um prato só não inventa número: avisa e mantém", () => {
    const resultado = redistribuirGrupo({
      solicitados: [{ id: "arroz", porcentagem: 56.79 }],
      irmaos: [],
    });
    expect(resultado.solicitados[0]?.porcentagem).toBe(56.79);
    expect(resultado.percentualTotal).toBe(56.79);
    expect(resultado.avisos.join(" ")).toContain("um único prato");
  });

  it("irmãos todos zerados dividem o restante igualmente", () => {
    const resultado = redistribuirGrupo({
      solicitados: [{ id: "a", porcentagem: 50 }],
      irmaos: irmaos([0, 0]),
    });
    expect(resultado.irmaos.map((item) => item.porcentagem)).toEqual([25, 25]);
    expect(resultado.percentualTotal).toBe(100);
  });

  it("clampa percentual negativo ou acima de 100", () => {
    const resultado = redistribuirGrupo({
      solicitados: [{ id: "a", porcentagem: -10 }],
      irmaos: irmaos([50, 50]),
    });
    expect(resultado.solicitados[0]?.porcentagem).toBe(0);
    expect(resultado.percentualTotal).toBe(100);
  });
});

it("fecha a distribuição confirmada de 128 em 100 sem alterar os valores de origem",()=>{
  const entrada=irmaos([10,10,12,18,18,12,6,10,5,8,4,5,4,3,3]);
  const r=redistribuirGrupo({solicitados:[],irmaos:entrada});
  expect(r.percentualTotal).toBe(100);
  expect(r.irmaos[0]?.porcentagem).toBe(7.81);
  expect(entrada.reduce((total,i)=>total+i.porcentagem,0)).toBe(128);
});
