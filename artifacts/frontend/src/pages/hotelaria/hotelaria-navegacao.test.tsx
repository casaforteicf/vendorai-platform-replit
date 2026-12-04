import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const estado = vi.hoisted(() => ({ local: "/hotelaria/restaurante/ocupacao/importar-imagem" }));

vi.mock("wouter", async () => {
  const React = await import("react");
  return {
    Link: (props: any) => React.createElement("a", props, props.children),
    useLocation: () => [estado.local, () => undefined],
  };
});

import RestaurantModulesNav from "./RestaurantModulesNav";
import HotelSectorNav from "./HotelSectorNav";

function trigo(local: string) {
  estado.local = local;
}

function migalha() {
  return within(screen.getByRole("navigation", { name: "Você está em" }));
}

describe("Navegação da Hotelaria — item atual", () => {
  it("não deixa a rota pai capturar a filha (H06)", () => {
    trigo("/hotelaria/restaurante/ocupacao/importar-imagem");
    render(<RestaurantModulesNav />);
    expect(migalha().getByText("Importar ocupação (imagem)")).toBeInTheDocument();
    expect(migalha().queryByText("Dashboard gerencial")).not.toBeInTheDocument();
  });

  it("reconhece o alias legado da importação de ocupação", () => {
    trigo("/hotelaria/ab/ocupacao/importar-imagem");
    render(<RestaurantModulesNav />);
    expect(migalha().getByText("Importar ocupação (imagem)")).toBeInTheDocument();
  });

  it("reconhece filhas de receitas sem cair em 'Fichas técnicas'", () => {
    trigo("/hotelaria/restaurante/receitas/importar");
    render(<RestaurantModulesNav />);
    expect(migalha().getByText("Importar receita (PDF)")).toBeInTheDocument();
    expect(migalha().queryByText("Fichas técnicas")).not.toBeInTheDocument();
  });

  it("mantém a rota pai exata como item atual", () => {
    trigo("/hotelaria/restaurante/ocupacao");
    render(<RestaurantModulesNav />);
    expect(migalha().getByText("Ocupação")).toBeInTheDocument();
  });

  it("marca com aria-current apenas o item atual do menu", async () => {
    trigo("/hotelaria/restaurante/ocupacao/importar-imagem");
    render(<RestaurantModulesNav />);
    await userEvent.click(screen.getByRole("button", { name: "Menu Planejamento" }));
    const itens = screen.getAllByRole("menuitem");
    const atual = itens.filter((item) => item.getAttribute("aria-current") === "page");
    expect(atual).toHaveLength(1);
    expect(atual[0]).toHaveTextContent("Importar ocupação (imagem)");
  });

  it("informa aria-current no setor ativo da Hotelaria", () => {
    trigo("/hotelaria/hospedagem");
    render(<HotelSectorNav />);
    expect(screen.getByRole("link", { name: "Hospedagem" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Visão geral" })).not.toHaveAttribute("aria-current");
  });

  it("mantém o alias legado da recepção como setor ativo", () => {
    trigo("/hotelaria/recepcao");
    render(<HotelSectorNav />);
    expect(screen.getByRole("link", { name: "Hospedagem" })).toHaveAttribute("aria-current", "page");
  });
});
