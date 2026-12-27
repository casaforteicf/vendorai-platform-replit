import { beforeAll, expect, it, vi } from "vitest";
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



it("adiciona e renomeia setor no rascunho",async()=>{
  sessionStorage.clear();
  const estado=estadoInicial("2099-01-01");
  vi.stubGlobal("fetch",vi.fn(async()=>respostaHttp({config:{state:estado,version:1}})));
  const view=render(<HotelEscalas/>);
  try{
    await screen.findByText("Escala nominal");
    const clicar=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
    const preencher=(campo:string,value:string)=>fireEvent.change(screen.getByLabelText(campo),{target:{value}});
    clicar("Setores e campos");
    preencher("Setor","Bar da Piscina");
    preencher("Turno","Tarde");
    clicar("Adicionar setor ou turno");
    clicar("Editar Bar da Piscina Tarde");
    preencher("Setor","Bar externo");
    clicar("Aplicar edição");
    expect(screen.getByRole("button",{name:"Editar Bar externo Tarde"})).toBeTruthy();
  }finally{view.unmount();vi.unstubAllGlobals();}
});
