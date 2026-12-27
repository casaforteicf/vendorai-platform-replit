import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import EditorItemCardapio, { projetarServico } from "./EditorItemCardapio";

const { gravar } = vi.hoisted(() => ({ gravar: vi.fn() }));
vi.mock("@/lib/ab/http", () => ({
  formatarMoeda: (v:number) => "R$ " + v.toFixed(2),
  abFetch: async (_:unknown, path:string, init?:RequestInit) => {
    if (init) return gravar(path, init.method, init.body ? JSON.parse(String(init.body)) : null);
    return { itens:[{id:"i", item:"Chipa", diaSemana:3, atualizado:null, updatedAt:"2026-12-22T00:00:00.000Z", comprado:true, insumoId:"p", quantidadePorPax:"2", medida:"unidade"}] };
  },
}));
vi.mock("@/lib/ab/client", () => ({
  listarInsumos: async () => [{id:"p", nome:"Chipa", unidade:"un", precoUnitario:"2.5"},{id:"frango",nome:"Coxa",unidade:"g",precoUnitario:"0.03999"}],
  listarFichas: async () => [{ id:"f", ativo:true, status:"validada", nome:"Receita da casa", modoPreparo:"Assar", insumos:[
    {id:"a", insumoId:"p", insumoNome:"Chipa", unidadeBase:"un", quantidadePorPorcao:"0.5", fatorCorrecao:"1"},
  ] }],
  mensagemDoErro: String,
}));
afterEach(() => { cleanup(); gravar.mockClear(); });
function abrir() {
  render(<EditorItemCardapio auth={{ token:"teste", tenantId:"hotel" }} alvo={{ matrizId:"m", matrizItemId:"i", item:"Chipa", previsao:{servico:"Almoço",base:99} }} fechar={vi.fn()} salvo={vi.fn()} />);
}
describe("Item do cardápio", () => {
  it("salva preço decimal após confirmar a mudança no catálogo", async () => {
    abrir();
    fireEvent.change(await screen.findByLabelText(/Kg por unidade/), {target:{value:"0,25"}});
    fireEvent.change(screen.getByLabelText(/Preço por kg/), {target:{value:"13,00"}});
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Salvar no modelo semanal"));
    await waitFor(() => expect(gravar).toHaveBeenCalledWith("/cardapios/matrizes/m/itens/i/custo","PUT",
      expect.objectContaining({porPessoa:2, origem:expect.objectContaining({tipo:"comprado", produto:expect.objectContaining({preco:3.25, kgReferencia:0.25, kgAnterior:null, atualizar:true})})})));
  });
  it("troca para produção e calcula insumos por porção sem usar o valor de compra anterior", async () => {
    abrir();
    fireEvent.click(await screen.findByText("Produzido aqui"));
    fireEvent.change(screen.getByRole("combobox",{name:/Receita/i}), {target:{value:"f"}});
    expect(screen.getByText(/Custo por porção/).textContent).toContain("R$ 1.25");
    fireEvent.change(screen.getByLabelText(/Porções por pessoa/), {target:{value:"0,5"}});
    fireEvent.click(screen.getByText("Salvar no modelo semanal"));
    await waitFor(() => expect(gravar).toHaveBeenCalledWith("/cardapios/matrizes/m/itens/i/custo","PUT",
      expect.objectContaining({porPessoa:0.5, origem:{tipo:"ficha",id:"f",precos:[]}})));
  });
});

import { AdicionarItem } from "./AdicionarItem";
describe("Inclusão e exclusão pelo serviço", () => {
  it("só remove o vínculo no modelo após confirmar", async () => {
    abrir();
    fireEvent.click(await screen.findByText("Excluir item"));
    fireEvent.click(screen.getByText("Manter item"));
    expect(gravar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Excluir item"));
    fireEvent.click(screen.getByText("Confirmar exclusão"));
    await waitFor(()=>expect(gravar).toHaveBeenCalledWith("/cardapios/matrizes/m/itens/i","DELETE",null));
  });
  it("detecta repetição e abre o novo prato na quarta-feira do modelo", async () => {
    const editar=vi.fn();
    gravar.mockResolvedValueOnce({item:{id:"novo",item:"Bolo"}});
    render(<AdicionarItem auth={{token:"teste",tenantId:"hotel"}} data="2026-12-23" servico="cafe_manha" matrizId="m" modelo="Café" abrir={editar}/>);
    fireEvent.click(screen.getByText("+ Adicionar item"));
    const campo=await screen.findByLabelText("Nome do item");
    await waitFor(()=>expect((campo as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(campo,{target:{value:" CHIPA "}});
    fireEvent.click(screen.getByText("Adicionar e abrir"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(gravar).not.toHaveBeenCalled();
    fireEvent.change(campo,{target:{value:"Bolo"}});
    fireEvent.click(screen.getByText("Adicionar e abrir"));
    await waitFor(()=>expect(editar).toHaveBeenCalledWith({matrizId:"m",matrizItemId:"novo",item:"Bolo"}));
    expect(gravar).toHaveBeenCalledWith("/cardapios/matrizes/m/itens","POST",{secao:"buffet",tipo:"Outros",diaSemana:3,item:"Bolo"});
  });
});

it("usa a quantidade em kg por porção sem exigir rendimento ou peso final", async () => {
  abrir();
  fireEvent.click(await screen.findByText("Produzido aqui"));
  fireEvent.change(screen.getByRole("combobox", { name: /^Insumo/ }), {target:{value:"frango"}});
  expect((screen.getByLabelText(/Preço por kg/) as HTMLInputElement).value).toBe("39,99");
  fireEvent.change(screen.getByLabelText(/Quantidade por porção/), {target:{value:"0,200"}});
  expect(screen.getByText("Para o serviço · 19,8 kg")).toBeTruthy();
  expect(screen.getByText("Custo previsto · R$ 791.80")).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Modo de preparo/), {target:{value:"Assar"}});
  fireEvent.click(screen.getByLabelText(/Conferi os insumos/));
  fireEvent.click(screen.getByText("Salvar no modelo semanal"));
  await waitFor(() => expect(gravar).toHaveBeenCalledWith("/cardapios/matrizes/m/itens/i/custo","PUT",
    expect.objectContaining({porPessoa:1,origem:expect.objectContaining({rendimento:1,peso:null,
      ingredientes:[{quantidade:200,produto:expect.objectContaining({unidade:"g",preco:0.03999,atualizar:false})}]
    })})));
});

it("projeta por equivalentes sem arredondar o custo por porção", () => {
  expect(projetarServico(99,"1",0.150 * 19)?.valor).toBeCloseTo(282.15);
  expect(projetarServico(99,",5",2)).toEqual({quantidade:49.5,valor:99});
  expect(projetarServico(null,"1",2)).toBeNull();
  expect(projetarServico(99,"",2)).toBeNull();
  expect(projetarServico(99,"1",NaN)?.valor).toBeNull();
});
