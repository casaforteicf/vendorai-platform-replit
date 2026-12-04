import { describe, expect, it, vi } from "vitest";
import { carregarFonte, estadasEmCheckIn, reservasPrevistas } from "./hotel-dashboard-dados";

const headers = { Authorization: "Bearer token" };

function resposta(corpo: unknown, status = 200) {
  return {
    ok: status < 400,
    status,
    json: async () => corpo,
  } as unknown as Response;
}

describe("carregarFonte", () => {
  it.each([401, 403, 500, 503])("marca HTTP %i como indisponível com o status", async (status) => {
    const resultado = await carregarFonte("/x", headers, (async () => resposta({}, status)) as typeof fetch);
    expect(resultado).toEqual({ estado: "indisponivel", erro: { status, mensagem: `HTTP ${status}` } });
  });

  it("marca falha de rede como indisponível sem status HTTP", async () => {
    const buscar = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
    const resultado = await carregarFonte("/x", headers, buscar);
    expect(resultado).toEqual({ estado: "indisponivel", erro: { status: null, mensagem: "Falha de rede" } });
  });

  it("marca corpo inválido como indisponível em vez de lista vazia", async () => {
    const buscar = (async () => ({
      ok: true,
      status: 200,
      json: async () => { throw new SyntaxError("Unexpected token"); },
    })) as unknown as typeof fetch;
    const resultado = await carregarFonte("/x", headers, buscar);
    expect(resultado).toEqual({ estado: "indisponivel", erro: { status: 200, mensagem: "Resposta inválida" } });
  });

  it("trata resposta nula como indisponível", async () => {
    const resultado = await carregarFonte("/x", headers, (async () => resposta(null)) as typeof fetch);
    expect(resultado).toEqual({ estado: "indisponivel", erro: { status: 200, mensagem: "Resposta vazia" } });
  });

  it("preserva lista vazia legítima como sucesso", async () => {
    const resultado = await carregarFonte("/x", headers, (async () => resposta([])) as typeof fetch);
    expect(resultado).toEqual({ estado: "ok", dados: [] });
  });

  it("envia o cabeçalho de autorização e desabilita cache", async () => {
    const buscar = vi.fn(async () => resposta([]));
    await carregarFonte("/x", headers, buscar as unknown as typeof fetch);
    expect(buscar).toHaveBeenCalledWith("/x", { headers, cache: "no-store" });
  });
});

describe("ocupação do painel", () => {
  const hoje = "2026-12-03";
  const estadias = [
    { id: "a", status: "checked_in", arrival_date: "2026-12-01", departure_date: "2026-12-05" },
    { id: "b", status: "reserved", arrival_date: "2026-12-02", departure_date: "2026-12-06" },
    { id: "c", status: "checked_out", arrival_date: "2026-11-28", departure_date: "2026-12-02" },
    { id: "d", status: "cancelled", arrival_date: "2026-12-02", departure_date: "2026-12-04" },
    { id: "e", status: "reserved", arrival_date: "2026-12-10", departure_date: "2026-12-12" },
  ];

  it("conta como check-in apenas quem já entrou e ainda não saiu", () => {
    expect(estadasEmCheckIn(estadias, hoje)).toBe(1);
  });

  it("conta como prevista apenas reserva sem check-in com saída futura", () => {
    expect(reservasPrevistas(estadias, hoje)).toBe(2);
  });

  it("na virada do dia, a saída de hoje libera o quarto e a entrada de hoje passa a contar", () => {
    const virada = [
      { id: "sai", status: "checked_in", arrival_date: "2026-12-01", departure_date: "2026-12-03" },
      { id: "entra", status: "checked_in", arrival_date: "2026-12-03", departure_date: "2026-12-04" },
    ];
    expect(estadasEmCheckIn(virada, "2026-12-03")).toBe(1);
    expect(estadasEmCheckIn(virada, "2026-12-04")).toBe(0);
  });

  it("não confunde presença efetiva com reserva prevista", () => {
    const soPrevista = [{ id: "p", status: "reserved", arrival_date: "2026-12-03", departure_date: "2026-12-04" }];
    expect(estadasEmCheckIn(soPrevista, hoje)).toBe(0);
    expect(reservasPrevistas(soPrevista, hoje)).toBe(1);
  });
});
