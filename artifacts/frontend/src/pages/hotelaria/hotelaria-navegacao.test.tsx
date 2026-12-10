import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

const estado = vi.hoisted(() => ({ local: "/hotelaria/restaurante/ocupacao/importar-imagem" }));

vi.mock("wouter", async () => {
  const React = await import("react");
  return {
    Link: (props: any) => React.createElement("a", props, props.children),
    useLocation: () => [estado.local, () => undefined],
  };
});

import HotelariaSidebar from "./HotelariaSidebar";
import HotelSectorNav from "./HotelSectorNav";

function navegarPara(local: string) {
  estado.local = local;
}

function linksRestaurante() {
  return within(screen.getByRole("navigation", { name: "Navegação do Restaurante" }));
}

describe("Navegação do layout da Hotelaria", () => {
  it("destaca a tela filha de importação no menu de A&B", () => {
    navegarPara("/hotelaria/restaurante/ocupacao/importar-imagem");
    render(<HotelariaSidebar />);
    expect(linksRestaurante().getByRole("link", { name: "Importar ocupação (imagem)" }))
      .toHaveAttribute("aria-current", "page");
    expect(linksRestaurante().getByRole("link", { name: "Ocupação" }))
      .not.toHaveAttribute("aria-current");
  });

  it("mantém o alias legado no mesmo item do menu", () => {
    navegarPara("/hotelaria/ab/ocupacao/importar-imagem");
    render(<HotelariaSidebar />);
    expect(linksRestaurante().getByRole("link", { name: "Importar ocupação (imagem)" }))
      .toHaveAttribute("aria-current", "page");
  });

  it("destaca a importação de receita em vez da tela pai", () => {
    navegarPara("/hotelaria/restaurante/receitas/importar");
    render(<HotelariaSidebar />);
    expect(linksRestaurante().getByRole("link", { name: "Importar receita (PDF)" }))
      .toHaveAttribute("aria-current", "page");
    expect(linksRestaurante().getByRole("link", { name: "Fichas técnicas" }))
      .not.toHaveAttribute("aria-current");
  });

  it("marca somente um item A&B como página atual", () => {
    navegarPara("/hotelaria/restaurante/ocupacao/importar-imagem");
    render(<HotelariaSidebar />);
    const atuais = linksRestaurante().getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
    expect(atuais).toHaveLength(1);
    expect(atuais[0]).toHaveTextContent("Importar ocupação (imagem)");
  });

  it("informa o setor ativo da Hotelaria", () => {
    navegarPara("/hotelaria/hospedagem");
    render(<HotelSectorNav />);
    expect(screen.getByRole("link", { name: "Hospedagem" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Visão geral" })).not.toHaveAttribute("aria-current");
  });

  it("mantém o alias legado da recepção no setor de Hospedagem", () => {
    navegarPara("/hotelaria/recepcao");
    render(<HotelSectorNav />);
    expect(screen.getByRole("link", { name: "Hospedagem" })).toHaveAttribute("aria-current", "page");
  });
});
