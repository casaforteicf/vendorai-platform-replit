import { expect, it } from "vitest";
import { diasValidos, periodo, somenteMarcados, urlRevisao } from "./datas-revisao";

it("leva o dia aberto ao revisar compras", () => {
  expect(urlRevisao(["2026-12-21"])).toBe("/hotelaria/restaurante/revisar-selecao?datas=2026-12-21");
});
it("rejeita datas inexistentes e remove duplicatas", () => {
  expect(diasValidos(["2026-02-29", null, "", "2026-12-21", "2026-12-21"])).toEqual(["2026-12-21"]);
});
it("mantém o dia civil na virada do ano", () => {
  expect(periodo("2026-12-31","2027-01-01")).toEqual(["2026-12-31","2027-01-01"]);
});
it("impede intervalos invertidos e truncamento", () => {
  expect(periodo("2026-12-22","2026-12-21")).toEqual([]);
  expect(periodo("2026-12-01","2027-01-01")).toEqual([]);
  expect(periodo("2026-12-01","2026-12-31")).toHaveLength(31);
});
it("exclui dias intermediários das compras e da impressão", () => {
  const dias = periodo("2026-12-21","2026-12-23").map(data => ({data}));
  expect(somenteMarcados(dias, ["2026-12-21","2026-12-23"])).toEqual([dias[0], dias[2]]);
});
