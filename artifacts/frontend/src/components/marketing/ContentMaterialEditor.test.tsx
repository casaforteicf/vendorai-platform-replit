import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ContentMaterialEditor from "./ContentMaterialEditor";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const baseProps = {
  tenantId: "tenant-a",
  contentGenerationId: "gen-1",
  variationIndex: 0,
  contentType: "feed",
  assets: [],
  onClose: vi.fn(),
  onTextSaved: vi.fn(),
  onImageChanged: vi.fn(),
};

describe("ContentMaterialEditor", () => {
  it("mostra legenda e hashtags da peça e salva só o que mudou", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, approvalReset: 0 }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ContentMaterialEditor
        {...baseProps}
        variation={{ caption: "Legenda antiga", hashtags: ["#a"], imageUrl: "/objects/x.jpg" }}
        onTextSaved={vi.fn()}
      />,
    );

    const caption = screen.getByDisplayValue("Legenda antiga");
    fireEvent.change(caption, { target: { value: "Legenda corrigida" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar texto/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/tenants/tenant-a/content/gen-1/variations/0/text");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toEqual({ caption: "Legenda corrigida" });
  });

  it("não habilita salvar quando o texto não mudou", () => {
    vi.stubGlobal("fetch", vi.fn());

    render(
      <ContentMaterialEditor
        {...baseProps}
        variation={{ caption: "Igual", hashtags: [] }}
      />,
    );

    expect(screen.getByRole("button", { name: /salvar texto/i })).toBeDisabled();
    expect(screen.getByText(/sem alterações de texto/i)).toBeInTheDocument();
  });

  it("oferece trocar imagem por upload, biblioteca ou IA", () => {
    vi.stubGlobal("fetch", vi.fn());

    render(
      <ContentMaterialEditor
        {...baseProps}
        variation={{ caption: "Peça", hashtags: [], imageUrl: "/objects/atual.jpg" }}
      />,
    );

    expect(screen.getByRole("button", { name: /trocar imagem/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /escolher da biblioteca/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /gerar outra com ia/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /remover imagem 1/i })).toBeInTheDocument();
  });

  it("envia a orientação do usuário ao regenerar a imagem com IA", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, imageUrl: "/api/storage/objects/x.jpg" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ContentMaterialEditor
        {...baseProps}
        variation={{ caption: "Peça", hashtags: [], imageUrl: "/objects/atual.jpg" }}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/troque o texto da imagem/i), {
      target: { value: "troque o texto para Pacotes 2027" },
    });
    fireEvent.click(screen.getByRole("button", { name: /gerar outra com ia/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/tenants/tenant-a/content/gen-1/variations/0/regenerate-image");
    expect(JSON.parse(String(init.body))).toMatchObject({ observations: "troque o texto para Pacotes 2027" });
  });
})
