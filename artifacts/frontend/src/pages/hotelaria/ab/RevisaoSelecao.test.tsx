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
  calcularMock,
  gerarOrdemMock,
  fetchMock,
} = vi.hoisted(() => ({
  calcularMock: vi.fn(),
  gerarOrdemMock: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock("@/lib/ab/client", () => ({
  calcularNecessidadesSelecao: calcularMock,
  gerarOrdemDaNecessidade: gerarOrdemMock,
  mensagemDoErro: (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)),
}));

vi.mock("@/lib/ab/http", () => ({
  abFetch: fetchMock,
  mensagemApi: (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)),
  formatarDataBR: (iso: string) => iso.split("-").reverse().join("/"),
  formatarNumero: (valor: number) => String(valor),
}));

import RevisaoSelecao from "./RevisaoSelecao";

const CALENDARIO = {
  inicio: "2026-12-24",
  dias: 2,
  days: [
    {
      data: "2026-12-24",
      servicos: {
        cafe_manha: { menu: "Café", pessoas: 100, equivalentes: 100 },
        jantar: { menu: "Ceia", pessoas: 80, equivalentes: 80 },
      },
    },
    {
      data: "2026-12-25",
      servicos: {
        cafe_manha: { menu: "Café", pessoas: 90, equivalentes: 90 },
        almoco: { menu: "Almoço de Natal", pessoas: 120, equivalentes: 120 },
      },
    },
  ],
};

const NECESSIDADE = {
  dias: [
    { data: "2026-12-24", servico: "jantar", ocupacao: 80, adultosEquivalentes: 80, menu: "Ceia" },
  ],
  necessidades: [
    { insumoId: "i-ave", insumoNome: "Ave", unidade: "g", necessario: 19_200, disponivel: 5_000, comprar: 14_200 },
    { insumoId: "i-sal", insumoNome: "Sal", unidade: "g", necessario: 10, disponivel: 500, comprar: 0 },
  ],
  avisos: ["Gramaturas de categoria não aplicadas."],
};

describe("RevisaoSelecao — tela", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem("ab:selecao-compra", JSON.stringify({ datas: ["2026-12-24", "2026-12-25"] }));
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(CALENDARIO);
    calcularMock.mockReset();
    calcularMock.mockResolvedValue(NECESSIDADE);
    gerarOrdemMock.mockReset();
    gerarOrdemMock.mockResolvedValue({
      ordem: { id: "o1" },
      reutilizada: false,
      avisos: [],
      calculo: { dias: 1, insumos: 2, itensAComprar: 1 },
    });
  });

  it("mostra um checkbox por refeição de cada data marcada", async () => {
    render(<RevisaoSelecao />);

    expect(await screen.findByLabelText("Jantar de 24/12/2026")).toBeInTheDocument();
    expect(screen.getByLabelText("Café da manhã de 24/12/2026")).toBeInTheDocument();
    expect(screen.getByLabelText("Almoço de 25/12/2026")).toBeInTheDocument();
  });

  it("calcula a necessidade só das ocorrências marcadas, sem o café", async () => {
    render(<RevisaoSelecao />);

    const cafe24 = await screen.findByLabelText("Café da manhã de 24/12/2026");
    const cafe25 = screen.getByLabelText("Café da manhã de 25/12/2026");
    await userEvent.click(cafe24);
    await userEvent.click(cafe25);

    await waitFor(() => {
      const ultima = calcularMock.mock.calls.at(-1)?.[1] as Array<{ data: string; servico: string }>;
      expect(ultima).toEqual([
        { data: "2026-12-24", servico: "jantar" },
        { data: "2026-12-25", servico: "almoco" },
      ]);
    });
  });

  it("mostra necessário, estoque e a comprar", async () => {
    render(<RevisaoSelecao />);

    expect(await screen.findByText("Ave")).toBeInTheDocument();
    expect(screen.getByText("19200")).toBeInTheDocument();
    expect(screen.getByText("14200")).toBeInTheDocument();
    // Sem falta, a coluna "a comprar" fica "—" em vez de zero.
    expect(screen.getByText("Sal")).toBeInTheDocument();
  });

  it("lista os avisos do cálculo", async () => {
    render(<RevisaoSelecao />);
    expect(await screen.findByText("Gramaturas de categoria não aplicadas.")).toBeInTheDocument();
  });

  it("gera a ordem com as ocorrências selecionadas", async () => {
    render(<RevisaoSelecao />);
    await screen.findByText("Ave");

    await userEvent.click(screen.getByRole("button", { name: "Revisar ordem sugerida" }));

    await waitFor(() => expect(gerarOrdemMock).toHaveBeenCalledTimes(1));
    const [, opcoes] = gerarOrdemMock.mock.calls[0]!;
    expect(opcoes.ocorrencias).toEqual([
      { data: "2026-12-24", servico: "cafe_manha" },
      { data: "2026-12-24", servico: "jantar" },
      { data: "2026-12-25", servico: "cafe_manha" },
      { data: "2026-12-25", servico: "almoco" },
    ]);
    expect(await screen.findByRole("status")).toHaveTextContent(/1 insumo\(s\) a comprar/);
  });

  it("mostra o bloqueio da API quando o cálculo está pendente", async () => {
    gerarOrdemMock.mockRejectedValue(
      new Error("Cálculo pendente · faltam fichas e porções"),
    );

    render(<RevisaoSelecao />);
    await screen.findByText("Ave");

    await userEvent.click(screen.getByRole("button", { name: "Revisar ordem sugerida" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/faltam fichas e porções/);
  });

  it("orienta a marcar datas quando não há seleção", async () => {
    window.sessionStorage.clear();
    render(<RevisaoSelecao />);

    expect(await screen.findByText("Nenhuma data marcada.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
