import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { estadoInicial } from "../../../lib/escala-ab";
import type { EscalaState } from "../../../lib/escala-ab";
import PlanejarJornada from "./PlanejarJornada";

function estadoComFalha() {
  const estado = estadoInicial("2026-12-01");
  estado.days[0]!.targets = [1, 0, 0, 0, 0, 0, 0, 0];
  estado.staff = [{
    name: "A", role: "Cozinheiro", sector: "Cozinha", shift: "M", regime: "5x2 integral",
    start: "10:00", breakStart: "", breakEnd: "", end: "18:24", sunday: 1,
    schedule: estado.days.map(() => "T"),
  }];
  return estado;
}

describe("PlanejarJornada", () => {
  it("analisa o dia, mostra os ajustes e aplica o estado proposto", async () => {
    const usuario = userEvent.setup();
    const estado = estadoComFalha();
    const aplicar = vi.fn();
    vi.spyOn(window, "confirm").mockReturnValue(true);

    render(<PlanejarJornada estado={estado} d={0} hoje="2026-12-01" bloqueado={false} aplicar={aplicar} />);

    await usuario.click(screen.getByRole("button", { name: /Otimizar horários de 01\/12/ }));
    expect(await screen.findByText("Ajustes sugeridos")).toBeInTheDocument();
    expect(screen.getByText("Tempo sem cobertura")).toBeInTheDocument();
    expect(screen.getByText("A")).toBeInTheDocument();

    await usuario.click(screen.getByRole("button", { name: "Aplicar ajustes ao rascunho" }));
    expect(aplicar).toHaveBeenCalledTimes(1);
    const aplicado = aplicar.mock.calls[0]![0] as EscalaState;
    expect(aplicado.staff[0]!.overrides?.["2026-12-01"]).toBeDefined();
  });

  it("inicia o recorte do mês quando solicitado pelo topo", async () => {
    const onIniciado = vi.fn();
    render(
      <PlanejarJornada
        estado={estadoComFalha()}
        d={0}
        hoje="2026-12-01"
        bloqueado={false}
        aplicar={vi.fn()}
        iniciarAutomatico
        onIniciado={onIniciado}
      />,
    );
    expect(onIniciado).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Elaborado de hoje/)).toBeInTheDocument();
    expect(await screen.findByText("Ajustes sugeridos")).toBeInTheDocument();
  });
});
