import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import AgendaCardapios from "./AgendaCardapios";
import { abFetch } from "@/lib/ab/http";
vi.mock("@/lib/ab/http", () => ({
  abFetch: vi.fn(async () => ({ disponivel: true, ids: ["1"] })),
  mensagemApi: String,
}));
vi.mock("@/lib/ab/client", () => ({
  listarCardapios: async () => [],
  listarFichas: async () => [],
  listarInsumos: async () => [],
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("cria um evento avulso sem editar a matriz nem gravar automaticamente", async () => {
  render(
    <AgendaCardapios
      auth={{ tenantId: "hotel", token: "teste" }}
      data="2026-12-27"
      servicos={[]}
      selecionar={vi.fn()}
      recarregar={vi.fn()}
    />,
  );
  fireEvent.click(await screen.findByText("Novo evento"));
  const digitar = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  digitar("Nome do evento", "Recepção");
  digitar("Horário", "18:30");
  digitar("Adultos equivalentes", "40");
  digitar("Nome do cardápio", "Mexicano");
  fireEvent.click(screen.getByText("Aplicar alterações"));
  expect(abFetch).toHaveBeenCalledTimes(1);
  expect(vi.mocked(abFetch).mock.calls[0]![1]).toBe("/agenda-dia");
  fireEvent.click(screen.getByText("Salvar rascunho"));
  await waitFor(() => expect(abFetch).toHaveBeenCalledTimes(2));
  const [, url, init] = vi.mocked(abFetch).mock.calls[1]!;
  expect(url).toBe("/agenda-dia");
  expect(JSON.parse(String(init?.body)).eventos[0]).toMatchObject({
    ativo: false,
    hora: "18:30",
    base: 40,
    servico: "evento",
    menu: { nome: "Mexicano", pratos: [] },
  });
});
it("mantém a agenda fechada quando o banco ainda não recebeu a coluna", async () => {
  vi.mocked(abFetch).mockResolvedValueOnce({ disponivel: false });
  render(
    <AgendaCardapios
      auth={{ tenantId: "hotel", token: "teste" }}
      data="2026-12-27"
      servicos={[]}
      selecionar={vi.fn()}
      recarregar={vi.fn()}
    />,
  );
  expect(await screen.findByText(/Agenda em atualização/)).toBeTruthy();
  expect(screen.queryByText("Novo evento")).toBeNull();
  expect(abFetch).toHaveBeenCalledTimes(1);
});
it("exibe a programação, troca a data e permite abrir o cardápio pelo horário", async () => {
  const selecionar = vi.fn();
  render(
    <AgendaCardapios
      hotel="AJ Thermas Iraí"
      auth={{ tenantId: "hotel", token: "teste" }}
      data="2026-12-31"
      servicos={[
        { chave: "cafe_manha", rotulo: "Café da manhã", horario: "07:00", base: 85 },
        { chave: "jantar", rotulo: "Jantar", horario: "19:30", base: 85 },
      ]}
      selecionar={selecionar}
      recarregar={vi.fn()}
    />,
  );
  expect(await screen.findByText("Programação")).toBeVisible();
  expect(screen.getByText("THERMAS IRAÍ")).toBeVisible();
  fireEvent.click(screen.getByLabelText("Próximo dia"));
  expect(selecionar).toHaveBeenCalledWith("2027-01-01");
  fireEvent.click(screen.getByText("07:00"));
  expect(screen.getByText("‹ Eventos do dia")).toBeVisible();
  expect(screen.getByText("Pratos · 0")).toBeVisible();
  expect(screen.getByText("Salvar rascunho")).toBeVisible();
  expect(screen.getByText("Usar nesta data")).toBeVisible();
});
