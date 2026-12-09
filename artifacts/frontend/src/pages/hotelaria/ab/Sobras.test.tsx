import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// A navegação do módulo depende do Router do wouter; o alvo aqui é a tela.
vi.mock("@/pages/hotelaria/RestaurantModulesNav", () => ({ default: () => null }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { tenantId: "hotel-1" }, token: "token-de-teste" }),
}));

const { criarSobraMock, listarInsumosMock } = vi.hoisted(() => ({
  criarSobraMock: vi.fn(),
  listarInsumosMock: vi.fn(),
}));

vi.mock("@/lib/ab/client", () => ({
  criarSobra: criarSobraMock,
  listarInsumos: listarInsumosMock,
  mensagemDoErro: (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)),
}));

import Sobras from "./Sobras";

const INSUMOS = [
  { id: "i-arroz", nome: "Arroz", unidade: "kg", codigo: null },
  { id: "i-bife", nome: "Bife", unidade: "kg", codigo: null },
  { id: "i-salada", nome: "Salada", unidade: "kg", codigo: null },
];

/** Renderiza e espera o catálogo da API chegar — a tela nasce vazia. */
async function renderCarregado() {
  render(<Sobras />);
  await screen.findByLabelText("Peso da sobra de Arroz");
}

describe("Sobras — tela", () => {
  beforeEach(() => {
    criarSobraMock.mockReset();
    criarSobraMock.mockResolvedValue({ id: "sobra-1" });
    listarInsumosMock.mockReset();
    listarInsumosMock.mockResolvedValue(INSUMOS);
  });

  it("renderiza os insumos vindos da API e o botão de registrar", async () => {
    await renderCarregado();

    expect(
      screen.getByRole("heading", { name: "Controle de Sobras e Desperdício" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Arroz")).toBeInTheDocument();
    expect(screen.getByText("Bife")).toBeInTheDocument();
    expect(screen.getByText("Salada")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registrar Sobras" })).toBeInTheDocument();
  });

  it("preenche a data com o dia de hoje", async () => {
    await renderCarregado();

    const campo = screen.getByLabelText(/Data/) as HTMLInputElement;
    expect(campo.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("oferece os três motivos de sobra em cada insumo", async () => {
    await renderCarregado();

    expect(screen.getByLabelText("Motivo da sobra de Arroz")).toBeInTheDocument();
    expect(screen.getAllByRole("option", { name: "Erro de produção" })).toHaveLength(3);
    expect(screen.getAllByRole("option", { name: "Sobra de buffet" })).toHaveLength(3);
    expect(screen.getAllByRole("option", { name: "Validade vencida" })).toHaveLength(3);
  });

  it("avisa quando o catálogo está vazio em vez de mostrar insumo de exemplo", async () => {
    listarInsumosMock.mockResolvedValue([]);
    render(<Sobras />);

    expect(
      await screen.findByText("Nenhum ingrediente cadastrado no Restaurante."),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Peso da sobra de Arroz")).toBeNull();
  });

  it("mostra o nome do arquivo anexado", async () => {
    await renderCarregado();

    await userEvent.upload(
      screen.getByLabelText("Foto de Arroz"),
      new File(["conteudo"], "sobra-arroz.jpg", { type: "image/jpeg" }),
    );

    expect(screen.getByText("sobra-arroz.jpg")).toBeInTheDocument();
  });

  it("não chama a API sem peso informado", async () => {
    await renderCarregado();

    await userEvent.click(screen.getByRole("button", { name: "Registrar Sobras" }));

    expect(screen.getByRole("alert")).toHaveTextContent(/pelo menos um insumo/);
    expect(criarSobraMock).not.toHaveBeenCalled();
  });

  it("exige motivo quando há peso", async () => {
    await renderCarregado();

    await userEvent.type(screen.getByLabelText("Peso da sobra de Arroz"), "2");
    await userEvent.click(screen.getByRole("button", { name: "Registrar Sobras" }));

    expect(screen.getByRole("alert")).toHaveTextContent(/motivo da sobra de: Arroz/);
    expect(criarSobraMock).not.toHaveBeenCalled();
  });

  it("grava via API e limpa os campos", async () => {
    const usuario = userEvent.setup();
    await renderCarregado();

    await usuario.type(screen.getByLabelText("Peso da sobra de Arroz"), "2");
    await usuario.selectOptions(screen.getByLabelText("Motivo da sobra de Arroz"), "sobra_buffet");
    await usuario.click(screen.getByRole("button", { name: "Registrar Sobras" }));

    await waitFor(() => expect(criarSobraMock).toHaveBeenCalledTimes(1));
    const [, entrada] = criarSobraMock.mock.calls[0]!;
    expect(entrada).toMatchObject({
      insumoNome: "Arroz",
      pesoKg: 2,
      motivo: "sobra_buffet",
    });
    expect(entrada).not.toHaveProperty("registradoPor");

    expect(await screen.findByRole("status")).toHaveTextContent(/1 sobra\(s\) registrada\(s\)/);
    expect((screen.getByLabelText("Peso da sobra de Arroz") as HTMLInputElement).value).toBe("");
  });

  it("mantém os campos do insumo que falhou e reporta o erro", async () => {
    criarSobraMock
      .mockRejectedValueOnce(new Error("Já existe uma sobra deste insumo"))
      .mockResolvedValueOnce({ id: "sobra-2" });

    const usuario = userEvent.setup();
    await renderCarregado();

    await usuario.type(screen.getByLabelText("Peso da sobra de Arroz"), "1");
    await usuario.selectOptions(screen.getByLabelText("Motivo da sobra de Arroz"), "erro_producao");
    await usuario.type(screen.getByLabelText("Peso da sobra de Bife"), "3");
    await usuario.selectOptions(screen.getByLabelText("Motivo da sobra de Bife"), "sobra_buffet");
    await usuario.click(screen.getByRole("button", { name: "Registrar Sobras" }));

    await waitFor(() => expect(criarSobraMock).toHaveBeenCalledTimes(2));

    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent(/Falha ao registrar 1 de 2/);
    // O que falhou continua na tela para nova tentativa; o que gravou saiu.
    expect((screen.getByLabelText("Peso da sobra de Arroz") as HTMLInputElement).value).toBe("1");
    expect((screen.getByLabelText("Peso da sobra de Bife") as HTMLInputElement).value).toBe("");
  });
});
