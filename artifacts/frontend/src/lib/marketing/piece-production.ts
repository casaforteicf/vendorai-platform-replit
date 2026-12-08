/**
 * Quais status de peça do calendário podem abrir a produção.
 *
 * O fluxo pedido é gerar o material primeiro e aprovar a peça olhando o
 * resultado. `planejado` precisa ser aceito aqui — a trava antiga ("esta ação
 * ainda precisa ser aprovada no lote atual") contradizia o botão "Gerar
 * material" e o próprio backend, que já aceita `planejado` no claim de produção.
 * Espelha a lista de `/content-calendar/:id/iniciar-producao`.
 */
export const PRODUCIBLE_PIECE_STATUSES = ["planejado", "aprovado", "gerado"] as const;

export function canProducePiece(status: string): boolean {
  return (PRODUCIBLE_PIECE_STATUSES as readonly string[]).includes(status);
}

export function pieceProductionBlocker(status: string): string | null {
  if (canProducePiece(status)) return null;
  if (status === "processando") return "Esta peça já está em produção. Aguarde a conclusão.";
  if (status === "publicado") return "Esta peça já foi publicada. Abra o histórico da peça para criar uma nova versão.";
  if (status === "recusado") return "Esta peça foi recusada. Ajuste o planejamento antes de produzir de novo.";
  if (status === "pulado") return "Esta peça foi pulada no lote. Reative a ação antes de produzir.";
  return "Esta peça não está liberada para produção neste status.";
}
