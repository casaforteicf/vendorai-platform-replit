/**
 * Necessidade líquida de compra — A&B.
 *
 * Função PURA, complementar ao motor preditivo por histórico
 * (`estoque-preditivo.ts`): aqui a origem é a DEMANDA FUTURA já calculada
 * (cardápio + ocupação), não a média de consumo passado.
 *
 *   necessidade = max(0, demanda acumulada + estoque de segurança
 *                        − saldo disponível elegível − entregas confirmadas)
 *
 * Cuidados que a fórmula exige:
 *
 *  - `disponivelElegivel` aqui é o saldo BRUTO de lotes válidos. As reservas
 *    entram em campo próprio e são descontadas UMA vez. Se o chamador já
 *    passou o saldo líquido de reservas, marque `disponivelJaSemReservas` para
 *    não descontar de novo.
 *  - Entrega confirmada só conta se chega DENTRO do prazo. Pedido aprovado sem
 *    data confiável não vira disponibilidade.
 *  - Transferência interna é avaliada antes da compra: o que existe em outra
 *    posição autorizada reduz a necessidade.
 *  - Embalagem comercial e quantidade mínima arredondam a compra PARA CIMA.
 */

export type ItemNecessidade = {
  insumoId: string;
  insumoNome: string;
  unidade: "g" | "ml" | "un";
  demandaAcumulada: number;
  estoqueSeguranca: number;
  /** Saldo de lotes elegíveis (bruto, salvo quando o flag abaixo é usado). */
  disponivelElegivel: number;
  reservas: number;
  entregasConfirmadasNoPrazo: number;
  /** Transferência possível a partir de outra posição autorizada. */
  transferenciaDisponivel?: number;
  /** Quando verdadeiro, `disponivelElegivel` já vem líquido de reservas. */
  disponivelJaSemReservas?: boolean;
  /** Tamanho da embalagem comercial (ex.: 5000 g para saco de 5 kg). */
  embalagem?: number | null;
  /** Quantidade mínima de compra. */
  minimoCompra?: number | null;
};

export type NecessidadeLiquida = {
  insumoId: string;
  insumoNome: string;
  unidade: string;
  demandaAcumulada: number;
  estoqueSeguranca: number;
  coberturaDisponivel: number;
  necessidadeBruta: number;
  /** Quantidade final sugerida (já com embalagem/mínimo aplicados). */
  quantidadeSugerida: number;
  /** Quanto veio de transferência em vez de compra. */
  transferenciaAplicada: number;
  arredondadaParaEmbalagem: boolean;
};

function arredondar(valor: number, casas = 4): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

function naoNegativo(valor: number, campo: string): number {
  if (!Number.isFinite(valor) || valor < 0) throw new Error(`${campo} não pode ser negativo`);
  return valor;
}

/** Arredonda para cima no múltiplo da embalagem, respeitando o mínimo. */
export function arredondarCompra(quantidade: number, embalagem?: number | null, minimo?: number | null): { quantidade: number; arredondada: boolean } {
  if (!Number.isFinite(quantidade) || quantidade <= 0) return { quantidade: 0, arredondada: false };
  let final = quantidade;
  let arredondada = false;
  if (embalagem && Number.isFinite(embalagem) && embalagem > 0) {
    final = Math.ceil(final / embalagem) * embalagem;
    arredondada = final !== quantidade;
  }
  if (minimo && Number.isFinite(minimo) && minimo > 0 && final < minimo) {
    final = minimo;
    arredondada = true;
  }
  return { quantidade: arredondar(final), arredondada };
}

export function calcularNecessidadeLiquida(itens: ItemNecessidade[]): NecessidadeLiquida[] {
  const resultado: NecessidadeLiquida[] = [];

  for (const item of itens) {
    if (!item.insumoId) throw new Error("Item de necessidade sem insumoId");
    const demanda = naoNegativo(item.demandaAcumulada, `demanda de ${item.insumoNome}`);
    const seguranca = naoNegativo(item.estoqueSeguranca, `estoque de segurança de ${item.insumoNome}`);
    const disponivel = naoNegativo(item.disponivelElegivel, `disponível de ${item.insumoNome}`);
    const reservas = naoNegativo(item.reservas, `reservas de ${item.insumoNome}`);
    const entregas = naoNegativo(item.entregasConfirmadasNoPrazo, `entregas de ${item.insumoNome}`);
    const transferencia = naoNegativo(item.transferenciaDisponivel ?? 0, `transferência de ${item.insumoNome}`);

    const liquido = item.disponivelJaSemReservas ? disponivel : Math.max(0, disponivel - reservas);
    const cobertura = arredondar(liquido + entregas + transferencia);
    const bruta = arredondar(Math.max(0, demanda + seguranca - cobertura));
    const { quantidade, arredondada } = arredondarCompra(bruta, item.embalagem, item.minimoCompra);

    resultado.push({
      insumoId: item.insumoId,
      insumoNome: item.insumoNome,
      unidade: item.unidade,
      demandaAcumulada: demanda,
      estoqueSeguranca: seguranca,
      coberturaDisponivel: cobertura,
      necessidadeBruta: bruta,
      quantidadeSugerida: quantidade,
      transferenciaAplicada: transferencia,
      arredondadaParaEmbalagem: arredondada,
    });
  }

  return resultado.sort((a, b) => b.necessidadeBruta - a.necessidadeBruta || a.insumoNome.localeCompare(b.insumoNome, "pt-BR"));
}

/**
 * Compara a necessidade com pedidos já existentes para não duplicar ordem.
 * `quantidadeEmPedido` considera ordens aprovadas e parcialmente recebidas.
 */
export function descontarPedidosEmAberto(itens: NecessidadeLiquida[], pedidos: Array<{ insumoId: string; quantidadePendente: number }>): NecessidadeLiquida[] {
  const pendentePorInsumo = new Map<string, number>();
  for (const pedido of pedidos) {
    if (!Number.isFinite(pedido.quantidadePendente) || pedido.quantidadePendente <= 0) continue;
    pendentePorInsumo.set(pedido.insumoId, (pendentePorInsumo.get(pedido.insumoId) ?? 0) + pedido.quantidadePendente);
  }
  return itens.map((item) => {
    const pendente = pendentePorInsumo.get(item.insumoId) ?? 0;
    if (pendente <= 0) return item;
    const restante = arredondar(Math.max(0, item.necessidadeBruta - pendente));
    return {
      ...item,
      // A sugestão passa a refletir só o que ainda NÃO está em pedido.
      quantidadeSugerida: arredondarCompra(restante).quantidade,
      coberturaDisponivel: arredondar(item.coberturaDisponivel + pendente),
    };
  });
}
