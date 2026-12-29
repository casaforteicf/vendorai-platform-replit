import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import VideoAudioStudioPanel from "./VideoAudioStudioPanel";

const navigate = vi.hoisted(() => vi.fn());
vi.mock("wouter", () => ({ useLocation: () => ["/content-studio/video/edicao", navigate] }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { tenantId: "demo" } }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

it.each([200, 400, 403, 404, 500])("permite recuperar vídeo indisponível (HTTP %i)", async status => {
  window.history.replaceState(null, "", "/content-studio/video/edicao?mediaAssetId=missing");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ assets: [] }, { status })));
  render(<VideoAudioStudioPanel />);
  fireEvent.click(await screen.findByRole("button", { name: "Abrir Biblioteca" }));
  expect(navigate).toHaveBeenLastCalledWith("/midias");
  fireEvent.click(screen.getByRole("button", { name: "Escolher outro vídeo" }));
  expect(navigate).toHaveBeenLastCalledWith("/content-studio/video");
});

it("abre a prévia e libera o arquivo ao sair", async () => {
  window.history.replaceState(null, "", "/content-studio/video/edicao?mediaAssetId=video1");
  const revoke = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:preview";
    static revokeObjectURL = revoke;
  });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url === "/api/file"
    ? new Response("video")
    : Response.json({ assets: url.includes("type=video") ? [{ id: "video1", accessUrl: "/api/file" }] : [] })));
  const view = render(<VideoAudioStudioPanel />);
  await screen.findByText("Vídeo original da Biblioteca.");
  expect(view.container.querySelector("video")?.getAttribute("src")).toBe("blob:preview");
  view.unmount();
  expect(revoke).toHaveBeenCalledWith("blob:preview");
});
