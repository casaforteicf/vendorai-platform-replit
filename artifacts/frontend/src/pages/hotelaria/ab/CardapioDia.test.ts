import { expect, it } from "vitest";
import { prepararMenuDia, prepararEdicaoDia, menusParaEdicao } from "./ServicoDialog";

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

it("salva Mexicano sem ficha como rascunho inativo e renomeia sem regravar itens", () => {
  expect(prepararEdicaoDia(" Mexicano ", [], "", false, false)).toEqual({nome:"Mexicano",ativo:false,itens:[]});
  expect(prepararEdicaoDia("Mexicano", [], "m1", false, false)).toEqual({nome:"Mexicano"});
});
it("reabre o rascunho sem oferecer menus arquivados", () => {
  const r = {id:"m1",nome:"Mexicano",ativo:false,itens:[],status:"rascunho"};
  const lista = [r, {...r,id:"m2",status:"arquivado"}, {...r,id:"m3",itens:[prato("a")]}];
  expect(menusParaEdicao(lista as unknown as Parameters<typeof menusParaEdicao>[0])).toEqual([r]);
});
it("ativa o mesmo menu ao incluir a primeira ficha e impede esvaziar menu ativo", () => {
  expect(prepararEdicaoDia("Mexicano", [prato("a")], "m1", true, false)).toEqual({
    nome:"Mexicano",ativo:true,itens:[{...prato("a"),ordem:0,porcoesPorPax:1,percentualRateio:null}]
  });
  expect(prepararEdicaoDia("Mexicano", [], "m1", true, true)).toHaveProperty("erro");
  expect(prepararEdicaoDia(" ", [], "", false, false)).toHaveProperty("erro");
});
