import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import EditorItemCardapio from "./EditorItemCardapio";

const { gravar } = vi.hoisted(() => ({ gravar: vi.fn() }));
vi.mock("@/lib/ab/http", () => ({
  formatarMoeda: (v:number) => "R$ " + v.toFixed(2),
  abFetch: async (_:unknown, path:string, init?:RequestInit) => {
    if (init) return gravar(path, init.method, JSON.parse(String(init.body)));
    return { itens:[{id:"i", atualizado:null, updatedAt:"2026-12-22T00:00:00.000Z", comprado:true, insumoId:"p", quantidadePorPax:"2", medida:"unidade"}] };
  },
}));
vi.mock("@/lib/ab/client", () => ({
  listarInsumos: async () => [{id:"p", nome:"Chipa", unidade:"un", precoUnitario:"2.5"}],
  listarFichas: async () => [{ id:"f", ativo:true, status:"validada", nome:"Receita da casa", modoPreparo:"Assar", insumos:[
    {id:"a", insumoId:"p", insumoNome:"Chipa", unidadeBase:"un", quantidadePorPorcao:"0.5", fatorCorrecao:"1"},
  ] }],
  mensagemDoErro: String,
}));
afterEach(() => { cleanup(); gravar.mockClear(); });
function abrir() {
  render(<EditorItemCardapio auth={{ token:"teste", tenantId:"hotel" }} alvo={{ matrizId:"m", matrizItemId:"i", item:"Chipa" }} fechar={vi.fn()} salvo={vi.fn()} />);
}
describe("Item do cardápio", () => {
  it("salva preço decimal após confirmar a mudança no catálogo", async () => {
    abrir();
    fireEvent.change(await screen.findByLabelText(/Preço por un/), {target:{value:"3,25"}});
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Salvar item"));
    await waitFor(() => expect(gravar).toHaveBeenCalledWith("/cardapios/matrizes/m/itens/i/custo","PUT",
      expect.objectContaining({porPessoa:2, origem:expect.objectContaining({tipo:"comprado", produto:expect.objectContaining({preco:3.25, atualizar:true})})})));
  });
  it("troca para produção e calcula insumos por porção sem usar o valor de compra anterior", async () => {
    abrir();
    fireEvent.click(await screen.findByText("Produzido aqui"));
    fireEvent.change(screen.getByRole("combobox",{name:/Receita/i}), {target:{value:"f"}});
    expect(screen.getByText(/Custo por porção/).textContent).toContain("R$ 1.25");
    fireEvent.change(screen.getByLabelText(/Porções por pessoa/), {target:{value:"0,5"}});
    fireEvent.click(screen.getByText("Salvar item"));
    await waitFor(() => expect(gravar).toHaveBeenCalledWith("/cardapios/matrizes/m/itens/i/custo","PUT",
      expect.objectContaining({porPessoa:0.5, origem:{tipo:"ficha",id:"f",precos:[]}})));
  });
});
