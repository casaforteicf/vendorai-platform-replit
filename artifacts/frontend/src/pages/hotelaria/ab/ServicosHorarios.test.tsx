import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ServicosHorarios from "./ServicosHorarios";

const session = vi.hoisted(() => ({ user: { tenantId: "hotel1" }, token: "test" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => session }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); session.user.tenantId = "hotel1"; });

it("bloqueia a gravação após falha e permite nova leitura", async () => {
  const api = vi.fn().mockResolvedValueOnce(Response.json({}, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ servicos: [{ chave: "jantar", rotulo: "Ceia", ativo: true }] }));
  vi.stubGlobal("fetch", api);
  render(<ServicosHorarios />);
  await screen.findByRole("alert");
  const salvar = screen.getByRole("button", { name: "Salvar" });
  expect(salvar).toBeDisabled();
  fireEvent.click(salvar);
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Tentar novamente"));
  await screen.findByDisplayValue("Ceia");
  expect(salvar).toBeEnabled();
});

it("persiste a edição no hotel correto e descarta o rascunho ao trocar de hotel", async () => {
  let servicos = [{ chave: "almoco", rotulo: "Almoço", ativo: true }];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes("/hotel2/")) return Response.json({ servicos: [{ chave: "jantar", rotulo: "Jantar", ativo: true }] });
    if (init.method === "PUT") servicos = JSON.parse(String(init.body)).servicos;
    return Response.json({ servicos });
  }));
  const view = render(<ServicosHorarios />);
  fireEvent.change(await screen.findByDisplayValue("Almoço"), { target: { value: "Buffet" } });
  fireEvent.click(screen.getByText("Salvar"));
  await screen.findByText(/Nomes e horários salvos/);
  view.unmount();
  const nova = render(<ServicosHorarios />);
  await screen.findByDisplayValue("Buffet");
  session.user.tenantId = "hotel2";
  nova.rerender(<ServicosHorarios />);
  await screen.findByDisplayValue("Jantar");
  expect(screen.queryByDisplayValue("Buffet")).toBeNull();
});
