import type { MediaPlanConteudo } from "@workspace/db";

/**
 * Pendência que impede a aprovação da direção do Plano de Mídia.
 *
 * O retorno precisa ser acionável: a tela aponta a campanha e o canal que
 * faltam. A regra anterior exigia quatro famílias fixas de canal (busca, Meta
 * Ads, WhatsApp/e-mail e site/blog) e recusava planos legítimos — por exemplo
 * um hotel que trabalha só Meta Ads + Instagram + site — com a mensagem
 * genérica "precisa estar completo em campanhas e canais". O solicitante ficava
 * sem saber o que corrigir e, como a produção das peças exigia o plano
 * aprovado, o fluxo inteiro travava.
 *
 * Critério atual (MKT-FLUXO-ESPEC §1): existir campanha, cada campanha com ao
 * menos um canal e cada canal com ao menos 1 material previsto.
 */
export interface PlanApprovalIssue {
  campaignId?: string;
  campaignName?: string;
  message: string;
}

function campaignName(campaign: { nome?: string | null }): string {
  const name = String(campaign.nome ?? "").trim();
  return name || "Campanha sem nome";
}

export function planApprovalIssues(conteudo: MediaPlanConteudo): PlanApprovalIssue[] {
  const campaigns = conteudo.campanhas ?? [];
  if (campaigns.length === 0) {
    return [{ message: "O planejamento ainda não tem campanhas. Gere o plano antes de aprovar a direção." }];
  }

  const issues: PlanApprovalIssue[] = [];
  for (const campaign of campaigns) {
    const name = campaignName(campaign);
    const channels = campaign.canais ?? [];
    if (channels.length === 0) {
      issues.push({
        campaignId: campaign.id,
        campaignName: name,
        message: `A campanha “${name}” está sem canais. Inclua ao menos um canal para aprovar.`,
      });
      continue;
    }

    const withoutMaterials = channels
      .filter((channel) => !(Number(channel.quantidadeMateriais) > 0))
      .map((channel) => String(channel.canal ?? "").trim())
      .filter(Boolean);
    if (withoutMaterials.length > 0) {
      issues.push({
        campaignId: campaign.id,
        campaignName: name,
        message: `A campanha “${name}” tem canal(is) sem materiais previstos: ${withoutMaterials.join(", ")}. Defina ao menos 1 material por canal.`,
      });
    }
  }

  return issues;
}

export function planApprovalErrorMessage(issues: PlanApprovalIssue[]): string {
  const first = issues[0]?.message ?? "O planejamento precisa de ajustes antes da aprovação.";
  return issues.length > 1
    ? `${first} (+${issues.length - 1} pendência(s))`
    : first;
}
