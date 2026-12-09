import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("@/pages/hotelaria/RestaurantModulesNav", () => ({ default: () => null }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { tenantId: "hotel-1" }, token: "token-de-teste" }),
}));

const {
  listarMock,
  obterMock,
  comparativoMock,
  responderMock,
  adjudicarMock,
} = vi.hoisted(() => ({
  listarMock: vi.fn(),
  obterMock: vi.fn(),
  comparativoMock: vi.fn(),
  responderMock: vi.fn(),
  adjudicarMock: vi.fn(),
}));

vi.mock("@/lib/ab/client", () => ({
  listarCotacoes: listarMock,
  obterCotacao: obterMock,
  obterComparativo: comparativoMock,
  responderCotacaoPorItem: responderMock,
  adjudicarItens: adjudicarMock,
  selecionarCotacao: vi.fn(),
  mensagemDoErro: (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)),
}));

import AbCotacoes from "./AbCotacoes";

const COTACAO = {
  id: "c1",
  origem: "calendario",
  dataInicio: "2026-12-24",
  dataFim: "2026-12-25",
  status: "aberta" as const,
  observacao: null,
};

const COMPARATIVO = {
  cotacao: { id: "c1", status: "aberta", dataInicio: "2026-12-24", dataFim: "2026-12-25" },
  fornecedores: [
    { id: "fc1", fornecedorId: "f1", nome: "Fornecedor A", status: "respondido", valorTotal: "20.00", prazoEntregaDias: 3 },
    { id: "fc2", fornecedorId: "f2", nome: "Fornecedor B", status: "respondido", valorTotal: "15.00", prazoEntregaDias: 5 },
  ],
  itens: [
    {
      itemId: "i1",
      insumoNome: "Ave",
      quantidade: 10,
      unidade: "g",
      ofertas: [
        { fornecedorId: "f1", fornecedorNome: "Fornecedor A", precoUnitario: 2, total: 20 },
        { fornecedorId: "f2", fornecedorNome: "Fornecedor B", precoUnitario: 1.5, total: 15 },
      ],
      melhor: { fornecedorId: "f2", fornecedorNome: "Fornecedor B", precoUnitario: 1.5, total: 15 },
    },
  ],
};

async function abrirCotacao() {
  render(<AbCotacoes />);
  await userEvent.click(await screen.findByRole("button", { name: /2026-12-24/ }));
  await screen.findByText("Comparativo por item");
}

describe("AbCotacoes — comparativo e adjudicação", () => {
  beforeEach(() => {
    listarMock.mockReset();
    listarMock.mockResolvedValue([COTACAO]);
    obterMock.mockReset();
    obterMock.mockResolvedValue(COTACAO);
    comparativoMock.mockReset();
    comparativoMock.mockResolvedValue(COMPARATIVO);
    responderMock.mockReset();
    responderMock.mockResolvedValue({ ok: true, total: 30 });
    adjudicarMock.mockReset();
    adjudicarMock.mockResolvedValue({ ordens: ["o1"] });
  });

  it("lista as cotações e abre o comparativo", async () => {
    await abrirCotacao();

    // Nome do fornecedor aparece na lista, no cabeçalho da tabela e no select.
    expect(screen.getAllByText("Fornecedor A").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Fornecedor B").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ave").length).toBeGreaterThan(0);
  });

  it("pré-seleciona o menor preço de cada item", async () => {
    await abrirCotacao();

    const seletor = screen.getByLabelText("Fornecedor escolhido para Ave") as HTMLSelectElement;
    expect(seletor.value).toBe("f2");
  });

  it("adjudica os itens para o fornecedor escolhido", async () => {
    await abrirCotacao();

    await userEvent.click(screen.getByRole("button", { name: "Adjudicar itens e gerar ordens" }));

    await waitFor(() => expect(adjudicarMock).toHaveBeenCalledTimes(1));
    expect(adjudicarMock.mock.calls[0]![2]).toEqual([{ itemId: "i1", fornecedorId: "f2" }]);
    expect(await screen.findByRole("status")).toHaveTextContent(/1 ordem\(ns\) sugerida/);
  });

  it("registra preço por item e envia o número convertido", async () => {
    await abrirCotacao();

    await userEvent.click(screen.getAllByRole("button", { name: "Registrar preços" })[0]!);
    const campo = await screen.findByLabelText("Preço de Ave");
    await userEvent.clear(campo);
    await userEvent.type(campo, "1,75");
    await userEvent.click(screen.getByRole("button", { name: "Salvar proposta" }));

    await waitFor(() => expect(responderMock).toHaveBeenCalledTimes(1));
    const [, id, corpo] = responderMock.mock.calls[0]!;
    expect(id).toBe("c1");
    expect(corpo.fornecedorId).toBe("f1");
    expect(corpo.itens).toEqual([{ itemId: "i1", precoUnitario: 1.75 }]);
  });

  it("mostra o motivo do bloqueio quando a adjudicação falha", async () => {
    adjudicarMock.mockRejectedValue(new Error("Fornecedor sem preço para o item"));

    await abrirCotacao();
    await userEvent.click(screen.getByRole("button", { name: "Adjudicar itens e gerar ordens" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/sem preço para o item/);
  });
});
