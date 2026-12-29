import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import VideoEdicaoPage from "./VideoEdicaoPage";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { tenantId: "demo" } }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

it.each(["", "?mediaAssetId=missing"])("mantém o editor acessível %s", async query => {
  window.history.replaceState(null, "", "/content-studio/video/edicao" + query);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ assets: [], identities: [] })));
  await act(async () => { render(<VideoEdicaoPage />); });
  if (query) expect(await screen.findByRole("button", { name: "Escolher outro vídeo" })).toBeTruthy();
  expect(screen.getByText("Edição e finalização profissional")).toBeTruthy();
});
