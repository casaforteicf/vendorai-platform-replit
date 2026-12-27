import { expect, it } from "vitest";
import { juntarPratos, prepararMenuDia, prepararEdicaoDia, menusParaEdicao } from "./ServicoDialog";
import { buscarPratos, precoPorKg, receitaPorPorcao } from "./PratosDoDia";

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

const arroz = {id:"1",nome:"Arroz",codigo:null,unidade:"kg",precoUnitario:"7.90"};
it("busca sem acentos, exclui inativos e fichas já incluídas",()=>{
  const pao={nome:"Pão francês",id:"1",ativo:true};
  expect(buscarPratos([pao,{...pao,id:"2"},{...pao,id:"3",ativo:false}],["2"]," PAO ")).toEqual([pao]);
});
it("usa gramas por porção e mantém o vínculo com o catálogo",()=>{
  expect(receitaPorPorcao(" Arroz branco ","",[{id:"1",quantidade:"75,5"}],[arroz])).toEqual({
    nome:"Arroz branco", rendimentoPorcoes:1, modoPreparo:null,
    insumos:[{insumoId:"1",insumoNome:"Arroz",unidadeBase:"g",quantidadePorPorcao:75.5,fatorCorrecao:1}]
  });
  expect(precoPorKg({...arroz,unidade:"g",precoUnitario:"0.019"})).toEqual("R$ 19/kg");
  expect(precoPorKg({...arroz,precoUnitario:null})).toEqual("Preço pendente");
});
it("recusa duplicidade, unidades incompatíveis e quantidades inválidas",()=>{
  const i={id:"1",quantidade:"30"};
  for(const quantidade of ["0","-1","","1e9","2,3,4"]) expect(()=>receitaPorPorcao("A","",[{...i,quantidade}],[arroz])).toThrow();
  expect(()=>receitaPorPorcao("A","",[i,i],[arroz])).toThrow();
  expect(()=>receitaPorPorcao("A","",[i],[{...arroz,unidade:"ml"}])).toThrow();
});
it("copia sem duplicar, mantém porções locais e valida rateio combinado",()=>{
  const atual=prato("a","40");
  const origem=["a","b"].map(id=>({...prato(id,"60"),id,tenantId:"t",cardapioId:"m",fichaNome:id,
    modeloItemId:null,ordem:1,observacao:null,createdAt:"",updatedAt:""}));
  const juntas=juntarPratos([atual],origem);
  expect(juntas).toEqual([atual,{...prato("b","60"),observacao:null}]);
  expect(prepararMenuDia("Dia",juntas,true)).toHaveProperty("itens");
  expect(prepararMenuDia("Dia",juntarPratos([prato("a","20")],origem),true)).toHaveProperty("erro");
});
