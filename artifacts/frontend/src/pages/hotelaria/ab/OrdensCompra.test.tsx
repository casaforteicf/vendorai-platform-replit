import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/pages/hotelaria/RestaurantModulesNav", () => ({ default: () => null }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { tenantId: "hotel-1" }, token: "token-de-teste" }),
}));
vi.mock("wouter", async () => {
  const React = await import("react");
  return {
    Link: (props: any) => React.createElement("a", props, props.children),
    useLocation: () => ["/hotelaria/restaurante/compras", () => undefined],
  };
});

const { listarMock, atualizarMock } = vi.hoisted(() => ({
  listarMock: vi.fn(),
  atualizarMock: vi.fn(),
}));

vi.mock("@/lib/ab/client", () => ({
  listarOrdensCompra: listarMock,
  atualizarOrdemCompra: atualizarMock,
  gerarOrdemCompra: vi.fn(),
  atualizarItemOrdemCompra: vi.fn(),
  removerItemOrdemCompra: vi.fn(),
  mensagemDoErro: (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)),
}));

import OrdensCompra from "./OrdensCompra";

const ORDEM = {
  id: "ordem-1",
  tenantId: "hotel-1",
  coberturaInicio: "2026-12-03",
  coberturaFim: "2026-12-10",
  status: "aprovada",
  fornecedor: "Distribuidora Central",
  dataEntregaPrevista: "2026-12-05",
  observacao: null,
  aprovadaPor: "user-1",
  aprovadaEm: "2026-12-03T10:00:00Z",
  createdAt: "2026-12-03T09:00:00Z",
  updatedAt: "2026-12-03T10:00:00Z",
  itens: [{ id:"item", insumoId:"arroz", insumoNome:"Arroz", unidade:"g", quantidade:"1000", quantidadeRecebida:"0", custoEstimado:"0.005" }],
};

describe("Ordens de compra — despacho x status manual", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listarMock.mockResolvedValue([ORDEM]);
    atualizarMock.mockResolvedValue({ ...ORDEM, status: "pendente_entrega" });
  });

  it("bloqueia avanço de ordem antiga sem fornecedor e sem preço", async () => {
    listarMock.mockResolvedValueOnce([{ ...ORDEM, fornecedor:null, itens:[{...ORDEM.itens[0], custoEstimado:null}] }]);
    render(<OrdensCompra />);
    expect(await screen.findByRole("button", {name:"Marcar como pendente de entrega"})).toBeDisabled();
    expect(screen.getAllByText(/Custo não apurado/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", {name:"Registrar recebimento"})).toBeNull();
    expect(atualizarMock).not.toHaveBeenCalled();
  });

  it("não promete envio ao fornecedor: rotula a ação como alteração manual de status (H03)", async () => {
    render(<OrdensCompra />);

    const botao = await screen.findByRole("button", { name: "Marcar como pendente de entrega" });
    expect(botao).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /enviar ao fornecedor/i })).not.toBeInTheDocument();
    expect(screen.getByText(/alteração manual de status: não envia WhatsApp nem e-mail/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cotações" })).toHaveAttribute("href", "/hotelaria/restaurante/cotacoes");
  });

  it("bloqueia o controle durante a requisição e não dispara a alteração duas vezes (H08)", async () => {
    let liberar: (ordem: typeof ORDEM) => void = () => undefined;
    atualizarMock.mockImplementationOnce(() => new Promise((resolve) => { liberar = resolve; }));
    render(<OrdensCompra />);

    const botao = await screen.findByRole("button", { name: "Marcar como pendente de entrega" });
    await userEvent.click(botao);
    expect(botao).toBeDisabled();

    // Uma segunda tentativa (clique repetido/duplo toque) não chama a API de novo.
    fireEvent.click(botao);
    expect(atualizarMock).toHaveBeenCalledTimes(1);

    liberar({ ...ORDEM, status: "pendente_entrega" });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/pendente de entrega/i));
  });
});
