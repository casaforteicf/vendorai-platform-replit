import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { tenantId: "hotel-1" }, token: "token-de-teste" }),
}));

const { abFetchMock } = vi.hoisted(() => ({ abFetchMock: vi.fn() }));

vi.mock("@/lib/ab/http", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/ab/http")>();
  return {
    ...real,
    abFetch: abFetchMock,
  };
});

import Escalas from "./Escalas";

const EXTRA = {
  id: "extra-1",
  nome: "Cozinheiro folguista",
  funcao: "Cozinha",
  telefone: "44999990000",
  whatsapp: null,
  ativo: true,
  valorDiaUtil: "200.00",
  valorSabado: "280.00",
  valorDomingo: "320.00",
  valorFeriado: "360.00",
  baseValor: "dia",
};

describe("Escalas — convocação de extra", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    abFetchMock.mockImplementation(async (_auth: unknown, caminho: string, init?: RequestInit) => {
      if (caminho === "/extras/convocacoes" && init?.method === "POST") {
        return { convocacao: { id: "c1", status: "prevista" }, custo: 200, criado: true, comunicacao: { enviada: false, canal: null } };
      }
      if (caminho === "/extras") return { extras: [EXTRA] };
      if (caminho === "/produtividade") return { funcoes: [] };
      if (caminho.startsWith("/equipe/dimensionamento")) {
        return { disponivel: false, motivo: "Sem refeições para o serviço.", refeicoes: 0 };
      }
      throw new Error(`rota não mapeada: ${caminho}`);
    });
  });

  it("rotula o registro como interno e avisa que não há convite enviado (H04)", async () => {
    render(<Escalas />);

    const botao = await screen.findByRole("button", { name: /Registrar convocação em/i });
    expect(botao).toBeInTheDocument();
    expect(screen.getByText(/não envia convite ao colaborador/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Convocar em/i })).not.toBeInTheDocument();

    await userEvent.click(botao);

    await waitFor(() =>
      expect(screen.getAllByRole("status").some((item) => /não envia convite ao colaborador/i.test(item.textContent ?? ""))).toBe(true));
  });

  it("bloqueia o botão durante a requisição e trata repetição como já registrada (H08)", async () => {
    let liberar: (valor: unknown) => void = () => undefined;
    abFetchMock.mockImplementation(async (_auth: unknown, caminho: string, init?: RequestInit) => {
      if (caminho === "/extras/convocacoes" && init?.method === "POST") {
        return new Promise((resolve) => { liberar = resolve; });
      }
      if (caminho === "/extras") return { extras: [EXTRA] };
      if (caminho === "/produtividade") return { funcoes: [] };
      return { disponivel: false, motivo: "Sem refeições.", refeicoes: 0 };
    });

    render(<Escalas />);
    const botao = await screen.findByRole("button", { name: /Registrar convocação em/i });
    await userEvent.click(botao);
    expect(botao).toBeDisabled();

    liberar({ convocacao: { id: "c1", status: "prevista" }, custo: 200, criado: false, comunicacao: { enviada: false, canal: null } });
    await waitFor(() => expect(screen.getAllByRole("status").some((item) => /já estava registrada/i.test(item.textContent ?? ""))).toBe(true));
    expect(botao).toBeEnabled();
  });
});
