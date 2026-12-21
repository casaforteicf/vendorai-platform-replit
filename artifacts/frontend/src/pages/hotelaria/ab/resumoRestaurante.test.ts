import { expect, it } from "vitest";
import { resumoAtendimentos, totalHospedes } from "./resumoRestaurante";

it("mantém pendente a ocupação incompleta", () => {
  expect(totalHospedes(null)).toBe(null);
  expect(totalHospedes({ adultos: 100, criancas: null })).toBe(null);
  expect(totalHospedes({ adultos: null, criancas: 4 })).toBe(null);
});
it("preserva zero lançado e conta hóspedes sem ponderação", () => {
  expect(totalHospedes({ adultos: 0, criancas: 0 })).toBe(0);
  expect(totalHospedes({ adultos: 100, criancas: 50 })).toBe(150);
});
it("diferencia ausência, previsão parcial e zero confirmado", () => {
  const resumo = (...valores: (number | null)[]) => resumoAtendimentos(valores.map(atendimentosPrevistos => ({ atendimentosPrevistos })));
  expect(resumo()).toEqual({ total: null, parcial: false });
  expect(resumo(null, null)).toEqual({ total: null, parcial: false });
  expect(resumo(0)).toEqual({ total: 0, parcial: false });
  expect(resumo(30, null, 40)).toEqual({ total: 70, parcial: true });
  expect(resumo(30, 40)).toEqual({ total: 70, parcial: false });
});
