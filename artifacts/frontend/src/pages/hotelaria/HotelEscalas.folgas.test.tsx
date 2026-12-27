import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import { estadoInicial } from "@/lib/escala-ab";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { role: "admin", tenantId: "hotel-1", id: "user-1" }, token: "token-de-teste" }),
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


describe("Folgas coletivas em rascunho", () => {
  it("mostra o impacto, aplica e desfaz sem escrever no servidor", async () => {
    sessionStorage.clear();
    const estado = estadoInicial("2099-01-01");
    estado.staff = Array.from({length:10}, (_,i)=>({
      name: "Teste "+i, role: "Cozinheiro", sector: "Cozinha", shift: "M", regime: "5x2 integral",
      start: "07:30", breakStart: "11:30", breakEnd: "12:30", end: "16:54", sunday: 1,
      schedule: estado.days.map(() => "T"),
    }));
    const request = vi.fn(async (_url:unknown, _init?:RequestInit) => respostaHttp({config:{state:estado,version:1}}));
    vi.stubGlobal("fetch", request);
    const view = render(<HotelEscalas />);
    try {
      await screen.findByText("Escala nominal");
      const botao = (name:string)=>screen.getByRole("button",{name});
      fireEvent.click(botao("Validação"));
      expect(screen.getByText(/0 após o ajuste · 80 novas folgas/)).toBeTruthy();
      expect(screen.getByText(/Metas zeradas em 31/)).toBeTruthy();
      fireEvent.click(botao("Aplicar na tela sem salvar"));
      expect(screen.queryByText(/Pendências que impedem aprovação e publicação/)).toBeNull();
      fireEvent.click(botao("Desfazer ajuste de folgas"));
      expect(screen.getByText(/0 após o ajuste · 80 novas folgas/)).toBeTruthy();
      expect(request.mock.calls.every(([,init])=>(init?.method??"GET")==="GET")).toBe(true);
    } finally {
      view.unmount();
      vi.unstubAllGlobals();
      sessionStorage.clear();
    }
  },15000);
});
