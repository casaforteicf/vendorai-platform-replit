import {it, expect, vi, afterEach} from "vitest";
import {render, screen, fireEvent, cleanup} from "@testing-library/react";
import ServicoDialog from "./ServicoDialog";
import {atualizarCardapio, criarFicha} from "@/lib/ab/client";

vi.mock("./AdicionarItem", () => ({ AdicionarItem: () => null }));
vi.mock("./EditorItemCardapio", () => ({ default: () => null }));
vi.mock("@/lib/ab/http", () => ({
  abFetch: async () => ({ matrizes: [], itens: [], servico: "cafe_manha", custoIngredientes: 0, pendenciasIngredientes: [], parametros: { valores: {}, porServico: {} } }),
  formatarDataBR: String, formatarMoeda: String,
}));
vi.mock("@/lib/ab/client", () => {
  const ficha = {id:"p",nome:"Pizza",ativo:true,rendimentoPorcoes:"1",insumos:[
    {id:"a",insumoId:"farinha",insumoNome:"Farinha",quantidadePorPorcao:"20",unidadeBase:"g",fatorCorrecao:"1"}
  ]};
  const menu = {nome:"Confeitaria diurna",id:"m",modeloId:"modelo",ativo:true,itens:[
    {id:"i",fichaId:"p",categoria:"proteina",porcoesPorPax:"1.000",fichaNome:"Pizza"}
  ]};
  return {
    listarCardapios: async () => [menu],
    listarPrevisoesBriffing: async () => [{ocupacao:146,adultosEquivalentes:"123.000",origemOcupacao:true}],
    listarFichas: async () => [ficha],
    criarFicha: vi.fn(async (_, dados) => ({...dados, id:"nova"})),
    atualizarCardapio: vi.fn(async (_, id, dados) => ({...menu,...dados,id})),
    mensagemDoErro: String,
  };
});
afterEach(()=>{cleanup();vi.clearAllMocks();vi.restoreAllMocks();});

function abrir() {
  const fechar=vi.fn();
  render(<ServicoDialog auth={{tenantId:"hotel",token:"teste"}} data="2026-12-28" servico="cafe_manha"
    rotulo="Café da manhã" telaCheia fechar={fechar} aoSalvar={vi.fn()}/>);
  return fechar;
}

it("normaliza a base decimal e protege a alteração ao trocar de seção e voltar",async()=>{
  const fechar=abrir();
  expect(await screen.findByText("123")).toBeVisible();
  const campo=screen.getByLabelText("Porções por pessoa de Pizza");
  expect(campo).toHaveValue(1);
  fireEvent.change(campo,{target:{value:"1.5"}});
  fireEvent.click(screen.getByText("Briefing"));
  expect(screen.getByText(/184,5/)).toBeVisible();
  fireEvent.click(screen.getByText("Cardápio"));
  expect(screen.getByLabelText("Porções por pessoa de Pizza")).toHaveValue(1.5);
  vi.spyOn(window,"confirm").mockReturnValue(false);
  fireEvent.click(screen.getByText("Eventos do dia"));
  expect(fechar).not.toHaveBeenCalled();
  expect(atualizarCardapio).not.toHaveBeenCalled();
});

it("preserva o vínculo do insumo e só troca a ficha do dia após salvar",async()=>{
  abrir();
  fireEvent.click(await screen.findByText("Insumos"));
  fireEvent.click(screen.getByText("Editar insumos em cópia"));
  fireEvent.change(screen.getByLabelText("Por porção"),{target:{value:"30"}});
  fireEvent.click(screen.getByText("Criar cópia no catálogo"));
  await screen.findByText(/Ficha criada no catálogo/);
  expect(criarFicha).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({
    insumos:[expect.objectContaining({insumoId:"farinha",quantidadePorPorcao:30})]
  }));
  expect(atualizarCardapio).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Salvar cardápio só nesta data"));
  await screen.findByText(/Cardápio de .* salvo/);
  expect(atualizarCardapio).toHaveBeenCalledWith(expect.anything(),"m",expect.objectContaining({
    itens:[expect.objectContaining({fichaId:"nova"})]
  }));
});
