import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import ServicoDialog from "./ServicoDialog";
import { listarCardapios } from "@/lib/ab/client";

vi.mock("./AdicionarItem", () => ({ AdicionarItem: () => null }));
vi.mock("./EditorItemCardapio", () => ({ default: () => null }));
vi.mock("./ReceitaAberta", () => ({ ReceitaAberta: () => null }));
vi.mock("./referencia-cafe", () => ({ chaveCafe: String, totalCafe: () => 0, numeroCafe: Number }));
vi.mock("@/lib/ab/client", () => ({
  listarCardapios: vi.fn(async () => []),
  listarPrevisoesBriffing: async () => [],
  listarFichas: async () => [],
  mensagemDoErro: (e: Error) => e.message,
}));
vi.mock("@/lib/ab/briffing", () => ({ calcularBriffing: () => null, formatarQuantidade: String }));
vi.mock("@/lib/ab/http", () => ({
  abFetch: async () => ({ matrizes: [], itens: [], servico: "cafe_manha", custoIngredientes: 0, pendenciasIngredientes: [], parametros: { valores: {}, porServico: {} } }),
  formatarDataBR: String, formatarMoeda: String,
}));

it("recupera o café de 21/12 após HTTP 500, sem salvar alterações", async () => {
  vi.mocked(listarCardapios).mockRejectedValueOnce(new Error("Cardápios · HTTP 500"));
  const salvar = vi.fn();
  render(<ServicoDialog auth={{token:"teste",tenantId:"hotel"}} data="2026-12-21"
    servico="cafe_manha" rotulo="Café da manhã" fechar={vi.fn()} aoSalvar={salvar} telaCheia />);
  expect(await screen.findByRole("alert")).toHaveTextContent("HTTP 500");
  expect(screen.queryByText("Previsão do serviço")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
  expect(await screen.findByText("Previsão do serviço")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(listarCardapios).toHaveBeenCalledTimes(2);
  expect(listarCardapios).toHaveBeenLastCalledWith(expect.anything(), {
    data:"2026-12-21", servico:"cafe_manha", incluirInativos:true,
  });
  expect(salvar).not.toHaveBeenCalled();
});
