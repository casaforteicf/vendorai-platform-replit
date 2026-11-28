import { describe, expect, it } from "vitest";
import { arredondarCompra, calcularNecessidadeLiquida, descontarPedidosEmAberto } from "./necessidade-compra.js";

describe("necessidade líquida de compra", () => {
  it("considera demanda futura, segurança, saldo e entregas", () => {
    const [item] = calcularNecessidadeLiquida([
      {
        insumoId: "arroz",
        insumoNome: "Arroz",
        unidade: "g",
        demandaAcumulada: 60000,
        estoqueSeguranca: 5000,
        disponivelElegivel: 20000,
        reservas: 5000,
        entregasConfirmadasNoPrazo: 10000,
      },
    ]);
    expect(item!.coberturaDisponivel).toBe(25000);
    expect(item!.necessidadeBruta).toBe(40000);
    expect(item!.quantidadeSugerida).toBe(40000);
  });

  it("não desconta reservas duas vezes quando o saldo já vem líquido", () => {
    const [item] = calcularNecessidadeLiquida([
      {
        insumoId: "arroz",
        insumoNome: "Arroz",
        unidade: "g",
        demandaAcumulada: 30000,
        estoqueSeguranca: 0,
        disponivelElegivel: 20000,
        reservas: 5000,
        entregasConfirmadasNoPrazo: 0,
        disponivelJaSemReservas: true,
      },
    ]);
    expect(item!.coberturaDisponivel).toBe(20000);
    expect(item!.necessidadeBruta).toBe(10000);
  });

  it("avalia transferência antes de comprar", () => {
    const [item] = calcularNecessidadeLiquida([
      {
        insumoId: "arroz",
        insumoNome: "Arroz",
        unidade: "g",
        demandaAcumulada: 30000,
        estoqueSeguranca: 0,
        disponivelElegivel: 20000,
        reservas: 0,
        entregasConfirmadasNoPrazo: 0,
        transferenciaDisponivel: 10000,
      },
    ]);
    expect(item!.transferenciaAplicada).toBe(10000);
    expect(item!.quantidadeSugerida).toBe(0);
  });

  it("arredonda para embalagem comercial para cima", () => {
    expect(arredondarCompra(12300, 5000)).toEqual({ quantidade: 15000, arredondada: true });
    expect(arredondarCompra(1200, null, 2000)).toEqual({ quantidade: 2000, arredondada: true });
  });

  it("não duplica pedido que já está em aberto", () => {
    const itens = calcularNecessidadeLiquida([
      {
        insumoId: "arroz",
        insumoNome: "Arroz",
        unidade: "g",
        demandaAcumulada: 30000,
        estoqueSeguranca: 0,
        disponivelElegivel: 0,
        reservas: 0,
        entregasConfirmadasNoPrazo: 0,
      },
    ]);
    const [comPedido] = descontarPedidosEmAberto(itens, [{ insumoId: "arroz", quantidadePendente: 30000 }]);
    expect(comPedido!.quantidadeSugerida).toBe(0);
  });
});
