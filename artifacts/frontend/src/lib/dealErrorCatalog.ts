/**
 * Catálogo único de erros de movimentação de negócio: código → mensagem → ação.
 *
 * Regra do lote CRM-PIPELINE-CONFIABILIDADE: tela nenhuma mostra o código cru da
 * API. Todo código devolvido pelo comando `POST /api/deals/:id/move` (e pelos
 * endpoints que ele delega) precisa estar mapeado aqui; código novo sem entrada
 * cai no fallback com a mensagem do servidor.
 */
export type DealErrorToast = { title: string; description: string };

const CATALOG: Record<string, DealErrorToast> = {
  INVALID_TENANT_STAGE: {
    title: "Etapa fora da configuração da pipeline",
    description:
      "A etapa de destino não existe na configuração atual desta empresa. Atualize a página (Ctrl+Shift+R); se persistir, peça ao administrador para revisar as etapas.",
  },
  CARD_BACKWARD_FORBIDDEN: {
    title: "Movimento não permitido",
    description:
      "O card só avança. Para voltar de Aquecimento ou Parceiros, use a ação de retomada — o card anterior fica no histórico.",
  },
  CARD_CLOSED: {
    title: "Processo encerrado",
    description:
      "Este processo comercial já foi encerrado e não pode ser reaberto. Inicie um novo processo vinculado ao mesmo cliente.",
  },
  USE_RESUME_COMMERCIAL_ENDPOINT: {
    title: "Use a ação de retomada",
    description: "Para encerrar o Aquecimento e abrir o processo comercial, use o botão Retomar comercial.",
  },
  STAGE_RESPONSIBLE_REQUIRED: {
    title: "Responsável necessário",
    description:
      "A etapa de destino exige um responsável com a função certa. Defina o responsável no card e tente novamente.",
  },
  STAGE_WITHOUT_ELIGIBLE_USERS: {
    title: "Etapa sem responsável habilitado",
    description:
      "A etapa tem uma função responsável configurada, mas ninguém ativo está habilitado nela. Ajuste o usuário ou a configuração da etapa.",
  },
  ACTIVITIES_REQUIRED_BEFORE_STAGE_CHANGE: {
    title: "Atividades pendentes",
    description: "Conclua as atividades obrigatórias desta etapa antes de avançar o card.",
  },
  ACTIVITIES_REQUIRED_BEFORE_PIPELINE_TRANSFER: {
    title: "Atividades pendentes",
    description: "Existem atividades obrigatórias em aberto: conclua antes de mover o processo para outra pipeline.",
  },
  INVALID_NEXT_OWNER: {
    title: "Responsável inválido",
    description: "O próximo responsável precisa pertencer à empresa e estar ativo.",
  },
  INVALID_RESUME_SOURCE_STAGE: {
    title: "Retomada indisponível",
    description: "Só um atendimento em Aquecimento pode ser retomado. O card já pode ter sido retomado por outra pessoa.",
  },
  MOVE_TARGET_REQUIRED: {
    title: "Destino não informado",
    description: "Informe a etapa, a pipeline ou a etapa de relacionamento de destino.",
  },
  INVALID_MOVE_REQUEST: {
    title: "Pedido de movimentação inválido",
    description: "Os dados enviados não são válidos. Atualize a página e tente novamente.",
  },
  DEAL_ARCHIVED: {
    title: "Negócio arquivado",
    description: "Negócio arquivado não pode ser movimentado. Restaure o arquivamento antes.",
  },
  DEAL_NOT_FOUND: {
    title: "Negócio não encontrado",
    description: "O negócio pode ter sido excluído ou pertence a outra empresa. Atualize a lista.",
  },
  STAGE_IS_SENTINEL: {
    title: "Etapa interna",
    description: "Esse estado pertence ao histórico/transferência e não pode ser usado como etapa. Use a ação correspondente.",
  },
  RETURN_TO_QUALIFIED_ONLY_FROM_BUDGET: {
    title: "Devolução só a partir de Orçamento",
    description: "A devolução por falta de informação só pode ser feita quando o negócio está na etapa Orçamento.",
  },
  CLOSURE_ALREADY_STARTED: {
    title: "Fechamento já iniciado",
    description: "Este fechamento já está em andamento. Finalize ou cancele antes de repetir a ação.",
  },
  INVALID_DEAL_PAYLOAD: {
    title: "Dados inválidos",
    description: "Revise os dados do negócio e tente novamente.",
  },
  DEAL_LEAD_REQUIRED: {
    title: "Contato obrigatório",
    description: "Selecione ou crie um contato antes de iniciar o negócio.",
  },
  DEAL_LEAD_INVALID: {
    title: "Contato inválido",
    description: "O contato informado não existe nesta empresa.",
  },
  DEAL_LEAD_DELETED: {
    title: "Contato excluído",
    description: "Não é possível criar negócio para um contato excluído.",
  },
  NON_LEAD_PIPELINE_EXEMPT: {
    title: "Contato fora da pipeline",
    description: "Contato classificado como Não Lead não entra na pipeline comercial.",
  },
  DEAL_HAS_LINKED_OBLIGATIONS: {
    title: "Negócio com pendências",
    description: "Existem obrigações vinculadas a este negócio. Resolva antes de continuar.",
  },
  PLANO_OBRIGATORIO: {
    title: "Plano obrigatório",
    description: "Selecione o plano antes de continuar.",
  },
  PLANO_INVALIDO: {
    title: "Plano inválido",
    description: "O plano selecionado não é válido para esta empresa.",
  },
  TENANT_FORBIDDEN: {
    title: "Sem acesso a esta empresa",
    description: "Sua sessão não tem acesso ao negócio. Troque de empresa ou peça acesso ao administrador.",
  },
};

/** Extrai um código `TIPO_ASSIM` da mensagem de erro (o cliente HTTP lança Error(code)). */
export function extractDealErrorCode(error: unknown): string | null {
  const raw = error instanceof Error
    ? error.message
    : typeof error === "string"
      ? error
      : "";
  if (!raw) return null;
  const match = raw.match(/\b([A-Z][A-Z0-9_]{3,})\b/);
  return match?.[1] ?? null;
}

export function describeDealError(
  error: unknown,
  fallbackTitle = "Não foi possível mover o card",
): DealErrorToast {
  const code = extractDealErrorCode(error);
  if (code && CATALOG[code]) return CATALOG[code];
  const message = error instanceof Error
    ? error.message
    : typeof error === "string"
      ? error
      : "";
  return {
    title: fallbackTitle,
    description: message || "Tente novamente. Se persistir, atualize a página.",
  };
}

export const DEAL_ERROR_CODES = Object.keys(CATALOG) as readonly string[];
