// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import TadCentralRoute from "./TadCentralRoute";

const session = vi.hoisted(() => ({
  user: { tenantId: "a", platformRole: "tenant_admin" }, token: "session-a",
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => session }));
vi.mock("@workspace/api-client-react", () => ({
  getGetTenantQueryKey: vi.fn(), getGetBusinessProfileByTenantQueryKey: vi.fn(),
  useGetTenant: () => ({}), useGetBusinessProfileByTenant: () => ({}),
}));
vi.mock("./TadCentral", () => ({
  default: ({ enabledModules, permittedModules }: {
    enabledModules: string[]; permittedModules: string[];
  }) => <div data-testid="modules">{enabledModules.filter(k => permittedModules.includes(k)).join(",")}</div>,
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  session.user.tenantId = "a";
  session.token = "session-a";
});
const modules = [{ moduleKey: "hotelaria", isEnabled: true }, { moduleKey: "content", isEnabled: true }];
const rights = { permittedModuleKeys: ["hotelaria"] };

it("não abre módulos com permissão inválida e refaz as duas leituras ao tentar de novo", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(modules)).mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json(modules)).mockResolvedValueOnce(Response.json(rights));
  vi.stubGlobal("fetch", fetcher);
  render(<TadCentralRoute />);
  await screen.findByRole("alert");
  expect(screen.getByTestId("modules").textContent).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
  await screen.findByText("hotelaria");
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("não reaproveita permissões ao alternar a empresa", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(modules)).mockResolvedValueOnce(Response.json(rights))
    .mockResolvedValueOnce(Response.json(modules)).mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  const view = render(<TadCentralRoute />);
  await screen.findByText("hotelaria");
  session.user.tenantId = "b";
  session.token = "session-b";
  view.rerender(<TadCentralRoute />);
  expect(screen.getByTestId("modules").textContent).toBe("");
  await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  expect(screen.getByTestId("modules").textContent).toBe("");
});
