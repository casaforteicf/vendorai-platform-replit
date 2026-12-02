// GERADO por scripts/pipeline-stages.mjs a partir de
// artifacts/api-server/src/lib/pipeline-stages.json — NÃO EDITAR À MÃO.
// Rode `pnpm run generate:pipeline-stages` dentro de artifacts/frontend.

export type PipelineStage = { readonly key: string; readonly label: string };

export const PIPELINE_STAGES: Record<string, readonly PipelineStage[]> = {
  comercial: [
    { key: "novo", label: "Novo" },
    { key: "qualificado", label: "Qualificado" },
    { key: "proposta", label: "Orçamento" },
    { key: "negociacao", label: "Negociação" },
    { key: "conferencia_estoque", label: "Conf. Estoque" },
    { key: "ganho", label: "Ganho" },
    { key: "em_execucao", label: "Em Execução" },
    { key: "entregue", label: "Entregue" },
    { key: "perdido", label: "Perdido" },
  ],
  execucao: [
    { key: "pedido_confirmado", label: "Pedido confirmado" },
    { key: "liberacao_financeira", label: "Liberação financeira" },
    { key: "liberacao_medidas", label: "Liberação de medidas" },
    { key: "projeto", label: "Projeto" },
    { key: "producao_a_iniciar", label: "Produção — a iniciar" },
    { key: "producao_em_andamento", label: "Produção — em andamento" },
    { key: "producao_finalizada", label: "Produção — finalizada" },
    { key: "aguardando_liberacao", label: "Aguardando liberação" },
    { key: "liberado", label: "Liberado" },
    { key: "agenda_entrega", label: "Agenda de entrega" },
    { key: "em_transporte", label: "Em transporte" },
    { key: "instalacao_a_iniciar", label: "Instalação — a iniciar" },
    { key: "instalacao_em_andamento", label: "Instalação — em andamento" },
    { key: "instalacao_finalizada", label: "Instalação — finalizada" },
    { key: "entrega_obra", label: "Entrega da obra" },
    { key: "pos_venda", label: "Pós-venda" },
    { key: "concluido", label: "Concluído" },
    { key: "cancelado", label: "Cancelado" },
  ],
  suporte: [
    { key: "chamado_cliente", label: "Chamado cliente" },
    { key: "agendamento_assistencia", label: "Agendamento assistência" },
    { key: "execucao_assistencia", label: "Execução da assistência" },
    { key: "relatorio_assistencia", label: "Relatório da assistência" },
    { key: "feedback_cliente", label: "Feedback cliente" },
    { key: "fechamento_assistencia", label: "Fechamento assistência" },
    { key: "cancelado", label: "Cancelado" },
  ],
  aquecimento: [
    { key: "aquecimento_lead", label: "Leads em aquecimento" },
    { key: "aquecimento_cliente", label: "Clientes em aquecimento" },
    { key: "aquecimento_nao_lead", label: "Não Leads" },
  ],
  parceiros: [
    { key: "parceiro_identificado", label: "Parceiro identificado" },
    { key: "contato", label: "Contato" },
    { key: "qualificacao", label: "Qualificação" },
    { key: "proposta_parceria", label: "Proposta de parceria" },
    { key: "negociacao", label: "Negociação" },
    { key: "parceiro_ativo", label: "Parceiro ativo" },
    { key: "inativo", label: "Inativo" },
  ],
  scout: [
    { key: "identificada", label: "Identificadas" },
    { key: "em_analise", label: "Em análise" },
    { key: "encaminhada", label: "Encaminhadas" },
    { key: "ia_aprovada", label: "IA aprovada" },
    { key: "em_contato", label: "Em contato" },
    { key: "convertida", label: "Convertidas" },
    { key: "descartada", label: "Descartadas" },
  ],
};

export const COMMERCIAL_STAGE_ORDER = ["novo", "qualificado", "proposta", "negociacao", "conferencia_estoque", "contrato", "ganho"] as const;

export const PARTNER_STAGES: ReadonlyArray<readonly [string, string]> = [
  ["parceiro_identificado", "Parceiro identificado"],
  ["contato", "Contato"],
  ["qualificacao", "Qualificação"],
  ["proposta_parceria", "Proposta de parceria"],
  ["negociacao", "Negociação"],
  ["parceiro_ativo", "Parceiro ativo"],
  ["inativo", "Inativo"],
];

export const WARMING_STAGE_LABELS = {
  lead: "Leads em aquecimento",
  cliente: "Clientes em aquecimento",
  nao_lead: "Não Leads",
} as const;

export const SENTINEL_STAGES = ["aquecimento_retomado", "nao_cliente", "transferido_execucao", "transferido_suporte"] as const;

const SENTINEL_SET: ReadonlySet<string> = new Set(SENTINEL_STAGES);

/** Estados internos (histórico/transferência) não são etapas configuráveis. */
export function isSentinelStage(stage: string | null | undefined): boolean {
  return Boolean(stage) && SENTINEL_SET.has(String(stage));
}
