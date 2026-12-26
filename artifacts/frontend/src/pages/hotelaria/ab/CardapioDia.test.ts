import { expect, it } from "vitest";
import { prepararMenuDia } from "./ServicoDialog";

const prato = (fichaId: string, percentualRateio = "") => ({
  fichaId, porcoesPorPax: "1.000", categoria: "proteina" as const, percentualRateio,
});

it("renomeia apenas o cabeçalho mesmo com rateio antigo incompleto", () => {
  expect(prepararMenuDia("  Almoço especial  ", [prato("a","40")], false)).toEqual({nome:"Almoço especial"});
});
it("aceita porção direta sem impor rateio e preserva a ordem do dia", () => {
  const entrada = [prato("a"), prato("b")];
  expect(prepararMenuDia("Dia", entrada, true)).toEqual({nome:"Dia", itens:entrada.map((p, ordem) =>
    ({...p, ordem, porcoesPorPax:1, percentualRateio:null}))});
});
it("exige rateio completo quando informado", () => {
  for (const valor of ["", "70", "-1"]) {
    expect(prepararMenuDia("Dia", [prato("a","40"),prato("b",valor)], true)).toHaveProperty("erro");
  }
  expect(prepararMenuDia("Dia", [prato("a","40"),prato("b","60")], true)).toHaveProperty("itens");
});
it("protege nome, porção e lista de pratos", () => {
  for (const nome of [" ", "a".repeat(121)]) expect(prepararMenuDia(nome,[prato("a")],false)).toHaveProperty("erro");
  expect(prepararMenuDia("Dia",[],true)).toHaveProperty("erro");
  expect(prepararMenuDia("Dia",[{...prato("a"),porcoesPorPax:"0"}],true)).toHaveProperty("erro");
});
