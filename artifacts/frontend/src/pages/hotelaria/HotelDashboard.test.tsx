import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { tenantId: "hotel-1" }, token: "token-de-teste" }),
}));
vi.mock("./HotelSectorNav", () => ({ default: () => null }));
vi.mock("wouter", async () => {
  const React = await import("react");
  return {
    Link: (props: any) =>
      React.createElement("a", props, props.children),
    useLocation: () => ["/hotelaria", () => undefined],
  };
});

import HotelDashboard from "./HotelDashboard";

const hoje = () => {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const deslocar = (dias: number) => {
  const data = new Date();
  data.setDate(data.getDate() + dias);
  return new Date(data.getTime() - data.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

type Resposta = { status?: number; corpo?: unknown };

function respostaHttp(corpo: unknown, status = 200) {
  return {
    ok: status < 400,
    status,
    json: async () => corpo,
    text: async () => JSON.stringify(corpo),
  } as unknown as Response;
}

/** Fetch roteado por trecho da URL; rota não mapeada responde 404. */
function fetchDe(rotas: Record<string, Resposta>) {
  return vi.fn(async (entrada: RequestInfo | URL) => {
    const url = String(entrada);
    const rota = Object.keys(rotas).find((chave) => url.includes(chave));
    const resposta = rota ? rotas[rota]! : { status: 404, corpo: { error: "rota não mapeada" } };
    if (resposta.status && resposta.status >= 400) {
      return respostaHttp(resposta.corpo ?? {}, resposta.status);
    }
    return respostaHttp(resposta.corpo, 200);
  });
}

const RESERVAS = [
  { id: "r1", status: "checked_in", arrival_date: deslocar(-1), departure_date: deslocar(1) },
  { id: "r2", status: "reserved", arrival_date: deslocar(1), departure_date: deslocar(3) },
  { id: "r3", status: "checked_out", arrival_date: deslocar(-5), departure_date: deslocar(-1) },
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Painel da Hotelaria — indicadores", () => {
  it("mostra a fonte indisponível com o motivo, mantém as demais e separa check-in de reserva prevista", async () => {
    vi.stubGlobal("fetch", fetchDe({
      "/hotelaria/hospedagem/quartos": { status: 500 },
      "/hotelaria/hospedagem/reservas": { corpo: RESERVAS },
      "/hotelaria/hospedagem/contas": { corpo: [] },
      "/ab/fichas-tecnicas": { corpo: { fichas: [{ id: "f1", ativo: true }] } },
      "/ab/cardapios": { corpo: { cardapios: [] } },
    }));

    render(<HotelDashboard />);

    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent(/não foi possível consultar quartos/i);
    expect(within(alerta).getByText("Quartos: HTTP 500")).toBeInTheDocument();

    // Presença efetiva e previsão são indicadores distintos (H02).
    expect(screen.getByText(/1 estada\(s\) em check-in/)).toBeInTheDocument();
    expect(screen.getByText(/1 reserva\(s\) prevista\(s\)/)).toBeInTheDocument();
    expect(screen.queryByText(/ocupado\(s\) hoje/)).not.toBeInTheDocument();

    // Quartos sem resposta não viram zero.
    expect(screen.getAllByText(/Quartos indisponível \(HTTP 500\)/).length).toBeGreaterThan(0);
    expect(screen.getByText("Quartos para limpar/inspecionar").parentElement).toHaveTextContent("—");

    // Resposta 200 vazia é zero legítimo, não indisponibilidade.
    expect(screen.getByText(/0 cardápio\(s\) hoje/)).toBeInTheDocument();
    expect(screen.getByText("Contas abertas").parentElement).toHaveTextContent("0");
  });

  it("recarrega ao tentar novamente e preserva os resultados que já estavam válidos", async () => {
    const quartosComFalha = fetchDe({
      "/hotelaria/hospedagem/quartos": { status: 503 },
      "/hotelaria/hospedagem/reservas": { corpo: RESERVAS },
      "/hotelaria/hospedagem/contas": { corpo: [] },
      "/ab/fichas-tecnicas": { corpo: { fichas: [] } },
      "/ab/cardapios": { corpo: { cardapios: [] } },
    });
    vi.stubGlobal("fetch", quartosComFalha);
    render(<HotelDashboard />);
    await screen.findByRole("alert");

    vi.stubGlobal("fetch", fetchDe({
      "/hotelaria/hospedagem/quartos": {
        corpo: [
          { id: "q1", status: "active", housekeeping_status: "clean" },
          { id: "q2", status: "active", housekeeping_status: "dirty" },
          { id: "q3", status: "maintenance", housekeeping_status: "clean" },
        ],
      },
      "/hotelaria/hospedagem/reservas": { corpo: RESERVAS },
      "/hotelaria/hospedagem/contas": { corpo: [] },
      "/ab/fichas-tecnicas": { corpo: { fichas: [] } },
      "/ab/cardapios": { corpo: { cardapios: [] } },
    }));

    await userEvent.click(screen.getByRole("button", { name: /tentar novamente/i }));

    expect(await screen.findByText(/2 quarto\(s\) ativo\(s\)/)).toBeInTheDocument();
    expect(screen.getByText(/1 em manutenção/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // Resultado de reservas continua o mesmo depois do recarregamento.
    expect(screen.getByText(/1 estada\(s\) em check-in/)).toBeInTheDocument();
  });

  it("aponta o atalho de nova reserva para o formulário da recepção (H07)", async () => {
    vi.stubGlobal("fetch", fetchDe({}));
    render(<HotelDashboard />);
    const atalho = screen.getByRole("link", { name: /nova reserva \/ check-in/i });
    expect(atalho).toHaveAttribute("href", "/hotelaria/hospedagem#nova-reserva");
  });
});
