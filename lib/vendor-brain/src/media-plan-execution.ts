/**
 * Contrato único de execução do Plano de Mídia.
 *
 * Este módulo é puro (sem IO, sem React) e existe para que backend e frontend
 * derivem o MESMO contexto, os MESMOS parâmetros de mídia e o MESMO estado
 * operacional a partir do planejamento aprovado. Nada aqui persiste dados: o
 * Plano de Mídia continua sendo a fonte de verdade estratégica e o calendário
 * a fonte de verdade da execução.
 *
 * Regras:
 * - sem fallback silencioso para outra campanha (item sem campanha é erro);
 * - sem valores fixos de objetivo/destino: tudo deriva do plano e do canal;
 * - duração de vídeo é um default documentado por formato, não uma decisão
 *   escondida no componente.
 */

export type MarketingAdObjective = "awareness" | "lead" | "sale" | "visit" | "whatsapp";
export type MarketingAdDestination = "landing_page" | "whatsapp" | "produto" | "formulario_lead";

export interface MediaPlanChannelShape {
  canal: string;
  funcao?: string | null;
  etapaFunil?: string | null;
  formatos?: string[] | null;
  kpiPrincipal?: string | null;
}

export interface MediaPlanCampaignShape {
  id: string;
  nome: string;
  objetivo: string;
  produtoServico: string;
  publico: string;
  regiao?: string | null;
  oferta: string;
  mensagemCentral: string;
  regraComunicacaoGeografica?: string | null;
  kpiPrincipal?: string | null;
  metaPrincipal?: string | null;
  duracaoDias?: number | null;
  inicioOffsetDias?: number | null;
  fase?: string | null;
  canais?: MediaPlanChannelShape[] | null;
  /** Formulário de lead (Meta instant form, Google lead form ou equivalente). */
  formularioUrl?: string | null;
  /** Provas reais que a copy pode citar (avaliação, obra, tempo de operação). */
  provas?: string[] | null;
  /** Objeções que o comprador costuma trazer — a copy deve responder a elas. */
  objecoes?: string[] | null;
  /** Diferencial concreto frente ao concorrente. */
  diferencial?: string | null;
  /** Tom de voz da campanha (opcional): "acolhedor, direto, sem clichês". */
  tomDeVoz?: string | null;
}

export interface MediaPlanCalendarItemShape {
  id: string;
  tipo: string;
  canal: string;
  pilar: string;
  temaSugerido: string;
  dataAgendada: string;
}

const VIDEO_TYPES = new Set(["reels", "tiktok", "youtube_short", "youtube_video"]);

/** Duração padrão por formato, em segundos. O plano não declara duração por peça. */
export const DEFAULT_VIDEO_DURATION_SECONDS: Record<string, number> = {
  reels: 16,
  tiktok: 16,
  youtube_short: 20,
  youtube_video: 30,
};

export const MIN_VIDEO_DURATION_SECONDS = 4;
export const MAX_VIDEO_DURATION_SECONDS = 30;

export function normalizeLabel(value: string | null | undefined): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Nome da campanha a partir do campo `pilar` do calendário.
 * Formato canônico: "Campanha · pilar". Aceita também o separador legado
 * corrompido (U+FFFD) para não perder itens antigos já gravados.
 */
export function campaignNameFromPilar(pilar: string | null | undefined): string {
  const value = String(pilar ?? "").trim();
  if (!value) return "";
  const parts = value.split(/\s*[·\uFFFD|]\s*/u);
  return (parts[0] ?? value).trim();
}

/** Pilar de conteúdo (texto depois do nome da campanha). */
export function contentPillarFromPilar(pilar: string | null | undefined): string {
  const value = String(pilar ?? "").trim();
  const index = value.search(/[·\uFFFD|]/u);
  if (index < 0) return value;
  return value.slice(index + 1).trim();
}

/**
 * Localiza a campanha do item por nome exato (normalizado).
 * Nunca cai para `campaigns[0]`: um item sem campanha precisa falhar e ser
 * corrigido, em vez de ser produzido com o contexto de outra campanha.
 */
export function findCampaignForItem<T extends Pick<MediaPlanCampaignShape, "id" | "nome">>(
  campaigns: readonly T[],
  item: Pick<MediaPlanCalendarItemShape, "pilar" | "id">,
): T | null {
  const name = normalizeLabel(campaignNameFromPilar(item.pilar));
  if (!name) return null;
  return campaigns.find((campaign) => normalizeLabel(campaign.nome) === name) ?? null;
}

export function channelForItem(
  campaign: Pick<MediaPlanCampaignShape, "canais">,
  item: Pick<MediaPlanCalendarItemShape, "canal">,
): MediaPlanChannelShape | null {
  const channel = normalizeLabel(item.canal);
  return (campaign.canais ?? []).find((entry) => normalizeLabel(entry.canal) === channel) ?? null;
}

export function isVideoType(tipo: string | null | undefined): boolean {
  return VIDEO_TYPES.has(String(tipo ?? "").trim().toLowerCase());
}

function funnelText(campaign: MediaPlanCampaignShape, item: Pick<MediaPlanCalendarItemShape, "canal">): string {
  const channel = channelForItem(campaign, item);
  // O KPI/etapa do canal manda no item; o KPI global da campanha só entra
  // quando o canal não declara nada (evita "ROAS" global transformar toda
  // peça de descoberta em venda).
  const parts = channel
    ? [channel.etapaFunil, channel.kpiPrincipal, campaign.objetivo]
    : [campaign.fase, campaign.objetivo, campaign.kpiPrincipal, campaign.metaPrincipal];
  return normalizeLabel(parts.filter(Boolean).join(" "));
}

/**
 * Objetivo de campanha de anúncio derivado da etapa de funil e do KPI do plano.
 * O enum é o mesmo contrato já aceito por `ad_campaigns.segmentacao.campaignControl`.
 */
export function resolveAdObjective(
  campaign: MediaPlanCampaignShape,
  item: Pick<MediaPlanCalendarItemShape, "canal" | "tipo">,
): MarketingAdObjective {
  const channel = normalizeLabel(item.canal);
  if (channel.includes("whatsapp")) return "whatsapp";

  const funnel = funnelText(campaign, item);

  if (/\b(roas|receita|venda|faturamento|ticket)\b/.test(funnel)) return "sale";
  if (/\b(descoberta|alcance|awareness|reconhecimento|branding)\b/.test(funnel)) return "awareness";
  if (/\b(conversao|conversoes|cpl|cpa|lead|leads|oportunidade)\b/.test(funnel)) return "lead";
  if (/\b(consideracao|remarketing|recuperacao|reativacao)\b/.test(funnel)) return "visit";
  if (channel.includes("google") || channel.includes("search")) return "lead";
  return "awareness";
}

/**
 * Destino do clique derivado do canal, do formato e da existência de landing
 * page aprovada na própria campanha. Não usa WhatsApp como default universal.
 */
export function resolveAdDestination(
  campaign: MediaPlanCampaignShape,
  item: Pick<MediaPlanCalendarItemShape, "canal" | "tipo">,
  options: { hasLandingPage?: boolean } = {},
): MarketingAdDestination {
  const channel = normalizeLabel(item.canal);
  const type = normalizeLabel(item.tipo);
  if (channel.includes("whatsapp")) return "whatsapp";

  const planHasLandingPage = (campaign.canais ?? []).some((entry) => {
    const name = normalizeLabel(entry.canal);
    return name.includes("landing") || name.includes("site");
  });
  if (options.hasLandingPage || planHasLandingPage) return "landing_page";

  if (type === "search_ad" || type === "display_ad" || type === "performance_max") {
    return resolveAdObjective(campaign, item) === "lead" ? "formulario_lead" : "landing_page";
  }
  if (type === "meta_ad" || type === "tiktok") {
    return resolveAdObjective(campaign, item) === "lead" ? "formulario_lead" : "landing_page";
  }
  return "landing_page";
}

export function resolveVideoDurationSeconds(tipo: string | null | undefined): number {
  const key = String(tipo ?? "").trim().toLowerCase();
  const value = DEFAULT_VIDEO_DURATION_SECONDS[key] ?? 16;
  return Math.min(MAX_VIDEO_DURATION_SECONDS, Math.max(MIN_VIDEO_DURATION_SECONDS, value));
}

function addDays(dateIso: string, days: number): string {
  const date = new Date(`${dateIso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Janela de veiculação do anúncio dentro da fase da campanha.
 * A campanha é a dona do período; a data do item do calendário não define a
 * janela. `planStartDate` é a primeira data do lote/plano (calendário).
 */
export function resolveAdFlightWindow(
  campaign: Pick<MediaPlanCampaignShape, "inicioOffsetDias" | "duracaoDias">,
  planStartDate: string | null | undefined,
  fallbackItemDate: string,
): { startDate: string; endDate: string } {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(String(planStartDate ?? "")) ? String(planStartDate) : fallbackItemDate;
  const offset = Math.max(0, Math.floor(Number(campaign.inicioOffsetDias ?? 0) || 0));
  const duration = Math.max(1, Math.floor(Number(campaign.duracaoDias ?? 1) || 1));
  const startDate = addDays(base, offset);
  return { startDate, endDate: addDays(startDate, duration - 1) };
}

export type OperationalStateCode =
  | "planned"
  | "authorized"
  | "producing"
  | "in_review"
  | "approved"
  | "scheduled"
  | "published"
  | "rejected"
  | "skipped"
  | "failed";

export type OperationalStateTone = "muted" | "ready" | "warning" | "success" | "danger";

export interface OperationalStateInput {
  calendarStatus: string;
  hasGeneration?: boolean;
  isVideo?: boolean;
  hasFinalVideo?: boolean;
  publicationStatus?: string | null;
  materializationStatus?: string | null;
  /** true quando um claim de produção está ativo (produção em andamento). */
  producing?: boolean;
}

export interface OperationalState {
  code: OperationalStateCode;
  label: string;
  tone: OperationalStateTone;
}

const STATE_LABELS: Record<OperationalStateCode, { label: string; tone: OperationalStateTone }> = {
  planned: { label: "Planejado", tone: "muted" },
  authorized: { label: "Pronto para produzir", tone: "ready" },
  producing: { label: "Em produção", tone: "warning" },
  in_review: { label: "Em revisão", tone: "warning" },
  approved: { label: "Aprovado", tone: "success" },
  scheduled: { label: "Agendado", tone: "success" },
  published: { label: "Publicado", tone: "success" },
  rejected: { label: "Recusado", tone: "muted" },
  skipped: { label: "Ignorado", tone: "muted" },
  failed: { label: "Falhou", tone: "danger" },
};

export function operationalStateLabel(code: OperationalStateCode): OperationalState {
  const entry = STATE_LABELS[code];
  return { code, ...entry };
}

/**
 * Estado operacional único de uma ação do calendário.
 *
 * Precedência: falha explícita > publicação > estados do calendário > mídia.
 * `gerado` sem arquivo final de vídeo NÃO é "pronto para revisão": é produção
 * ainda em andamento (o roteiro existe, o vídeo não).
 */
export function deriveOperationalState(input: OperationalStateInput): OperationalState {
  const publication = String(input.publicationStatus ?? "").toLowerCase();
  if (publication === "published") return operationalStateLabel("published");
  if (publication === "scheduled" || publication === "queued" || publication === "publishing") {
    return operationalStateLabel("scheduled");
  }

  const status = String(input.calendarStatus ?? "").toLowerCase();
  if (status === "recusado") return operationalStateLabel("rejected");
  if (status === "pulado") return operationalStateLabel("skipped");
  if (status === "publicado") return operationalStateLabel("published");

  if (input.materializationStatus === "failed") return operationalStateLabel("failed");
  if (input.producing || status === "processando") return operationalStateLabel("producing");

  if (status === "gerado") {
    if (input.isVideo && !input.hasFinalVideo) return operationalStateLabel("producing");
    return operationalStateLabel("in_review");
  }
  if (status === "aprovado") {
    return operationalStateLabel(input.hasGeneration ? "approved" : "authorized");
  }
  return operationalStateLabel("planned");
}

/** Rótulo curto de formato, usado em logs e contextos de projeto. */
export function executionKindForType(tipo: string | null | undefined): string {
  const value = String(tipo ?? "").trim().toLowerCase();
  if (isVideoType(value)) return "video";
  if (value === "landing_page" || value === "site") return "site";
  if (value === "meta_ad" || value === "search_ad" || value === "display_ad" || value === "performance_max") return "ad";
  if (value === "whatsapp" || value === "email" || value === "blog" || value === "sms") return "message";
  if (value === "stories") return "story";
  return "feed";
}


/**
 * Seleciona um lote justo entre tenants: round-robin na ordem de primeira
 * aparição, com teto por tenant e teto total. Evita que o backlog antigo de um
 * tenant consuma todas as vagas do worker e deixe os demais sem produção.
 */
export function selectRoundRobinByTenant<T>(
  items: readonly T[],
  getTenantId: (item: T) => string,
  maxPerTenant: number,
  maxTotal: number,
): T[] {
  const total = Math.max(0, Math.floor(maxTotal));
  const perTenant = Math.max(1, Math.floor(maxPerTenant));
  if (total === 0) return [];

  const buckets = new Map<string, T[]>();
  const order: string[] = [];
  for (const item of items) {
    const tenant = getTenantId(item);
    if (!buckets.has(tenant)) {
      buckets.set(tenant, []);
      order.push(tenant);
    }
    buckets.get(tenant)!.push(item);
  }

  const selected: T[] = [];
  let index = 0;
  while (selected.length < total) {
    let progressed = false;
    for (const tenant of order) {
      if (selected.length >= total) break;
      const bucket = buckets.get(tenant)!;
      if (index < bucket.length && index < perTenant) {
        selected.push(bucket[index]!);
        progressed = true;
      }
    }
    if (!progressed) break;
    index += 1;
  }
  return selected;
}

// ─── Máquina de estados da peça (Fase 2) ─────────────────────────────────────
// Estende o estado operacional único com: prontidão de mídia, ação/CTA por
// estado e matriz de transições permitidas. Fonte única para API e UI.

export type PieceMediaState = "pending" | "processing" | "ready" | "failed";

export type PieceActionCode =
  | "release"
  | "produce"
  | "wait"
  | "review"
  | "approve"
  | "publish"
  | "retry"
  | "view_results"
  | "none";

export interface PieceAction {
  code: PieceActionCode;
  label: string;
  enabled: boolean;
  reason?: string;
}

export interface PieceMediaInput extends OperationalStateInput {
  /** true quando a geração tem imagem (peças estáticas) ou vídeo final. */
  hasVisual?: boolean;
}

export function derivePieceMediaState(input: PieceMediaInput): PieceMediaState {
  const publication = String(input.publicationStatus ?? "").toLowerCase();
  if (publication === "published" || publication === "scheduled" || publication === "queued" || publication === "publishing") {
    return "ready";
  }
  if (String(input.calendarStatus ?? "").toLowerCase() === "publicado") return "ready";
  if (input.materializationStatus === "failed") return "failed";
  if (input.materializationStatus === "processing") return "processing";

  const status = String(input.calendarStatus ?? "").toLowerCase();
  if (input.isVideo && input.hasGeneration && !input.hasFinalVideo) {
    return status === "gerado" || status === "processando" ? "processing" : "pending";
  }
  if (input.hasGeneration) {
    if (!input.isVideo) return input.hasVisual === false ? "pending" : "ready";
    return input.hasFinalVideo ? "ready" : "processing";
  }
  return "pending";
}

const ACTION_LABELS: Record<PieceActionCode, string> = {
  release: "Liberar para produção",
  produce: "Produzir",
  wait: "Aguardando",
  review: "Revisar",
  approve: "Aprovar",
  publish: "Publicar",
  retry: "Tentar novamente",
  view_results: "Ver resultados",
  none: "Sem ação",
};

export function derivePieceAction(state: OperationalStateCode, media: PieceMediaState): PieceAction {
  const action = (code: PieceActionCode, enabled = true, reason?: string): PieceAction => ({
    code,
    label: ACTION_LABELS[code],
    enabled,
    ...(reason ? { reason } : {}),
  });

  switch (state) {
    case "planned":
      return action("release");
    case "authorized":
      return action("produce");
    case "producing":
      return action("wait", false, media === "failed" ? "Produção falhou; tente novamente." : "Produção em andamento.");
    case "in_review":
      return media === "ready"
        ? action("approve")
        : media === "failed"
          ? action("retry", true, "A mídia falhou; gere novamente antes de aprovar.")
          : action("wait", false, "Aguardando a mídia final.");
    case "approved":
      return media === "ready" ? action("publish") : action("wait", false, "Mídia final ausente.");
    case "scheduled":
      return action("wait", false, "Publicação agendada.");
    case "published":
      return action("view_results");
    case "failed":
      return action("retry");
    case "rejected":
    case "skipped":
      return action("none", false);
    default:
      return action("none", false);
  }
}

export const PIECE_TRANSITIONS: Record<OperationalStateCode, OperationalStateCode[]> = {
  planned: ["authorized", "rejected"],
  authorized: ["producing", "rejected"],
  producing: ["in_review", "failed", "authorized"],
  in_review: ["approved", "producing", "rejected", "failed"],
  approved: ["scheduled", "producing", "failed"],
  scheduled: ["published", "approved", "failed"],
  published: [],
  rejected: ["planned"],
  skipped: ["planned"],
  failed: ["producing", "in_review", "authorized"],
};

export function canTransitionPiece(from: OperationalStateCode, to: OperationalStateCode): boolean {
  return (PIECE_TRANSITIONS[from] ?? []).includes(to);
}

/**
 * Aplica uma transição validada. Retorna o novo código ou lança erro com o
 * código estável `INVALID_PIECE_TRANSITION`, para a API responder 422.
 */
export function transitionPiece(from: OperationalStateCode, to: OperationalStateCode): OperationalStateCode {
  if (!canTransitionPiece(from, to)) {
    throw new Error(`INVALID_PIECE_TRANSITION:${from}->${to}`);
  }
  return to;
}

// ─── CTA com destino (P1) ────────────────────────────────────────────────────

export interface PieceCta {
  label: string;
  destination: MarketingAdDestination;
  url: string | null;
}

export function pieceCtaLabel(destination: MarketingAdDestination, objective?: string | null): string {
  if (destination === "whatsapp") return "Falar no WhatsApp";
  if (destination === "formulario_lead") return "Receber proposta";
  if (destination === "produto") return "Ver produto";
  return normalizeLabel(objective ?? "").includes("venda") ? "Ver oferta" : "Saiba mais";
}

export function appendUtm(
  url: string,
  params: { source?: string | null; medium?: string | null; campaign?: string | null; content?: string | null },
): string {
  try {
    const parsed = new URL(url);
    const set = (key: string, value?: string | null) => {
      if (value && !parsed.searchParams.has(key)) parsed.searchParams.set(key, value);
    };
    set("utm_source", params.source);
    set("utm_medium", params.medium);
    set("utm_campaign", params.campaign);
    set("utm_content", params.content);
    return parsed.toString();
  } catch {
    return url;
  }
}

// ─── Correspondência LP ↔ campanha ───────────────────────────────────────────

function normalizeForMatch(value: string | null | undefined): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Diz se um site publicado pertence à campanha (nome ou slug), para o CTA não
 * apontar para uma landing page de outro produto/negócio.
 */
export function siteMatchesCampaign(
  site: { name?: string | null; slug?: string | null },
  campaignName: string | null | undefined,
): boolean {
  const target = normalizeForMatch(campaignName);
  if (!target) return false;
  const candidates = [normalizeForMatch(site.name), normalizeForMatch(site.slug)].filter(Boolean);
  return candidates.some((candidate) => candidate.includes(target) || target.includes(candidate));
}

export const GUIDED_CAROUSEL_CARD_COUNT = 4;

export function countCarouselImages(variation: unknown): number {
  if (typeof variation !== "object" || variation === null) return 0;
  const { imageUrl, imageUrls } = variation as { imageUrl?: unknown; imageUrls?: unknown };
  const urls = Array.isArray(imageUrls) && imageUrls.length ? imageUrls : [imageUrl];
  return new Set(urls.filter((url): url is string => typeof url === "string" && !!url.trim()).map((url) => url.trim())).size;
}

export function guidedCarouselIssue(result: unknown, variationIndex = 0): string | null {
  if (typeof result !== "object" || result === null) return null;
  const { contextAudit, variations } = result as {
    contextAudit?: { expectedCarouselCards?: number };
    variations?: unknown[];
  };
  if (contextAudit?.expectedCarouselCards !== GUIDED_CAROUSEL_CARD_COUNT) return null;
  const actual = countCarouselImages(Array.isArray(variations) ? variations[variationIndex] : null);
  return actual === GUIDED_CAROUSEL_CARD_COUNT
    ? null
    : `O carrossel tem ${actual} imagens distintas. Ajuste para ${GUIDED_CAROUSEL_CARD_COUNT} antes de aprovar.`;
}
