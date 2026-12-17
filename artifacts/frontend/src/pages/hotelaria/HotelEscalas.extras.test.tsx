import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
  return { ok: status < 400, status, json: async () => corpo } as unknown as Response;
}

function estadoComVaga() {
  const estado = estadoInicial("2026-12-01");
  estado.days[0]!.targets = [0, 1, 0, 0, 0, 0, 0, 0]; // Cozinha N
  return estado;
}

beforeEach(() => {
  sessionStorage.clear();
});

async function abrirDiaExtras() {
  const usuario = userEvent.setup();
  render(<HotelEscalas />);
  await screen.findByText("Escala nominal");
  await usuario.click(screen.getByRole("button", { name: "Extras" }));
  await usuario.click(screen.getByRole("button", { name: "Abrir extras de 01/12" }));
  const dialogo = await screen.findByRole("dialog");
  return { usuario, dialogo };
}

describe("HotelEscalas — extras cadastrados", () => {
  it("lista o extra já cadastrado e permite adicioná-lo ao turno", async () => {
    const estado = estadoComVaga();
    estado.extraPeople = [{
      name: "EXTRA TESTE", phone: "", role: "Garçom", group: 1, groups: [1],
      days: [0, 1, 2, 3, 4, 5, 6], notes: "",
    }];
    vi.stubGlobal("fetch", vi.fn(async () => respostaHttp({ config: { state: estado, version: 1 } })));
    const { usuario, dialogo } = await abrirDiaExtras();

    expect(within(dialogo).getByText("Extras cadastrados disponíveis")).toBeInTheDocument();
    const seletor = within(dialogo).getByLabelText("Adicionar extra cadastrado para Cozinha N");
    await usuario.selectOptions(seletor, "0");

    expect(await within(dialogo).findByText(/EXTRA TESTE · Garçom/)).toBeInTheDocument();
  });

  it("cadastra e aloca um extra novo apenas com o nome, usando o cabeçalho do turno", async () => {
    const estado = estadoComVaga();
    vi.stubGlobal("fetch", vi.fn(async () => respostaHttp({ config: { state: estado, version: 1 } })));
    const { usuario, dialogo } = await abrirDiaExtras();

    const form = within(dialogo).getByRole("form", { name: "Cadastro rápido de extra em Cozinha N" });
    expect(within(form).queryByText("Funções")).toBeNull();
    expect(within(form).queryByText("1. Setores")).toBeNull();
    expect(within(form).queryByText("2. Turnos")).toBeNull();
    const nome = within(form).getByLabelText("Nome do novo extra para Cozinha N");
    expect(within(dialogo).getByText(/setor, o turno e o horário deste cabeçalho/)).toBeInTheDocument();
    await usuario.type(nome, "NOVO EXTRA");
    await usuario.click(within(dialogo).getByRole("button", { name: "Adicionar extra" }));

    expect(await within(dialogo).findByText(/NOVO EXTRA · Extra/)).toBeInTheDocument();
  });
});
