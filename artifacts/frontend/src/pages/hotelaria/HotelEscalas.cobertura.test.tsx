import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { estadoInicial } from "@/lib/escala-ab";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { tenantId: "hotel-1", id: "user-1" }, token: "token-de-teste" }),
}));
vi.mock("./HotelSectorNav", () => ({ default: () => null }));
vi.mock("wouter", async () => {
  const React = await import("react");
  return {
    Link: (props: any) => React.createElement("a", props, props.children),
    useLocation: () => ["/hotelaria", () => undefined],
  };
});

import HotelEscalas from "./HotelEscalas";

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute("open", "");
      (this as unknown as { open: boolean }).open = true;
    };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute("open");
      (this as unknown as { open: boolean }).open = false;
      this.dispatchEvent(new Event("close"));
    };
  }
});

function respostaHttp(corpo: unknown, status = 200) {
  return {
    ok: status < 400,
    status,
    json: async () => corpo,
  } as unknown as Response;
}

function estadoComCobertura() {
  const estado = estadoInicial("2026-12-01");
  estado.staff = [{
    name: "FIXO", role: "Cozinheiro", sector: "Cozinha", shift: "M", regime: "5x2 integral",
    start: "07:30", breakStart: "11:30", breakEnd: "12:30", end: "16:54", sunday: 1,
    schedule: estado.days.map(() => "T"),
  }];
  estado.days[0]!.targets = [2, 0, 0, 0, 0, 0, 0, 0];
  return estado;
}

describe("HotelEscalas — editar ocupação por período", () => {
  it("abre a equipe e demanda, adiciona extra em período específico e mostra na cobertura", async () => {
    const usuario = userEvent.setup();
    const estado = estadoComCobertura();
    vi.stubGlobal("fetch", vi.fn(async () => respostaHttp({ config: { state: estado, version: 1 } })));

    render(<HotelEscalas />);
    await screen.findByText("Escala nominal");
    await usuario.click(screen.getByRole("button", { name: "Cobertura" }));
    await screen.findByText("Cobertura horária");

    const coluna = document.querySelector('button[aria-haspopup="dialog"][aria-label^="08:00"]');
    expect(coluna).not.toBeNull();
    await usuario.click(coluna!);

    const dialogo = await screen.findByRole("dialog", { name: /Equipe e demanda · 01\/12 · 08:00–08:30/ });
    await usuario.click(within(dialogo).getAllByRole("button", { name: "+ Extra" })[0]!);

    await usuario.type(within(dialogo).getByLabelText("Nome"), "EXTRA TESTE");
    await usuario.type(within(dialogo).getByLabelText("Função"), "Auxiliar");
    await usuario.click(within(dialogo).getByRole("radio", { name: "Período específico" }));
    const entradas = within(dialogo).getAllByLabelText(/Entrada/);
    const saidas = within(dialogo).getAllByLabelText(/Saída/);
    await usuario.clear(entradas[entradas.length - 1]!);
    await usuario.type(entradas[entradas.length - 1]!, "08:00");
    await usuario.clear(saidas[saidas.length - 1]!);
    await usuario.type(saidas[saidas.length - 1]!, "09:00");

    await usuario.click(within(dialogo).getByRole("button", { name: "Adicionar extra" }));

    expect(await within(dialogo).findByText("EXTRA TESTE")).toBeInTheDocument();
    expect(within(dialogo).getByText(/08:00–09:00/)).toBeInTheDocument();

    await usuario.click(within(dialogo).getByRole("button", { name: "Agenda do dia" }));
    const agenda = await screen.findByRole("dialog", { name: /Agenda de trabalho · 01\/12 · 08:00–08:30/ });
    expect(within(agenda).getByText("FIXO")).toBeInTheDocument();
    expect(within(agenda).getByText("EXTRA TESTE")).toBeInTheDocument();
    await usuario.click(within(agenda).getByRole("button", { name: "Fechar" }));
  });
});
