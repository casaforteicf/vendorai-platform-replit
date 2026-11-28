/**
 * Estoque por posição — regras puras de saldo, FEFO, reserva e transferência.
 *
 * A fonte transacional do saldo continua sendo o estoque oficial do hotel
 * (`hotel_stock_location_balances`), com o razão em
 * `hotel_stock_transfer_ledger`. Este módulo define a MATEMÁTICA usada pela
 * camada de API — e existe para impedir quatro erros recorrentes:
 *
 *  1. **Lote vencido/bloqueado não é estoque disponível.** Ele continua no
 *     físico (há valor ali), mas não pode ser reservado nem consumido.
 *  2. **FEFO é ordem de consumo, não sugestão.** O lote com vencimento mais
 *     próximo sai primeiro; sem validade, entra depois.
 *  3. **Transferência interna não é consumo nem despesa.** Sai de uma posição,
 *     entra em outra; quantidade e valor consolidados não mudam.
 *  4. **Saldo nunca fica negativo.** Reserva concorrente é validada contra o
 *     disponível no momento da gravação (a API usa transação + lock).
 */

export type LoteEstoque = {
  id: string;
  quantidade: number;
  /** `YYYY-MM-DD` ou nulo quando o produto não controla validade. */
  validade: string | null;
  bloqueado: boolean;
  custoUnitario: number;
};

export type Reserva = {
  loteId: string | null;
  quantidade: number;
};

function arredondar(valor: number, casas = 4): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

function naoNegativo(valor: number, campo: string): number {
  if (!Number.isFinite(valor) || valor < 0) throw new Error(`${campo} não pode ser negativo`);
  return valor;
}

/** Lote está elegível para reserva/consumo na data informada? */
export function loteElegivel(lote: LoteEstoque, hoje: string): boolean {
  if (lote.bloqueado) return false;
  if (lote.validade && lote.validade < hoje) return false;
  return lote.quantidade > 0;
}

/** Lotes elegíveis em ordem FEFO (validade mais próxima primeiro). */
export function lotesElegiveis(lotes: LoteEstoque[], hoje: string): LoteEstoque[] {
  return lotes
    .filter((lote) => loteElegivel(lote, hoje))
    .sort((a, b) => {
      if (a.validade && b.validade) return a.validade.localeCompare(b.validade) || a.id.localeCompare(b.id);
      if (a.validade) return -1;
      if (b.validade) return 1;
      return a.id.localeCompare(b.id);
    });
}

/**
 * Disponibilidade por posição: físico elegível − reservas ativas.
 * Lotes vencidos/bloqueados aparecem separados para a tela não esconder risco.
 */
export function apurarDisponibilidade(entrada: {
  lotes: LoteEstoque[];
  reservas: Reserva[];
  hoje: string;
}): {
  fisicoTotal: number;
  elegivel: number;
  reservado: number;
  disponivel: number;
  vencidoOuBloqueado: number;
} {
  const fisicoTotal = arredondar(entrada.lotes.reduce((soma, lote) => soma + lote.quantidade, 0));
  const elegiveis = lotesElegiveis(entrada.lotes, entrada.hoje);
  const elegivel = arredondar(elegiveis.reduce((soma, lote) => soma + lote.quantidade, 0));
  const reservado = arredondar(entrada.reservas.reduce((soma, reserva) => soma + reserva.quantidade, 0));
  const disponivel = arredondar(Math.max(0, elegivel - reservado));
  return {
    fisicoTotal,
    elegivel,
    reservado,
    disponivel,
    vencidoOuBloqueado: arredondar(fisicoTotal - elegivel),
  };
}

/**
 * Reserva uma quantidade seguindo FEFO.
 *
 * Devolve as alocações por lote. Lança erro se o disponível não cobre o
 * pedido — a API converte isso em 409, nunca em estoque negativo.
 */
export function reservarFefo(entrada: {
  lotes: LoteEstoque[];
  reservas: Reserva[];
  hoje: string;
  quantidade: number;
}): { alocacoes: Array<{ loteId: string; quantidade: number }>; restante: number } {
  const quantidade = naoNegativo(entrada.quantidade, "quantidade da reserva");
  if (quantidade === 0) return { alocacoes: [], restante: 0 };

  const reservadoPorLote = new Map<string, number>();
  for (const reserva of entrada.reservas) {
    if (!reserva.loteId) continue;
    reservadoPorLote.set(reserva.loteId, (reservadoPorLote.get(reserva.loteId) ?? 0) + reserva.quantidade);
  }

  const alocacoes: Array<{ loteId: string; quantidade: number }> = [];
  let restante = quantidade;

  for (const lote of lotesElegiveis(entrada.lotes, entrada.hoje)) {
    if (restante <= 0) break;
    const livre = lote.quantidade - (reservadoPorLote.get(lote.id) ?? 0);
    if (livre <= 0) continue;
    const usar = Math.min(livre, restante);
    alocacoes.push({ loteId: lote.id, quantidade: arredondar(usar) });
    restante = arredondar(restante - usar);
  }

  if (restante > 0) {
    throw new Error(`Estoque insuficiente: faltam ${arredondar(restante)} unidade(s) para reservar.`);
  }

  return { alocacoes, restante: 0 };
}

export type MovimentoTransferencia = {
  posicaoOrigem: string;
  posicaoDestino: string;
  quantidade: number;
  valor: number;
};

/**
 * Movimento de transferência entre posições.
 *
 * O valor é preservado: o que sai da origem entra no destino. O total
 * consolidado é ZERO — por isso a transferência não entra em compras nem em
 * consumo no CMV.
 */
export function movimentoTransferencia(entrada: {
  origem: string;
  destino: string;
  quantidade: number;
  custoUnitario: number;
}): { origem: MovimentoTransferencia; destino: MovimentoTransferencia; totalQuantidade: number; totalValor: number } {
  const quantidade = naoNegativo(entrada.quantidade, "quantidade");
  if (quantidade === 0) throw new Error("Quantidade da transferência precisa ser maior que zero");
  if (entrada.origem === entrada.destino) throw new Error("Origem e destino precisam ser posições diferentes");
  const custo = naoNegativo(entrada.custoUnitario, "custo unitário");
  const valor = arredondar(quantidade * custo);

  return {
    origem: { posicaoOrigem: entrada.origem, posicaoDestino: entrada.destino, quantidade: -quantidade, valor: -valor },
    destino: { posicaoOrigem: entrada.origem, posicaoDestino: entrada.destino, quantidade, valor },
    totalQuantidade: 0,
    totalValor: 0,
  };
}

/** Apuração de inventário cego: divergência em quantidade e valor. */
export function apurarInventario(entrada: {
  saldoSistema: number;
  saldoContado: number;
  custoUnitario: number;
  tolerancia?: number;
}): { divergencia: number; divergenciaValor: number; exigeAprovacao: boolean; tipo: "sem_divergencia" | "sobra" | "falta" } {
  const sistema = naoNegativo(entrada.saldoSistema, "saldo do sistema");
  const contado = naoNegativo(entrada.saldoContado, "saldo contado");
  const custo = naoNegativo(entrada.custoUnitario, "custo unitário");
  const tolerancia = entrada.tolerancia ?? 0;
  const divergencia = arredondar(contado - sistema);
  return {
    divergencia,
    divergenciaValor: arredondar(divergencia * custo),
    exigeAprovacao: Math.abs(divergencia) > tolerancia,
    tipo: divergencia === 0 ? "sem_divergencia" : divergencia > 0 ? "sobra" : "falta",
  };
}
