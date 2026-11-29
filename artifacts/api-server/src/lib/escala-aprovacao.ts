export type StatusAprovacao = "rascunho" | "aprovado" | "publicado";
export type AcaoAprovacao = "aprovar" | "publicar" | "reabrir";

/** Transições permitidas do fluxo de aprovação da escala. */
export function proximoStatus(atual: string, acao: AcaoAprovacao): { status?: StatusAprovacao; erro?: string } {
  const status: StatusAprovacao = atual === "aprovado" || atual === "publicado" ? atual : "rascunho";
  if (acao === "reabrir") return { status: "rascunho" };
  if (acao === "aprovar") {
    return status === "publicado" ? { erro: "Reabra a escala antes de aprovar novamente" } : { status: "aprovado" };
  }
  if (acao === "publicar") {
    return status === "aprovado" ? { status: "publicado" } : { erro: "Aprove a escala antes de publicar" };
  }
  return { erro: "Ação inválida" };
}
