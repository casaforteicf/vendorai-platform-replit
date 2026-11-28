import { describe, expect, it } from "vitest";
import {
  apurarDisponibilidade,
  apurarInventario,
  lotesElegiveis,
  movimentoTransferencia,
  reservarFefo,
} from "./estoque.js";

const lotes = [
  { id: "lote-vencido", quantidade: 10, validade: "2026-11-01", bloqueado: false, custoUnitario: 5 },
  { id: "lote-bloqueado", quantidade: 8, validade: "2026-12-10", bloqueado: true, custoUnitario: 5 },
  { id: "lote-proximo", quantidade: 3, validade: "2026-11-30", bloqueado: false, custoUnitario: 5 },
  { id: "lote-distante", quantidade: 8, validade: "2027-01-15", bloqueado: false, custoUnitario: 5 },
  { id: "lote-sem-validade", quantidade: 5, validade: null, bloqueado: false, custoUnitario: 5 },
];

describe("estoque — elegibilidade e FEFO", () => {
  it("exclui vencido e bloqueado da disponibilidade, mas mantém no físico", () => {
    const disponibilidade = apurarDisponibilidade({ lotes, reservas: [], hoje: "2026-11-28" });
    expect(disponibilidade.fisicoTotal).toBe(34);
    expect(disponibilidade.elegivel).toBe(16);
    expect(disponibilidade.vencidoOuBloqueado).toBe(18);
    expect(disponibilidade.disponivel).toBe(16);
  });

  it("ordena por vencimento e deixa sem validade por último", () => {
    expect(lotesElegiveis(lotes, "2026-11-28").map((lote) => lote.id)).toEqual([
      "lote-proximo",
      "lote-distante",
      "lote-sem-validade",
    ]);
  });

  it("reserva concorrente respeita o já reservado", () => {
    const reservas = [{ loteId: "lote-proximo", quantidade: 2 }];
    const { alocacoes } = reservarFefo({ lotes, reservas, hoje: "2026-11-28", quantidade: 5 });
    expect(alocacoes).toEqual([
      { loteId: "lote-proximo", quantidade: 1 },
      { loteId: "lote-distante", quantidade: 4 },
    ]);
  });

  it("bloqueia reserva acima do disponível em vez de deixar saldo negativo", () => {
    expect(() => reservarFefo({ lotes, reservas: [], hoje: "2026-11-28", quantidade: 17 }))
      .toThrow(/insuficiente/i);
  });
});

describe("estoque — transferência e inventário", () => {
  it("preserva quantidade e valor no consolidado", () => {
    const movimento = movimentoTransferencia({ origem: "almoxarifado", destino: "cozinha", quantidade: 15, custoUnitario: 4 });
    expect(movimento.origem.quantidade).toBe(-15);
    expect(movimento.destino.quantidade).toBe(15);
    expect(movimento.origem.valor).toBe(-60);
    expect(movimento.destino.valor).toBe(60);
    expect(movimento.totalQuantidade).toBe(0);
    expect(movimento.totalValor).toBe(0);
  });

  it("não transfere de uma posição para ela mesma", () => {
    expect(() => movimentoTransferencia({ origem: "cozinha", destino: "cozinha", quantidade: 1, custoUnitario: 1 }))
      .toThrow(/diferentes/);
  });

  it("inventário cego calcula divergência e exige aprovação", () => {
    const apuracao = apurarInventario({ saldoSistema: 20, saldoContado: 18.5, custoUnitario: 4, tolerancia: 1 });
    expect(apuracao.divergencia).toBe(-1.5);
    expect(apuracao.divergenciaValor).toBe(-6);
    expect(apuracao.tipo).toBe("falta");
    expect(apuracao.exigeAprovacao).toBe(true);
  });
});
