import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { estadoInicial, type EscalaState } from "@/lib/escala-ab";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { tenantId: "hotel-1", id: "user-1" }, token: "token-de-teste" }),
}));
vi.mock("./HotelSectorNav", () => ({ default: () => null }));
vi.mock("wouter", async () => {
  const React = await import("react");
  return {
    Link: (props: any) => React.createElement("a", props, props.children),
    useLocation: () => ["/hotelaria/escalas", () => undefined],
  };
});

import HotelEscalas from "./HotelEscalas";

function respostaHttp(corpo: unknown, status = 200) {
  return {
    ok: status < 400,
    status,
    json: async () => corpo,
  } as unknown as Response;
}

function estadoComPessoa(nome: string): EscalaState {
  const estado = estadoInicial("2026-12-01");
  estado.staff.push({
    name: nome,
    role: "Cozinheiro",
    sector: "Cozinha",
    shift: "M",
    regime: "5x2 integral",
    start: "07:30",
    breakStart: "11:30",
    breakEnd: "12:30",
    end: "16:54",
    sunday: 1,
    schedule: Array.from({ length: 35 }, (_, d) => (d % 7 === 0 ? "F" : "T")),
  });
  return estado;
}

const ID_HISTORICO = "11111111-1111-1111-1111-111111111111";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Escalas — histórico", () => {
  it("visualiza a versão histórica sem restaurar nem alterar a escala atual", async () => {
    const historico = estadoComPessoa("Pessoa Histórica");
    const atual = estadoComPessoa("Pessoa Atual");
    const fetchMock = vi.fn(async (entrada: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(entrada);
      if (url.endsWith("/historico")) {
        return respostaHttp({
          versoes: [{
            id: ID_HISTORICO,
            version: 1,
            createdAt: "2026-12-10T12:00:00.000Z",
            colaboradores: 1,
            inicio: "2026-12-01",
          }],
        });
      }
      if (url.endsWith(`/historico/${ID_HISTORICO}`)) {
        return respostaHttp({ versao: { id: ID_HISTORICO, version: 1, state: historico } });
      }
      if (url.endsWith("/hotelaria/escalas")) {
        return respostaHttp({ config: { version: 2, state: atual } });
      }
      return respostaHttp({ error: "rota não mapeada" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const usuario = userEvent.setup();
    render(<HotelEscalas />);

    await screen.findByText("Planejamento de equipe e folgas");
    await usuario.click(screen.getByRole("button", { name: "Histórico" }));

    expect(screen.queryByRole("button", { name: "Restaurar" })).not.toBeInTheDocument();
    await usuario.click(await screen.findByRole("button", { name: "Visualizar" }));

    const dialogo = await screen.findByRole("dialog", { name: /Versão v1/i });
    expect(within(dialogo).getByText(/Somente leitura/)).toBeInTheDocument();
    expect(await within(dialogo).findByText("Pessoa Histórica")).toBeInTheDocument();
    expect(within(dialogo).queryByText("Pessoa Atual")).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).includes("/restaurar") && init?.method === "POST")).toBe(false);
  });
});
