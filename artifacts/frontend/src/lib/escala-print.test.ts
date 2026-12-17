import { describe, expect, it } from "vitest";
import { estadoInicial, type EscalaStaff, type EscalaState } from "./escala-ab";
import { htmlCompleta, htmlEscala, htmlFolgas } from "./escala-print";

function pessoa(over: Partial<EscalaStaff> & { name: string; sector: string }): EscalaStaff {
  return {
    role: "Auxiliar",
    shift: "M",
    regime: "5x2 integral",
    start: "06:00",
    breakStart: "10:00",
    breakEnd: "11:00",
    end: "15:24",
    sunday: 1,
    schedule: [],
    ...over,
  };
}

function base(): EscalaState {
  const estado = estadoInicial("2026-11-01");
  estado.staff = [
    pessoa({ name: "ANA <script>", sector: "Salão", schedule: estado.days.map((_, d) => (d % 7 === 2 ? "F" : "T")) }),
    pessoa({ name: "BRUNO", sector: "Quiosque", shift: "M", schedule: estado.days.map(() => "T") }),
  ];
  return estado;
}

describe("AJEscala — impressão", () => {
  it("gera a escala do mês com nomes, dias e folgas", () => {
    const html = htmlEscala(base(), "Salão");
    expect(html).toContain("Escala A&amp;B");
    expect(html).toContain("novembro de 2026");
    expect(html).toContain("ANA &lt;script&gt;");
    expect(html).toContain("Salão");
    expect(html).toContain("03<small>");
    expect(html).toContain(">F</td>");
    expect(html).not.toContain("BRUNO");
    expect(html).not.toContain("Quiosque");
  });

  it("imprime todos os setores quando o filtro é Todos", () => {
    const html = htmlEscala(base(), "Todos");
    expect(html).toContain("ANA &lt;script&gt;");
    expect(html).toContain("BRUNO");
    expect((html.match(/class="setor"/g) ?? []).length).toBe(2);
  });

  it("gera o mapa de folgas com datas e total do setor", () => {
    const html = htmlFolgas(base(), "Salão");
    expect(html).toContain("Folgas — novembro de 2026");
    expect(html).toContain("ANA &lt;script&gt;");
    expect(html).toContain("03/11 TER");
    expect(html).toContain("24/11 TER");
    expect(html).toContain("Total do setor");
    expect(html).toContain(">4</td>");
    expect(html).not.toContain("BRUNO");
  });

  it("limita o período sem imprimir alertas de gestão", () => {
    const periodo = { inicio: 16, fim: 30 };
    const html = htmlEscala(base(), "Salão", periodo);
    expect(html).not.toContain("15<small>");
    expect(html).toContain("30<small>");
    expect(html).not.toContain('class="aviso"');
    expect(html).toContain("2 folga(s)");
    const dia = htmlFolgas(base(), "Salão", { inicio: 17, fim: 17 });
    expect(dia).toContain("17/11 TER");
    expect(dia).not.toContain("24/11 TER");
    expect(() => htmlEscala(base(), "Todos", { inicio: 2, fim: 1 })).toThrow();
  });

  it("mostra o status de aprovação", () => {
    expect(htmlEscala(base())).toContain("RASCUNHO");
    const aprovado = base();
    aprovado.approval = { status: "aprovado", by: "teste" };
    expect(htmlEscala(aprovado)).toContain("APROVADO");
  });

  it("não vaza HTML dos nomes", () => {
    const html = htmlEscala(base(), "Salão");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("marca o dia com horário ajustado e lista a exceção por data", () => {
    const estado = base();
    estado.staff[0]!.overrides = { "2026-11-02": { start: "08:00", end: "12:00" } };
    const html = htmlEscala(estado, "Salão");
    expect(html).toContain("T*</td>");
    expect(html).toContain("Ajustes de horário por data");
    expect(html).toContain("02/11 SEG");
    expect(html).toContain("08:00");
    expect(html).toContain("T* = horário ajustado na data.");
  });

  it("marca e lista ajustes também na escala completa", () => {
    const estado = base();
    estado.staff[0]!.overrides = { "2026-11-02": { start: "08:00", end: "12:00" } };
    const html = htmlCompleta(estado, 7, false);
    expect(html).toContain("T*</td>");
    expect(html).toContain("Ajustes de horário por data");
    expect(html).toContain("Exceções por data");
  });
});
