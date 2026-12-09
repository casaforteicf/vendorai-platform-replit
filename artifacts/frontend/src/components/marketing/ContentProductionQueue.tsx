import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { buildJourneySteps, deriveJourneyPhase } from "@/lib/marketingJourney";
import { canProducePiece, pieceProductionBlocker } from "@/lib/marketing/piece-production";
import { materialVariationOf } from "@/lib/marketing/material-edit";
import { GUIDED_CAROUSEL_CARD_COUNT, guidedCarouselIssue, deriveOperationalState, derivePieceAction, derivePieceMediaState } from "@workspace/vendor-brain/media-plan-execution";
import ContentMaterialEditor from "./ContentMaterialEditor";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  CircleDashed,
  ExternalLink,
  Eye,
  Film,
  Image as ImageIcon,
  Layers3,
  Library,
  List,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

const ACTIVE_BRIEFING_KEY = "vendorai_active_marketing_briefing_v1";
const MEDIA_PLAN_EXECUTION_KEY = "vendorai_media_plan_execution_v1";

const DIRECT_GENERATOR_TYPES = new Set(["feed", "stories", "carrossel", "linkedin_post"]);
const VIDEO_TYPES = new Set(["reels", "youtube_short", "youtube_video", "tiktok"]);
const VIDEO_GENERATOR_TYPES = new Set(["reels", "youtube_short", "youtube_video", "tiktok"]);
const FINAL_STATUSES = new Set(["recusado", "pulado", "publicado"]);

const EDITABLE_CONTENT_TYPES = [
  ["feed", "Feed"],
  ["stories", "Stories"],
  ["reels", "Reels"],
  ["carrossel", "Carrossel"],
  ["meta_ad", "Meta Ads"],
  ["search_ad", "Google Search"],
  ["display_ad", "Google Display"],
  ["performance_max", "Performance Max"],
  ["youtube_short", "YouTube Short"],
  ["youtube_video", "YouTube Vídeo"],
  ["tiktok", "TikTok"],
  ["linkedin_post", "LinkedIn"],
  ["whatsapp", "WhatsApp"],
  ["email", "E-mail"],
  ["blog", "Blog / SEO"],
  ["landing_page", "Landing Page"],
  ["site", "Site"],
  ["sms", "SMS"],
] as const;

type AssetType = "image" | "video" | string;

interface CampaignChannel {
  canal: string;
  funcao: string;
  etapaFunil: string;
  formatos: string[];
  frequencia: string;
  quantidadeMateriais: number;
  kpiPrincipal: string;
}

interface MediaPlanCampaign {
  id: string;
  nome: string;
  objetivo: string;
  produtoServico: string;
  publico: string;
  regiao?: string;
  oferta: string;
  mensagemCentral: string;
  regraComunicacaoGeografica: string;
  canais: CampaignChannel[];
  kpiPrincipal: string;
  metaPrincipal: string;
}

interface MediaPlan {
  id: string;
  conteudo: {
    periodoDias?: 30 | 60 | 90;
    totalAcoesPlanejadas?: number;
    statusPlanejamento?: "gerado" | "em_revisao" | "aprovado";
    campanhas?: MediaPlanCampaign[];
    publicacaoOrganica?: {
      modo?: "manual" | "automatico";
      horario?: string;
      timezone?: string;
    };
  };
}

interface CalendarItem {
  id: string;
  mediaPlanId?: string | null;
  dataAgendada: string;
  pilar: string;
  temaSugerido: string;
  tipo: string;
  canal: string;
  status: string;
  contentGenerationId?: string | null;
  variationIdx?: number | null;
  contentIdPublicado?: string | null;
}

interface PublicacaoResumo {
  id: string;
  status: string;
  metrics?: Record<string, number> | null;
  metadata?: Record<string, unknown> | null;
}

interface CalendarItemDraft {
  temaSugerido: string;
  dataAgendada: string;
  canal: string;
  tipo: string;
  contentPillar: string;
}

interface ContentGeneration {
  id: string;
  type: string;
  theme: string;
  result?: {
    variations?: unknown[];
    contextAudit?: { generationBrief?: { model: string; direction: string; references: string[] } };
    automation?: Record<string, unknown> | null;
    manualEdit?: { at?: string; by?: string | null; fields?: string[] } | null;
  } | null;
  createdAt: string;
}

interface ContentHistory {
  items: ContentGeneration[];
  monthlyUsed: number;
  monthlyLimit: number;
}

interface MediaAsset {
  id: string;
  type: AssetType;
  role: string;
  storageUrl: string;
  originalFilename?: string | null;
  mimeType?: string | null;
  source: string;
  metadata?: Record<string, unknown> | null;
}

interface MediaProject {
  id: string;
  title: string;
  kind: string;
  status: string;
  source: string;
  context?: Record<string, unknown> | null;
}

interface AutomaticReview {
  status: "ok" | "warning";
  checks: string[];
  warnings: string[];
  reviewedAt: string;
}

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem("vendorai_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function normalizeMediaUrl(storageUrl: string) {
  if (storageUrl.startsWith("/objects/")) return `/api/storage${storageUrl}`;
  return storageUrl;
}

function campaignNameFromPilar(pilar: string) {
  const [campaign] = pilar.split(" · ");
  return campaign || "Campanha do período";
}

function contentPillarFromPilar(pilar: string) {
  const parts = pilar.split(" · ");
  return parts.length > 1 ? parts.slice(1).join(" · ") : pilar;
}

/**
 * Status read-only por executor, vindo de /marketing/capabilities.
 * A disponibilidade NÃO é inferida pelo tipo da peça (auditoria MKT-001):
 * depende de conexão/provedor real do tenant.
 */
type MarketingCapability = { available: boolean; status: string; reason: string | null };
type MarketingCapabilities = Record<string, MarketingCapability>;

/** Para onde cada tipo de peça é produzido (botão "Produzir" do item planejado). */
function producerLabelFor(
  type: string,
  capabilities: MarketingCapabilities | null,
): { label: string; available: boolean; reason: string | null } {
  const pick = (label: string, key: string, fallbackReason: string) => {
    const capability = capabilities?.[key];
    // Sem leitura de capability, mantém o comportamento anterior em vez de
    // travar a produção por falha de rede momentânea.
    if (!capability) return { label, available: true, reason: null as string | null };
    return { label, available: capability.available, reason: capability.available ? null : (capability.reason ?? fallbackReason) };
  };
  if (["meta_ad", "search_ad", "display_ad", "performance_max"].includes(type)) {
    return pick("Produzir em Anúncios", "ads", "Nenhuma conta de anúncio conectada.");
  }
  if (["landing_page", "site"].includes(type)) return pick("Produzir a página", "landingPage", "Gerador de página indisponível.");
  if (type === "blog") return pick("Produzir no Autopilot", "text", "Credencial de IA não configurada.");
  if (type === "whatsapp") return pick("Produzir no conteúdo orgânico", "whatsapp", "WhatsApp não conectado.");
  if (type === "email") return pick("Produzir no conteúdo orgânico", "email", "Canal de e-mail não configurado.");
  if (VIDEO_TYPES.has(type)) return pick("Produzir vídeo", "video", "Nenhum provedor de vídeo configurado.");
  if (type === "sms") return { label: "SMS ainda sem executor", available: false, reason: "SMS não tem executor nativo." };
  return { label: "Abrir produtor", available: false, reason: "Este tipo ainda não tem produtor nativo." };
}

function calendarTypeToGenerator(type: string): "feed" | "stories" | "linkedin" | null {
  if (type === "feed" || type === "carrossel") return "feed";
  if (type === "stories") return "stories";
  if (type === "linkedin_post") return "linkedin";
  return null;
}

function mediaProjectKind(type: string) {
  if (type === "stories") return "story";
  if (VIDEO_TYPES.has(type)) return type === "youtube_video" ? "video" : "reel";
  return "feed";
}

function campaignForItem(plan: MediaPlan | null, item: CalendarItem | null | undefined) {
  if (!plan || !item) return null;
  const campaignName = campaignNameFromPilar(item.pilar);
  return (plan.conteudo.campanhas ?? []).find(
    (campaign) => normalize(campaign.nome) === normalize(campaignName),
  ) ?? null;
}

function textTokens(value: string) {
  const stop = new Set([
    "para", "como", "com", "uma", "das", "dos", "por", "que", "seu", "sua", "seus", "suas",
    "de", "do", "da", "em", "no", "na", "nos", "nas", "the", "and", "mais", "campanha", "periodo",
  ]);
  return Array.from(new Set(
    normalize(value)
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 4 && !stop.has(word)),
  ));
}

function selectRelevantOwnedMedia(
  assets: MediaAsset[],
  campaign: MediaPlanCampaign | null,
  item: CalendarItem,
  limit: number,
  allowedTypes: AssetType[] = ["image"],
) {
  if (!campaign) return [];
  const keywords = textTokens([
    campaign.nome,
    campaign.produtoServico,
    campaign.publico,
    campaign.mensagemCentral,
    item.temaSugerido,
    item.canal,
  ].join(" "));
  const allowed = new Set(allowedTypes);

  return assets
    .filter((asset) => allowed.has(asset.type) && (asset.source === "upload" || asset.source === "imported"))
    .map((asset) => {
      let metadata = "";
      try { metadata = JSON.stringify(asset.metadata ?? {}); } catch { metadata = ""; }
      const haystack = normalize(`${asset.originalFilename ?? ""} ${asset.role ?? ""} ${metadata}`);
      const score = keywords.reduce((sum, keyword) => sum + (haystack.includes(keyword) ? 2 : 0), 0)
        + (normalize(asset.role ?? "").includes("product") ? 1 : 0);
      return { asset, score };
    })
    .sort((a, b) => b.score - a.score)
    .filter((entry, index) => entry.score > 0 || index < 2)
    .slice(0, limit)
    .map((entry) => entry.asset);
}

function referenceMediaForItem(assets: MediaAsset[], campaign: MediaPlanCampaign | null, item: CalendarItem) {
  if (VIDEO_TYPES.has(item.tipo)) {
    return selectRelevantOwnedMedia(assets, campaign, item, 6, ["video", "image"]);
  }
  if (DIRECT_GENERATOR_TYPES.has(item.tipo)) {
    return selectRelevantOwnedMedia(assets, campaign, item, item.tipo === "carrossel" ? 6 : 3, ["image"]);
  }
  return selectRelevantOwnedMedia(assets, campaign, item, 5, ["image", "video"]);
}

function runAutomaticReview(
  item: CalendarItem,
  campaign: MediaPlanCampaign | null,
  generated: ContentGeneration,
  selectedMedia: MediaAsset[],
): AutomaticReview {
  const checks: string[] = [];
  const warnings: string[] = [];
  const variations = Array.isArray(generated.result?.variations) ? generated.result!.variations! : [];
  const serialized = normalize(JSON.stringify(generated.result ?? {}));

  if (variations.length > 0) checks.push(`${variations.length} variação(ões) gerada(s)`);
  else warnings.push("A geração retornou sem variações de conteúdo.");

  if (serialized.length >= 80) checks.push("Conteúdo possui corpo suficiente para revisão");
  else warnings.push("O conteúdo gerado parece curto ou incompleto.");

  if (item.tipo === "stories") {
    if (serialized.includes("cta")) checks.push("CTA estruturado presente");
    else warnings.push("Stories sem CTA estruturado identificado.");
  }

  if (["feed", "stories", "carrossel"].includes(item.tipo)) {
    const hasMedia = serialized.includes("imageurl") || selectedMedia.some((asset) => asset.type === "image");
    if (hasMedia) checks.push(selectedMedia.length > 0 ? "Mídia própria priorizada" : "Criativo visual presente");
    else warnings.push("Nenhuma mídia visual foi identificada na peça.");
  }

  if (campaign?.produtoServico) {
    const productTerms = textTokens(campaign.produtoServico).slice(0, 3);
    if (productTerms.length === 0 || productTerms.some((term) => serialized.includes(term))) {
      checks.push("Conteúdo coerente com o produto/serviço do plano");
    } else {
      warnings.push("Revise se o produto/serviço principal está suficientemente claro.");
    }
  }

  return {
    status: warnings.length > 0 ? "warning" : "ok",
    checks,
    warnings,
    reviewedAt: new Date().toISOString(),
  };
}

/**
 * Rótulo/estado operacional vem do contrato único (vendor-brain). A fila não
 * mantém uma segunda máquina de estados: o mesmo item tem o mesmo rótulo em
 * todas as telas e no backend.
 */
function derivedStatus(item: CalendarItem) {
  const state = deriveOperationalState({
    calendarStatus: item.status,
    hasGeneration: Boolean(item.contentGenerationId),
    isVideo: ["reels", "tiktok", "youtube_short", "youtube_video"].includes(item.tipo),
  });
  return { label: state.label, tone: state.tone === "danger" ? "warning" as const : state.tone === "muted" ? "muted" as const : state.tone };
}

function operationalCode(item: CalendarItem) {
  return deriveOperationalState({
    calendarStatus: item.status,
    hasGeneration: Boolean(item.contentGenerationId),
    isVideo: ["reels", "tiktok", "youtube_short", "youtube_video"].includes(item.tipo),
  }).code;
}

/**
 * Mídia e ação vêm da máquina de estados (vendor-brain): a fila não decide
 * sozinha se pode aprovar; ela pergunta ao contrato e mostra o motivo.
 */
function pieceMediaFor(item: CalendarItem, generation?: ContentGeneration) {
  const isVideo = ["reels", "tiktok", "youtube_short", "youtube_video"].includes(item.tipo);
  return derivePieceMediaState({
    calendarStatus: item.status,
    hasGeneration: Boolean(item.contentGenerationId) && !String(item.contentGenerationId).startsWith("producing:"),
    isVideo,
    hasFinalVideo: generationHasFinalVideo(generation),
    hasVisual: true,
  });
}

function pieceActionFor(item: CalendarItem, generation?: ContentGeneration) {
  const action = derivePieceAction(operationalCode(item), pieceMediaFor(item, generation));
  const issue = item.tipo === "carrossel" ? guidedCarouselIssue(generation?.result, item.variationIdx ?? 0) : null;
  return issue && action.code === "approve" ? { ...action, enabled: false, reason: issue } : action;
}

function statusClass(tone: ReturnType<typeof derivedStatus>["tone"]) {
  if (tone === "success") return "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
  if (tone === "warning") return "border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300";
  if (tone === "ready") return "border-primary/30 bg-primary/5 text-primary";
  return "";
}

function generationHasFinalVideo(generation: ContentGeneration | undefined): boolean {
  const variations = Array.isArray(generation?.result?.variations) ? generation.result!.variations! : [];
  for (const raw of variations) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const value = raw as Record<string, unknown>;
    if (typeof value.videoUrl === "string" && value.videoUrl.trim()) return true;
    if (Array.isArray(value.videoUrls) && value.videoUrls.some((url) => typeof url === "string" && url.trim())) return true;
  }
  const automation = generation?.result?.automation;
  if (!automation || typeof automation !== "object") return false;
  const videoUrl = typeof automation.videoUrl === "string" ? automation.videoUrl.trim() : "";
  const videoAssetId = typeof automation.videoAssetId === "string" ? automation.videoAssetId.trim() : "";
  return Boolean(videoUrl || videoAssetId);
}

function previewData(generation: ContentGeneration | undefined, variationIdx = 0) {
  const variations = Array.isArray(generation?.result?.variations) ? generation!.result!.variations! : [];
  const raw = variations[variationIdx] ?? variations[0];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const imageUrls = [
    ...(Array.isArray(value.imageUrls) ? value.imageUrls.filter((url): url is string => typeof url === "string") : []),
    typeof value.imageUrl === "string" ? value.imageUrl : "",
  ].filter(Boolean);
  const text = [
    typeof value.hook === "string" ? value.hook : "",
    typeof value.caption === "string" ? value.caption : "",
    typeof value.text === "string" ? value.text : "",
    typeof value.cta === "string" ? `CTA: ${value.cta}` : "",
  ].filter(Boolean).join("\n\n");
  const hashtags = Array.isArray(value.hashtags)
    ? value.hashtags.filter((tag): tag is string => typeof tag === "string").join(" ")
    : "";
  return { imageUrls, text, hashtags };
}

/**
 * Visão de calendário do lote atual.
 *
 * Os itens já carregam `dataAgendada` (e a hora vem do plano), mas a tela só
 * oferecia lista: não dava para ver buraco de pauta nem concentração de peças
 * no mesmo dia. Somente leitura — clicar numa peça volta para a lista com o
 * editor aberto nela.
 */
function CalendarioDoLote({
  itens,
  onAbrir,
  onMover,
}: {
  itens: CalendarItem[];
  onAbrir: (id: string) => void;
  onMover: (id: string, dia: string) => void;
}) {
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<string | null>(null);
  const porDia = useMemo(() => {
    const mapa = new Map<string, CalendarItem[]>();
    for (const item of itens) {
      const dia = String(item.dataAgendada ?? "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) continue;
      const atual = mapa.get(dia) ?? [];
      atual.push(item);
      mapa.set(dia, atual);
    }
    return mapa;
  }, [itens]);

  const meses = useMemo(() => {
    const chaves = [...porDia.keys()].sort();
    if (chaves.length === 0) return [] as Array<{ ano: number; mes: number }>;
    const primeiro = new Date(`${chaves[0]}T12:00:00`);
    const ultimo = new Date(`${chaves[chaves.length - 1]}T12:00:00`);
    const lista: Array<{ ano: number; mes: number }> = [];
    const cursor = new Date(primeiro.getFullYear(), primeiro.getMonth(), 1);
    while (cursor <= ultimo && lista.length < 6) {
      lista.push({ ano: cursor.getFullYear(), mes: cursor.getMonth() });
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return lista;
  }, [porDia]);

  if (porDia.size === 0) {
    return (
      <p className="rounded-lg border bg-background p-4 text-sm text-muted-foreground">
        Nenhuma ação com data definida neste lote.
      </p>
    );
  }

  const agora = new Date();
  const dois = (n: number) => String(n).padStart(2, "0");
  const chaveHoje = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`;
  const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

  return (
    <div className="space-y-3">
      {meses.map(({ ano, mes }) => {
        const totalDias = new Date(ano, mes + 1, 0).getDate();
        const offset = new Date(ano, mes, 1).getDay();
        const prefixo = `${ano}-${dois(mes + 1)}`;
        const itensDoMes = [...porDia.entries()].filter(([dia]) => dia.startsWith(prefixo));
        const totalMes = itensDoMes.reduce((n, [, lista]) => n + lista.length, 0);
        const nomeMes = new Date(ano, mes, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

        return (
          <section key={prefixo} className="rounded-lg border bg-background p-3" aria-label={`Calendário de ${nomeMes}`}>
            <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold capitalize">{nomeMes}</p>
              <p className="text-[11px] text-muted-foreground">
                {totalMes} peça(s) · {itensDoMes.length} dia(s) com pauta
              </p>
            </header>

            <div className="grid grid-cols-7 gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {SEMANA.map((dia) => (
                <div key={dia} className="px-1 py-0.5 text-center">{dia}</div>
              ))}
            </div>

            <div className="mt-1 grid grid-cols-7 gap-1">
              {Array.from({ length: offset }, (_, i) => <div key={`vazio-${i}`} aria-hidden="true" />)}
              {Array.from({ length: totalDias }, (_, i) => i + 1).map((dia) => {
                const chave = `${prefixo}-${dois(dia)}`;
                const doDia = porDia.get(chave) ?? [];
                const ehHoje = chave === chaveHoje;
                return (
                  <div
                    key={chave}
                    onDragOver={(evento) => {
                      if (!arrastando) return;
                      evento.preventDefault();
                      evento.dataTransfer.dropEffect = "move";
                      if (alvo !== chave) setAlvo(chave);
                    }}
                    onDragLeave={() => setAlvo((atual) => (atual === chave ? null : atual))}
                    onDrop={(evento) => {
                      evento.preventDefault();
                      const id = evento.dataTransfer.getData("text/plain") || arrastando;
                      setAlvo(null);
                      setArrastando(null);
                      if (id) onMover(id, chave);
                    }}
                    className={`min-h-[84px] rounded-md border p-1 ${
                      alvo === chave
                        ? "border-primary bg-primary/10 ring-2 ring-primary/40"
                        : ehHoje
                          ? "border-primary/60 ring-1 ring-primary/30"
                          : "border-border/60"
                    } ${doDia.length === 0 ? "bg-muted/30" : "bg-background"}`}
                  >
                    <div className="flex items-center justify-between px-0.5">
                      <span className={`text-[10px] font-semibold ${ehHoje ? "text-primary" : "text-muted-foreground"}`}>{dia}</span>
                      {doDia.length > 0 && <span className="text-[10px] text-muted-foreground">{doDia.length}</span>}
                    </div>
                    <div className="mt-0.5 space-y-0.5">
                      {doDia.slice(0, 3).map((item) => {
                        const status = derivedStatus(item);
                        const cor = statusClass(status.tone) || "border-border/60 bg-muted/40 text-muted-foreground";
                        return (
                          <button
                            key={item.id}
                            type="button"
                            draggable={item.status !== "publicado"}
                            onDragStart={(evento) => {
                              evento.dataTransfer.setData("text/plain", item.id);
                              evento.dataTransfer.effectAllowed = "move";
                              setArrastando(item.id);
                            }}
                            onDragEnd={() => {
                              setArrastando(null);
                              setAlvo(null);
                            }}
                            onClick={() => onAbrir(item.id)}
                            title={`${item.canal} · ${item.temaSugerido}${item.status === "publicado" ? " (publicado: não reagenda)" : " — arraste para outro dia"}`}
                            className={`block w-full truncate rounded border px-1 py-0.5 text-left text-[10px] font-medium ${cor} ${
                              item.status === "publicado" ? "cursor-default opacity-70" : "cursor-grab active:cursor-grabbing"
                            } ${arrastando === item.id ? "opacity-40" : ""}`}
                          >
                            {item.canal}
                          </button>
                        );
                      })}
                      {doDia.length > 3 && (
                        <span className="block px-1 text-[10px] text-muted-foreground">+{doDia.length - 3}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      <p className="text-[11px] text-muted-foreground">
        Cor da peça = estágio. Clique para abrir o editor · arraste a peça para outro dia para reagendar
        (peça publicada não reagenda).
      </p>
    </div>
  );
}

export default function ContentProductionQueue({ tenantId }: { tenantId: string }) {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [plan, setPlan] = useState<MediaPlan | null>(null);
  const [calendar, setCalendar] = useState<CalendarItem[]>([]);
  const [history, setHistory] = useState<ContentHistory | null>(null);
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [projects, setProjects] = useState<MediaProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ done: 0, total: 0, failed: 0 });
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [editingMaterialId, setEditingMaterialId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editorDraft, setEditorDraft] = useState<CalendarItemDraft | null>(null);
  const [contentFilter, setContentFilter] = useState<"all" | "ready" | "review" | "approved" | "published" | "overdue">("all");
  const [visaoFila, setVisaoFila] = useState<"lista" | "calendario">("lista");
  const [publicacoes, setPublicacoes] = useState<PublicacaoResumo[]>([]);
  const [selectedContentIds, setSelectedContentIds] = useState<string[]>([]);
  const [batchApproving, setBatchApproving] = useState(false);
  const [approvingPlan, setApprovingPlan] = useState(false);
  const [planApprovalError, setPlanApprovalError] = useState("");
  const [savingPublicationMode, setSavingPublicationMode] = useState(false);
  const [generatingBatch, setGeneratingBatch] = useState(false);
  const [frameBusy, setFrameBusy] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<MarketingCapabilities | null>(null);

  const planRef = useRef<MediaPlan | null>(null);
  const calendarRef = useRef<CalendarItem[]>([]);
  const assetsRef = useRef<MediaAsset[]>([]);
  const projectsRef = useRef<MediaProject[]>([]);

  const query = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const requestedCalendarItemId = query.get("calendarItemId")?.trim() ?? "";
  const requestedCampaignId = query.get("campaignId")?.trim() ?? "";
  const requestedFilter = query.get("materialFilter");
  useEffect(() => {
    setContentFilter(requestedFilter === "overdue" || requestedFilter === "review" || requestedFilter === "ready" ? requestedFilter : "all");
  }, [requestedFilter, requestedCampaignId]);
  const requestedMediaPlanId = query.get("mediaPlanId")?.trim() ?? "";
  const fromMediaCalendar = query.get("from") === "media-calendar";

  const load = useCallback(async () => {
    if (!tenantId) return;
    try {
      const headers = authHeaders();
      const [planResponse, calendarResponse, contentResponse, imageResponse, videoResponse, projectsResponse, publicationsResponse, capabilitiesResponse] = await Promise.all([
        fetch(`/api/tenants/${tenantId}/media-plan`, { headers }),
        fetch(`/api/tenants/${tenantId}/content-calendar`, { headers }),
        fetch(`/api/tenants/${tenantId}/content`, { headers }),
        fetch(`/api/tenants/${tenantId}/media/assets?type=image&limit=150`, { headers }),
        fetch(`/api/tenants/${tenantId}/media/assets?type=video&limit=150`, { headers }),
        fetch(`/api/tenants/${tenantId}/media/projects?limit=100`, { headers }),
        fetch(`/api/tenants/${tenantId}/social-publications`, { headers }),
        fetch(`/api/tenants/${tenantId}/marketing/capabilities`, { headers, cache: "no-store" }),
      ]);

      const nextPlan = planResponse.ok ? await planResponse.json() as MediaPlan | null : null;
      const rawCalendar = calendarResponse.ok ? await calendarResponse.json() as CalendarItem[] : [];
      const nextHistory = contentResponse.ok ? await contentResponse.json() as ContentHistory : null;
      const imagePayload = imageResponse.ok ? await imageResponse.json() as { assets?: MediaAsset[] } : {};
      const videoPayload = videoResponse.ok ? await videoResponse.json() as { assets?: MediaAsset[] } : {};
      const projectPayload = projectsResponse.ok ? await projectsResponse.json() as { projects?: MediaProject[] } : {};
      const publicationPayload = publicationsResponse.ok ? await publicationsResponse.json() as { publications?: PublicacaoResumo[] } : {};
      const nextAssets = [...(imagePayload.assets ?? []), ...(videoPayload.assets ?? [])];
      const nextCalendar = nextPlan
        ? rawCalendar.filter((item) => item.mediaPlanId === nextPlan.id)
        : [];
      const nextProjects = (projectPayload.projects ?? []).filter((project) =>
        project.source === "content_generator" || project.context?.["calendarItemId"],
      );

      setPlan(nextPlan);
      setCalendar(nextCalendar);
      setHistory(nextHistory);
      setAssets(nextAssets);
      setProjects(nextProjects);
      setPublicacoes(publicationPayload.publications ?? []);
      if (capabilitiesResponse.ok) {
        const payload = await capabilitiesResponse.json() as { capabilities?: MarketingCapabilities };
        setCapabilities(payload.capabilities ?? null);
      }
      planRef.current = nextPlan;
      calendarRef.current = nextCalendar;
      assetsRef.current = nextAssets;
      projectsRef.current = nextProjects;
    } catch (error) {
      toast({
        title: "Não foi possível carregar a fila de produção",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [tenantId, toast]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    if (!tenantId || !plan) return;
    const timer = window.setInterval(() => { void load(); }, 12000);
    return () => window.clearInterval(timer);
  }, [tenantId, plan?.id, load]);

  const patchCalendar = useCallback(async (itemId: string, patch: Record<string, unknown>) => {
    const response = await fetch(`/api/content-calendar/${itemId}`, {
      method: "PATCH",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null) as { error?: string } | null;
      throw new Error(payload?.error || "Falha ao sincronizar a produção com o Plano de Mídia.");
    }
    const updated = await response.json() as CalendarItem;
    const next = calendarRef.current.map((item) => item.id === itemId ? updated : item);
    calendarRef.current = next;
    setCalendar(next);
    return updated;
  }, []);

  const ensureMediaProject = useCallback(async (item: CalendarItem, campaign: MediaPlanCampaign | null) => {
    const existing = projectsRef.current.find((project) => project.context?.["calendarItemId"] === item.id);
    if (existing) return existing;

    const response = await fetch(`/api/tenants/${tenantId}/media/projects`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        title: `${campaign?.nome ?? "Plano de Mídia"} · ${item.temaSugerido}`,
        kind: mediaProjectKind(item.tipo),
        source: "content_generator",
        context: {
          source: "media-plan",
          mediaPlanId: item.mediaPlanId ?? planRef.current?.id,
          campaignId: campaign?.id,
          campaignName: campaign?.nome,
          calendarItemId: item.id,
          channel: item.canal,
          contentType: item.tipo,
          versionCount: 0,
          attemptCount: 0,
          failureCount: 0,
          lastStatus: "planned",
        },
      }),
    });
    if (!response.ok) throw new Error("Falha ao criar o histórico de versões na Central de Mídias.");
    const payload = await response.json() as { project: MediaProject };
    projectsRef.current = [payload.project, ...projectsRef.current];
    setProjects(projectsRef.current);
    return payload.project;
  }, [tenantId]);

  const recordProjectEvent = useCallback(async (
    item: CalendarItem,
    campaign: MediaPlanCampaign | null,
    event: {
      operation: string;
      label: string;
      status: string;
      contentGenerationId?: string;
      variationIndex?: number;
      review?: AutomaticReview;
      error?: string;
      selectedMedia?: MediaAsset[];
      generatedType?: string;
      generationBrief?: { model: string; direction: string; references: string[] };
    },
  ) => {
    const project = await ensureMediaProject(item, campaign);
    const currentContext = { ...(project.context ?? {}) };
    const currentVersions = Number(currentContext["versionCount"] ?? 0);
    const currentAttempts = Number(currentContext["attemptCount"] ?? 0);
    const currentFailures = Number(currentContext["failureCount"] ?? 0);
    const isSuccessfulGeneration = event.operation === "content_generation";
    const isFailure = event.operation === "generation_failed";
    const versionNumber = isSuccessfulGeneration ? currentVersions + 1 : currentVersions;

    const versionResponse = await fetch(`/api/tenants/${tenantId}/media/projects/${project.id}/versions`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({
        operation: event.operation,
        label: event.label,
        metadata: {
          source: "media-plan",
          mediaPlanId: item.mediaPlanId ?? planRef.current?.id,
          campaignId: campaign?.id,
          campaignName: campaign?.nome,
          calendarItemId: item.id,
          contentGenerationId: event.contentGenerationId,
          variationIndex: event.variationIndex ?? 0,
          contentVersion: versionNumber,
          channel: item.canal,
          contentType: item.tipo,
          generatedType: event.generatedType,
          generationBrief: event.generationBrief,
          scheduledDate: item.dataAgendada,
          theme: item.temaSugerido,
          status: event.status,
          automaticReview: event.review,
          error: event.error,
          mediaProvenance: (event.selectedMedia ?? []).map((asset) => ({
            assetId: asset.id,
            type: asset.type,
            source: asset.source,
            role: asset.role,
            filename: asset.originalFilename,
          })),
          recordedAt: new Date().toISOString(),
        },
      }),
    });
    if (!versionResponse.ok) return;

    const nextContext = {
      ...currentContext,
      versionCount: versionNumber,
      attemptCount: currentAttempts + (isSuccessfulGeneration || isFailure ? 1 : 0),
      failureCount: currentFailures + (isFailure ? 1 : 0),
      lastStatus: event.status,
      lastContentGenerationId: event.contentGenerationId ?? currentContext["lastContentGenerationId"],
      lastGenerationBrief: isSuccessfulGeneration ? event.generationBrief : currentContext["lastGenerationBrief"],
      lastReviewStatus: event.review?.status ?? currentContext["lastReviewStatus"],
      lastReviewWarnings: event.review?.warnings ?? currentContext["lastReviewWarnings"],
      updatedFromPlanAt: new Date().toISOString(),
    };
    const projectResponse = await fetch(`/api/tenants/${tenantId}/media/projects/${project.id}`, {
      method: "PATCH",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ status: event.status === "failed" ? project.status : "ready", context: nextContext }),
    });
    if (projectResponse.ok) {
      const payload = await projectResponse.json() as { project: MediaProject };
      projectsRef.current = projectsRef.current.map((entry) => entry.id === project.id ? payload.project : entry);
      setProjects(projectsRef.current);
    }
  }, [ensureMediaProject, tenantId]);

  const visibleItems = useMemo(() => {
    if (!plan) return [];
    if (!requestedCampaignId) return calendar;
    const campaign = (plan.conteudo.campanhas ?? []).find((entry) => entry.id === requestedCampaignId);
    if (!campaign) return [];
    return calendar.filter((item) => normalize(campaignNameFromPilar(item.pilar)) === normalize(campaign.nome));
  }, [calendar, plan, requestedCampaignId]);

  const currentItem = useMemo(
    () => calendar.find((item) => item.id === requestedCalendarItemId) ?? null,
    [calendar, requestedCalendarItemId],
  );
  const currentCampaign = campaignForItem(plan, currentItem);

  const generationById = useMemo(() => {
    const map = new Map<string, ContentGeneration>();
    (history?.items ?? []).forEach((item) => map.set(item.id, item));
    return map;
  }, [history]);

  const projectByItem = useMemo(() => {
    const map = new Map<string, MediaProject>();
    projects.forEach((project) => {
      const itemId = typeof project.context?.["calendarItemId"] === "string" ? String(project.context?.["calendarItemId"]) : "";
      if (itemId) map.set(itemId, project);
    });
    return map;
  }, [projects]);

  const productionSummary = useMemo(() => {
    const values = { ready: 0, review: 0, approved: 0, published: 0, pending: 0 };
    visibleItems.forEach((item) => {
      const code = operationalCode(item);
      if (code === "authorized" || (item.status === "planejado" && !item.contentGenerationId)) values.ready += 1;
      else if (code === "in_review" || code === "producing") values.review += 1;
      else if (code === "approved" || code === "scheduled") values.approved += 1;
      else if (code === "published") values.published += 1;
      else if (!FINAL_STATUSES.has(item.status)) values.pending += 1;
    });
    return values;
  }, [visibleItems]);

  const batchEligible = useMemo(
    () => visibleItems.filter((item) => (item.status === "aprovado" || item.status === "planejado") && !item.contentGenerationId && DIRECT_GENERATOR_TYPES.has(item.tipo)),
    [visibleItems],
  );

  const filteredItems = useMemo(() => {
    if (contentFilter === "all") return visibleItems;
    return visibleItems.filter((item) => {
      const code = operationalCode(item);
      if (contentFilter === "overdue") return !FINAL_STATUSES.has(item.status) && new Date(item.dataAgendada).getTime() < Date.now();
      if (contentFilter === "ready") return code === "authorized" || (item.status === "planejado" && !item.contentGenerationId);
      if (contentFilter === "review") return code === "in_review" || code === "producing";
      if (contentFilter === "approved") return code === "approved" || code === "scheduled";
      if (contentFilter === "published") return code === "published";
      return true;
    });
  }, [contentFilter, visibleItems]);

  // Desempenho por peça: liga a publicação ao item do calendário (metadata.calendarItemId)
  // ou pelo contentIdPublicado gravado no próprio item.
  const metricasPorItem = useMemo(() => {
    const mapa = new Map<string, Record<string, number>>();
    for (const publicacao of publicacoes) {
      const metricas = publicacao.metrics;
      if (!metricas || Object.keys(metricas).length === 0) continue;
      const chave = typeof publicacao.metadata?.calendarItemId === "string"
        ? publicacao.metadata.calendarItemId
        : null;
      if (chave && !mapa.has(chave)) mapa.set(chave, metricas);
    }
    for (const item of calendar) {
      const id = item.contentIdPublicado;
      if (!id) continue;
      const publicacao = publicacoes.find((p) => p.id === id);
      if (publicacao?.metrics && Object.keys(publicacao.metrics).length > 0 && !mapa.has(item.id)) {
        mapa.set(item.id, publicacao.metrics);
      }
    }
    return mapa;
  }, [publicacoes, calendar]);

  const approvableSelectedItems = useMemo(
    () => visibleItems.filter((item) => selectedContentIds.includes(item.id) && item.status === "gerado" && Boolean(item.contentGenerationId)),
    [selectedContentIds, visibleItems],
  );

  // Abrir uma peça pelo calendário volta para a lista já com o editor dela aberto.
  const abrirDoCalendario = useCallback((id: string) => {
    setVisaoFila("lista");
    setExpandedItemId(id);
    window.setTimeout(() => {
      document
        .querySelector(`[data-vendorai-item-id="${id}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 80);
  }, []);

  // Reagendar por arrasto: otimista no servidor, com rollback em caso de falha.
  const moverDoCalendario = useCallback(async (id: string, dia: string) => {
    const item = calendarRef.current.find((calendarItem) => calendarItem.id === id);
    if (!item) return;
    if (item.status === "publicado") {
      toast({ title: "Peça já publicada", description: "Não é possível reagendar algo que já foi publicado.", variant: "destructive" });
      return;
    }
    const anterior = String(item.dataAgendada ?? "").slice(0, 10);
    if (anterior === dia) return;
    try {
      await patchCalendar(id, { dataAgendada: dia });
      const [ano, mes, d] = dia.split("-");
      toast({ title: "Peça reagendada", description: `${item.canal} · ${item.temaSugerido.slice(0, 60)} → ${d}/${mes}/${ano}` });
    } catch (erro) {
      toast({
        title: "Não foi possível reagendar",
        description: erro instanceof Error ? erro.message : String(erro),
        variant: "destructive",
      });
    }
  }, [patchCalendar, toast]);

  const ownImages = assets.filter((asset) => asset.type === "image" && ["upload", "imported"].includes(asset.source));
  const ownVideos = assets.filter((asset) => asset.type === "video" && ["upload", "imported"].includes(asset.source));

  function buildMarketingContext(campaign: MediaPlanCampaign, item: CalendarItem) {
    const channel = campaign.canais.find((entry) => normalize(entry.canal) === normalize(item.canal));
    return {
      nicheId: `media-plan:${campaign.id}`,
      nicheName: `${item.canal} · ${item.temaSugerido}`,
      productIds: [`custom:media-plan:${campaign.id}`],
      productNames: [campaign.produtoServico],
      audienceSegment: campaign.publico,
      audienceNiche: campaign.publico,
      campaignGoal: `${item.temaSugerido}. Objetivo da campanha: ${campaign.objetivo}. Direção: ${campaign.mensagemCentral}`,
      locationRegion: campaign.regiao,
      projectName: campaign.nome,
      specificDetails: [
        `Ação do calendário: ${item.temaSugerido}`,
        `Canal: ${item.canal}`,
        `Formato: ${item.tipo.replaceAll("_", " ")}`,
        `Pilar: ${contentPillarFromPilar(item.pilar)}`,
        `Oferta: ${campaign.oferta}`,
        channel?.funcao ? `Função desta mídia: ${channel.funcao}` : "",
      ].filter(Boolean).join(" | "),
      mandatoryDifferentiators: campaign.mensagemCentral,
      restrictions: campaign.regraComunicacaoGeografica,
      primaryKpi: channel?.kpiPrincipal || campaign.kpiPrincipal,
      campaignId: campaign.id,
      campaignName: campaign.nome,
    };
  }

  function prepareExecutionContext(item: CalendarItem, campaign: MediaPlanCampaign) {
    const marketingContext = buildMarketingContext(campaign, item);
    const references = referenceMediaForItem(assetsRef.current, campaign, item);
    sessionStorage.setItem(ACTIVE_BRIEFING_KEY, JSON.stringify({
      tenantId,
      campaignId: campaign.id,
      campaignName: campaign.nome,
      marketingContext,
    }));
    sessionStorage.setItem(MEDIA_PLAN_EXECUTION_KEY, JSON.stringify({
      source: "media-calendar",
      tenantId,
      mediaPlanId: planRef.current?.id,
      periodoDias: planRef.current?.conteudo.periodoDias,
      campaign,
      calendarItem: item,
      marketingContext,
      referenceMedia: references.map((asset, index) => ({
        assetId: asset.id,
        type: asset.type,
        role: asset.role || "auto",
        importance: index === 0 ? "preferred" : "reference",
        order: index,
        originalFilename: asset.originalFilename,
        storageUrl: asset.storageUrl,
        mimeType: asset.mimeType,
        metadata: asset.metadata,
      })),
      savedAt: new Date().toISOString(),
    }));
    return references;
  }

  async function generateDirectItem(item: CalendarItem, silent = false) {
    const currentPlan = planRef.current;
    if (!currentPlan) {
      if (!silent) toast({ title: "Plano de Mídia não encontrado", variant: "destructive" });
      return false;
    }
    // O material pode ser gerado antes da aprovação do plano: a aprovação é da
    // peça, olhando o resultado. O plano aprovado é pré-requisito do lote, não
    // desta geração individual.
    if (currentPlan.conteudo.statusPlanejamento !== "aprovado" && !silent) {
      toast({
        title: "Gerando antes de aprovar o plano",
        description: "A peça usa o briefing atual. Aprovar o planejamento depois libera o lote completo e a publicação.",
      });
    }
    const campaign = campaignForItem(currentPlan, item);
    const generatedType = calendarTypeToGenerator(item.tipo);
    if (!campaign || !generatedType) {
      if (!silent) {
        toast({
          title: "Campanha não identificada",
          description: "A geração foi bloqueada para evitar usar contexto de outra campanha.",
          variant: "destructive",
        });
      }
      return false;
    }
    // Fluxo do solicitante: gerar o material primeiro e aprovar a PEÇA depois.
    // "planejado" passa a ser aceito; a aprovação do briefing deixa de ser pré-requisito.
    if (!["planejado", "aprovado", "gerado"].includes(item.status)) return false;

    setActionBusy(item.id);
    const previousStatus = item.status;
    const previousGenerationId = item.contentGenerationId ?? null;
    const previousVariationIdx = item.variationIdx ?? null;
    const selectedMedia = selectRelevantOwnedMedia(
      assetsRef.current,
      campaign,
      item,
      item.tipo === "carrossel" ? 6 : 3,
      ["image"],
    );
    const siblingThemes = calendarRef.current
      .filter((entry) => entry.id !== item.id && campaignNameFromPilar(entry.pilar) === campaignNameFromPilar(item.pilar) && entry.contentGenerationId)
      .slice(-4)
      .map((entry) => entry.temaSugerido);
    const channel = campaign.canais.find((entry) => normalize(entry.canal) === normalize(item.canal));
    const carousel = item.tipo === "carrossel";
    const model = carousel ? "Carrossel de oferta em quatro cards" : "Peça de divulgação";
    const direction = [
      item.temaSugerido,
      carousel
        ? "Modelo de carrossel em quatro cards, nesta ordem: convite com benefício principal, experiência ou aplicação, itens confirmados da oferta, chamada para ação. Cada card deve comunicar uma ideia e complementar o anterior."
        : "Estruture a peça com benefício principal, informação concreta e chamada para ação coerente com a oferta.",
      "Use somente preços, datas, disponibilidade e benefícios confirmados no briefing. Se estiverem pendentes, convide o público a consultar as condições.",
      `Campanha: ${campaign.nome}`,
      `Objetivo: ${campaign.objetivo}`,
      `Produto/serviço: ${campaign.produtoServico}`,
      `Público: ${campaign.publico}`,
      `Oferta: ${campaign.oferta}`,
      `Mensagem central: ${campaign.mensagemCentral}`,
      `Canal: ${item.canal}`,
      channel?.funcao ? `Função desta mídia: ${channel.funcao}` : "",
      `Pilar: ${contentPillarFromPilar(item.pilar)}`,
      `KPI: ${channel?.kpiPrincipal || campaign.kpiPrincipal}`,
      `Regra de comunicação: ${campaign.regraComunicacaoGeografica}`,
      siblingThemes.length > 0 ? `Evite repetir ganchos e abordagens: ${siblingThemes.join(" / ")}` : "",
    ].filter(Boolean).join(" | ");

    prepareExecutionContext(item, campaign);

    let claimed = false;
    try {
      // Claim atômico no servidor: duas abas (ou tela + worker) não geram a
      // mesma peça duas vezes. 409 = outra produção já está em andamento.
      const claimResponse = await fetch(`/api/tenants/${tenantId}/content-calendar/${item.id}/iniciar-producao`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (claimResponse.status === 409) {
        if (!silent) toast({ title: "Esta peça já está em produção", description: "Outra sessão ou o worker já iniciou esta ação.", variant: "destructive" });
        return false;
      }
      const claimBody = await claimResponse.json().catch(() => ({})) as { claimed?: boolean; error?: string };
      if (!claimResponse.ok) throw new Error(claimBody.error ?? "Não foi possível reservar a produção desta peça.");
      claimed = Boolean(claimBody.claimed);

      const response = await fetch(`/api/tenants/${tenantId}/content/generate`, {
        method: "POST",
        headers: {
          ...authHeaders(),
          "Content-Type": "application/json",
          "x-vendorai-calendar-item-id": item.id,
          "x-vendorai-media-plan-id": currentPlan.id,
          "x-vendorai-campaign-id": campaign.id,
        },
        body: JSON.stringify({
          type: generatedType,
          theme: direction,
          variations: 1,
          imageCount: carousel ? GUIDED_CAROUSEL_CARD_COUNT : 1,
          contentFormat: item.tipo === "stories" ? "stories" : "feed_portrait",
          aspectRatio: item.tipo === "stories" ? "9:16" : "4:5",
          postObjective: campaign.objetivo,
          [carousel ? "imageUrls" : "postMaterialUrls"]: selectedMedia.map((asset) => normalizeMediaUrl(asset.storageUrl)),
        }),
      });
      const payload = await response.json().catch(() => ({})) as ContentGeneration & { error?: string };
      if (!response.ok || !payload.id) {
        throw new Error(payload.error ?? "Não foi possível gerar esta peça.");
      }

      const review = runAutomaticReview(item, campaign, payload, selectedMedia);
      await patchCalendar(item.id, {
        status: "gerado",
        contentGenerationId: payload.id,
        variationIdx: 0,
      });
      await recordProjectEvent(item, campaign, {
        operation: "content_generation",
        label: `Versão de conteúdo · ${item.temaSugerido}`,
        status: "generated",
        contentGenerationId: payload.id,
        variationIndex: 0,
        review,
        selectedMedia,
        generatedType: payload.type,
        generationBrief: {
          model,
          direction,
          references: selectedMedia.map((asset) => asset.originalFilename || asset.id),
        },
      }).catch(() => undefined);
      await load();
      setExpandedItemId(item.id);
      if (!silent) {
        toast({
          title: "Peça gerada automaticamente",
          description: selectedMedia.length > 0
            ? `O briefing do plano foi usado com ${selectedMedia.length} referência(s) da Central de Mídias.`
            : "O briefing completo do Plano de Mídia foi usado. Revise a peça antes de aprovar.",
        });
      }
      return true;
    } catch (error) {
      await patchCalendar(item.id, {
        status: previousStatus,
        contentGenerationId: previousGenerationId,
        ...(claimed ? { variationIdx: previousVariationIdx } : {}),
      }).catch(() => undefined);
      await recordProjectEvent(item, campaign, {
        operation: "generation_failed",
        label: `Falha de geração · ${item.temaSugerido}`,
        status: "failed",
        error: error instanceof Error ? error.message : "Falha desconhecida",
        selectedMedia,
      }).catch(() => undefined);
      if (!silent) toast({ title: "Não foi possível gerar", description: error instanceof Error ? error.message : "Tente novamente.", variant: "destructive" });
      return false;
    } finally {
      setActionBusy(null);
    }
  }

  function openExecutor(item: CalendarItem) {
    const currentPlan = planRef.current;
    // O executor abre a partir do item, não do status global do plano: um novo
    // lote em revisão não impede conferir/produzir peças de lotes anteriores.
    // "planejado" também abre — gerar antes de aprovar é o fluxo pedido; a
    // aprovação acontece na peça, olhando o resultado.
    if (!currentPlan) {
      toast({ title: "Plano de Mídia não encontrado", variant: "destructive" });
      return;
    }
    if (!canProducePiece(item.status)) {
      toast({
        title: "Esta peça não pode ser produzida agora",
        description: pieceProductionBlocker(item.status) ?? undefined,
        variant: "destructive",
      });
      return;
    }
    const campaign = campaignForItem(currentPlan, item);
    if (!campaign) {
      toast({
        title: "Campanha não identificada",
        description: "Esta ação não será aberta até o vínculo com a campanha correta ser confirmado.",
        variant: "destructive",
      });
      return;
    }

    if (DIRECT_GENERATOR_TYPES.has(item.tipo)) {
      void generateDirectItem(item);
      return;
    }

    const references = prepareExecutionContext(item, campaign);
    const commonParams = new URLSearchParams({
      from: "media-calendar",
      mediaPlanId: currentPlan.id,
      campaignId: campaign.id,
      calendarItemId: item.id,
    });
    const bestVideo = references.find((asset) => asset.type === "video");
    if (bestVideo) commonParams.set("mediaAssetId", bestVideo.id);
    const common = commonParams.toString();

    if (VIDEO_TYPES.has(item.tipo)) {
      navigate(`/content-studio/video?${common}`);
      return;
    }
    if (["meta_ad", "search_ad", "display_ad", "performance_max"].includes(item.tipo)) {
      navigate(`/ads?${common}`);
      return;
    }
    if (["landing_page", "site"].includes(item.tipo)) {
      navigate(`/content?tab=campanhas&view=lp&${common}`);
      return;
    }
    if (item.tipo === "blog") {
      navigate(`/content-autopilot?${common}`);
      return;
    }
    if (["whatsapp", "email"].includes(item.tipo)) {
      navigate(`/content?tab=campanhas&view=organicas&${common}`);
      return;
    }
    if (item.tipo === "sms") {
      toast({
        title: "SMS ainda não tem executor nativo",
        description: "A ação continua preservada no plano até existir uma integração real de SMS.",
      });
      return;
    }
    toast({ title: "Executor não identificado", description: "A peça permanece no Plano de Mídia sem perder o briefing." });
  }

  function openItemEditor(item: CalendarItem) {
    setExpandedItemId(null);
    setEditingItemId(item.id);
    setEditorDraft({
      temaSugerido: item.temaSugerido,
      dataAgendada: item.dataAgendada,
      canal: item.canal,
      tipo: item.tipo,
      contentPillar: contentPillarFromPilar(item.pilar),
    });
  }

  function closeItemEditor() {
    setEditingItemId(null);
    setEditorDraft(null);
  }

  // Refazer a imagem da peça em qualidade maior (custa mais que o rascunho).
  async function refazerEmAlta(item: CalendarItem) {
    if (!item.contentGenerationId) return;
    const confirmado = window.confirm(
      "Refazer a imagem em qualidade maior (FLUX Ultra)?\n\nCusta mais que o rascunho e substitui a imagem atual desta peça.",
    );
    if (!confirmado) return;
    setActionBusy(item.id);
    try {
      const resposta = await fetch(
        `/api/tenants/${tenantId}/content/${item.contentGenerationId}/variations/${item.variationIdx ?? 0}/generate-image`,
        { method: "POST", headers: { ...authHeaders(), "Content-Type": "application/json" }, body: JSON.stringify({ tier: "premium" }) },
      );
      const corpo = await resposta.json().catch(() => null) as { error?: string } | null;
      if (!resposta.ok) throw new Error(corpo?.error || "Falha ao refazer a imagem.");
      toast({ title: "Imagem refeita em alta qualidade", description: "A peça foi atualizada com o motor premium." });
      await load();
    } catch (erro) {
      toast({
        title: "Não foi possível refazer",
        description: erro instanceof Error ? erro.message : String(erro),
        variant: "destructive",
      });
    } finally {
      setActionBusy(null);
    }
  }

  async function persistItemEditor(item: CalendarItem, approveAfterSave = false) {
    if (!editorDraft || editingItemId !== item.id) return false;
    const temaSugerido = editorDraft.temaSugerido.trim();
    const canal = editorDraft.canal.trim();
    const contentPillar = editorDraft.contentPillar.trim();

    if (!temaSugerido || !editorDraft.dataAgendada || !canal || !contentPillar) {
      toast({
        title: "Preencha os campos obrigatórios",
        description: "Tema, data, canal e direcionamento precisam estar preenchidos.",
        variant: "destructive",
      });
      return false;
    }

    setActionBusy(item.id);
    try {
      const campaignName = campaignNameFromPilar(item.pilar);
      await patchCalendar(item.id, {
        temaSugerido,
        dataAgendada: editorDraft.dataAgendada,
        canal,
        tipo: editorDraft.tipo,
        pilar: `${campaignName} · ${contentPillar}`,
        ...(approveAfterSave ? { status: "aprovado" } : {}),
      });
      toast({
        title: approveAfterSave ? "Item salvo e aprovado" : "Alterações salvas",
        description: approveAfterSave
          ? "O conteúdo foi atualizado e está liberado para produção."
          : "O mesmo item do planejamento foi atualizado, sem criar uma cópia.",
      });
      closeItemEditor();
      return true;
    } catch (error) {
      toast({
        title: approveAfterSave ? "Não foi possível aprovar" : "Não foi possível salvar",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
      return false;
    } finally {
      setActionBusy(null);
    }
  }

  async function removePlannedItem(item: CalendarItem) {
    const confirmed = window.confirm(`Remover "${item.temaSugerido}" deste planejamento?`);
    if (!confirmed) return;

    setActionBusy(item.id);
    try {
      const response = await fetch(`/api/content-calendar/${item.id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || "Falha ao remover o item do planejamento.");
      }
      const next = calendarRef.current.filter((calendarItem) => calendarItem.id !== item.id);
      calendarRef.current = next;
      setCalendar(next);
      closeItemEditor();
      toast({ title: "Item removido", description: "A ação foi retirada deste planejamento." });
    } catch (error) {
      toast({
        title: "Não foi possível remover",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setActionBusy(null);
    }
  }

  function approvalErrorMessage(error: unknown) {
    const message = error instanceof Error ? error.message : "Tente novamente.";
    if (message.toLowerCase().includes("permissão de marketing")) {
      return `${message} Peça a um administrador do tenant para liberar a permissão de Marketing deste usuário.`;
    }
    if (message.toLowerCase().includes("vídeo")) {
      return `${message} Gere ou monte o vídeo antes de aprovar.`;
    }
    return message;
  }

  async function approveContent(item: CalendarItem) {
    if (!item.contentGenerationId) return;
    const campaign = campaignForItem(planRef.current, item);
    setActionBusy(item.id);
    try {
      const updated = await patchCalendar(item.id, { status: "aprovado" });
      await recordProjectEvent(updated, campaign, {
        operation: "content_approval",
        label: `Conteúdo aprovado · ${item.temaSugerido}`,
        status: "approved",
        contentGenerationId: item.contentGenerationId,
        variationIndex: item.variationIdx ?? 0,
      }).catch(() => undefined);
      toast({ title: "Conteúdo aprovado", description: "O status voltou para o Plano de Mídia e ficou registrado no histórico." });
      await load();
    } catch (error) {
      toast({ title: "Não foi possível aprovar", description: approvalErrorMessage(error), variant: "destructive" });
    } finally {
      setActionBusy(null);
    }
  }

  async function approveSelectedContent() {
    if (approvableSelectedItems.length === 0 || batchApproving) return;
    const blockedByMedia = approvableSelectedItems.filter((item) => {
      const action = pieceActionFor(item, generationById.get(item.contentGenerationId ?? ""));
      return action.code !== "approve" || !action.enabled;
    });
    const targets = approvableSelectedItems.filter((item) => !blockedByMedia.includes(item));
    if (targets.length === 0) {
      toast({
        title: "Nenhuma peça pronta para aprovar",
        description: "As peças selecionadas ainda não têm mídia final. Gere ou monte a mídia e tente de novo.",
        variant: "destructive",
      });
      return;
    }
    setBatchApproving(true);
    let approved = 0;
    try {
      for (const item of targets) {
        const campaign = campaignForItem(planRef.current, item);
        const updated = await patchCalendar(item.id, { status: "aprovado" });
        approved += 1;
        await recordProjectEvent(updated, campaign, {
          operation: "content_approval",
          label: `Conteúdo aprovado · ${item.temaSugerido}`,
          status: "approved",
          contentGenerationId: item.contentGenerationId ?? undefined,
          variationIndex: item.variationIdx ?? 0,
        }).catch(() => undefined);
      }
      setSelectedContentIds([]);
      await load();
      toast({
        title: "Conteúdos aprovados",
        description: blockedByMedia.length > 0
          ? `${approved} conteúdo(s) aprovados. ${blockedByMedia.length} peça(s) continuam aguardando a mídia final.`
          : `${approved} conteúdo(s) aprovados em lote.`,
      });
    } catch (error) {
      toast({
        title: "Aprovação em lote interrompida",
        description: approvalErrorMessage(error),
        variant: "destructive",
      });
      await load();
    } finally {
      setBatchApproving(false);
    }
  }

  async function updatePublicationMode(modo: "manual" | "automatico") {
    const currentPlan = planRef.current;
    if (!currentPlan || savingPublicationMode) return;
    if (modo === "automatico") {
      const confirmed = window.confirm(
        "Ativar publicação automática?\n\nA IA produz as peças pendentes do plano (até 50 gerações por mês). Depois que você aprovar cada peça, o VendorAI publica nos canais conectados na data e hora do calendário, sem pedir confirmação.",
      );
      if (!confirmed) return;
    }
    setSavingPublicationMode(true);
    try {
      const settings = currentPlan.conteudo.publicacaoOrganica;
      const response = await fetch(`/api/tenants/${tenantId}/media-plan/${currentPlan.id}`, {
        method: "PATCH",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({
          patch: {
            publicacaoOrganica: {
              modo,
              horario: settings?.horario ?? "10:00",
              timezone: settings?.timezone ?? "America/Sao_Paulo",
            },
          },
          aprovar: currentPlan.conteudo.statusPlanejamento === "aprovado",
        }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || "Não foi possível salvar o modo de publicação.");
      }
      toast({
        title: modo === "automatico" ? "Publicação automática ativada" : "Publicação manual ativada",
        description: modo === "automatico"
          ? "As peças aprovadas serão publicadas nos canais conectados seguindo o calendário."
          : "As peças aprovadas vão aguardar publicação manual.",
      });
      await load();
    } catch (error) {
      toast({
        title: "Não foi possível alterar a publicação",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setSavingPublicationMode(false);
    }
  }

  async function approvePlan() {
    if (!plan || approvingPlan) return;
    setApprovingPlan(true);
    setPlanApprovalError("");
    try {
      const response = await fetch(`/api/tenants/${tenantId}/media-plan/${plan.id}`, {
        method: "PATCH",
        headers: { ...authHeaders(), "Content-Type": "application/json" } as Record<string, string>,
        body: JSON.stringify({ patch: { campanhas: plan.conteudo.campanhas ?? [] }, aprovar: true }),
      });
      const payload = await response.json().catch(() => ({})) as MediaPlan & { error?: string; issues?: Array<{ message?: string }> };
      if (!response.ok) {
        // O servidor devolve o que falta (campanha/canal). Mostrar só o texto
        // genérico deixava o usuário sem saber o que corrigir.
        const details = (payload.issues ?? [])
          .map((issue) => String(issue?.message ?? "").trim())
          .filter(Boolean);
        throw new Error(details.length > 0 ? details.join(" ") : (payload.error ?? "Não foi possível aprovar o planejamento."));
      }
      await load();
      toast({
        title: "Planejamento aprovado",
        description: "As peças podem ser geradas em lote e a publicação segue o modo configurado. A aprovação final continua sendo de cada peça.",
      });
    } catch (error) {
      setPlanApprovalError(error instanceof Error ? error.message : "Não foi possível aprovar o planejamento.");
    } finally {
      setApprovingPlan(false);
    }
  }

  async function generateNextBatch() {
    if (!plan || generatingBatch) return;
    setGeneratingBatch(true);
    try {
      const response = await fetch(`/api/tenants/${tenantId}/content-calendar/gerar`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaPlanId: plan.id,
          semanas: Math.max(1, Math.ceil(Number(plan.conteudo.periodoDias ?? 30) / 7)),
          substituirPlanejado: false,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "Não foi possível gerar o próximo lote.");
      const count = Array.isArray(body) ? body.length : 10;
      toast({ title: "Próximo lote criado", description: `${count} novas ações aguardam aprovação na aba Campanhas.` });
      await load();
    } catch (error) {
      toast({
        title: "Não foi possível gerar o próximo lote",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setGeneratingBatch(false);
    }
  }

  function selectAllReviewItems() {
    setSelectedContentIds(
      visibleItems
        .filter((item) => item.status === "gerado" && item.contentGenerationId)
        .map((item) => item.id),
    );
  }

  async function applyBrandToItem(item: CalendarItem) {
    if (!item.contentGenerationId || frameBusy) return;
    setFrameBusy(item.id);
    try {
      const response = await fetch(
        `/api/tenants/${tenantId}/content/${item.contentGenerationId}/variations/${item.variationIdx ?? 0}/apply-brand-frame`,
        { method: "POST", headers: authHeaders() },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error ?? "Não foi possível aplicar a marca na peça.");
      toast({
        title: "Marca aplicada",
        description: `Logo, “${body.headline ?? "headline"}” e CTA “${body.cta ?? "Saiba mais"}” foram compostos na imagem.`,
      });
      await load();
    } catch (error) {
      toast({
        title: "Não foi possível aplicar a marca",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setFrameBusy(null);
    }
  }

  /**
   * Editar material não pode deixar a peça "aprovado" com conteúdo diferente do
   * aprovado. O texto volta para revisão no backend; a troca de imagem é
   * devolvida aqui. Nos dois casos a edição fica registrada no histórico.
   */
  async function handleMaterialSaved(item: CalendarItem, origin: "texto" | "imagem") {
    const campaign = campaignForItem(planRef.current, item);
    if (origin === "imagem" && item.status === "aprovado") {
      await patchCalendar(item.id, { status: "gerado" }).catch(() => undefined);
    }
    await recordProjectEvent(item, campaign, {
      operation: "content_manual_edit",
      label: `${origin === "texto" ? "Texto" : "Imagem"} editado manualmente · ${item.temaSugerido}`,
      status: "edited",
      contentGenerationId: item.contentGenerationId ?? undefined,
      variationIndex: item.variationIdx ?? 0,
    }).catch(() => undefined);
    await load();
  }

  async function runBatch() {
    if (!plan || batchEligible.length === 0) return;
    setBatchRunning(true);
    setBatchProgress({ done: 0, total: batchEligible.length, failed: 0 });
    let failed = 0;
    for (let index = 0; index < batchEligible.length; index += 1) {
      const item = batchEligible[index]!;
      const ok = await generateDirectItem(item, true);
      if (!ok) failed += 1;
      setBatchProgress({ done: index + 1, total: batchEligible.length, failed });
      if ((history?.monthlyLimit ?? 50) > 0 && (history?.monthlyUsed ?? 0) + index + 1 >= (history?.monthlyLimit ?? 50)) break;
    }
    setBatchRunning(false);
    await load();
    toast({
      title: failed === 0 ? "Produção automática concluída" : "Produção concluída com pendências",
      description: failed === 0
        ? "As peças compatíveis foram criadas com o briefing do plano e estão prontas para revisão."
        : `${failed} peça(s) permaneceram prontas para nova tentativa.`,
      variant: failed === 0 ? "default" : "destructive",
    });
  }

  if (loading) {
    return (
      <div className="px-4 pt-4 md:px-6">
        <Card><CardContent className="py-4 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando produção do Plano de Mídia…</CardContent></Card>
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="px-4 pt-4 md:px-6">
        <Card className="border-dashed">
          <CardContent className="py-5 flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-start gap-3">
              <Sparkles className="h-4 w-4 mt-0.5 text-primary" />
              <div>
                <p className="text-sm font-medium">Nenhum Plano de Mídia ativo</p>
                <p className="text-xs text-muted-foreground mt-0.5">Você pode criar um plano com IA ou usar o Gerador em modo avulso.</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => navigate("/content?tab=planejamento")}>Criar planejamento</Button>
              <Button size="sm" onClick={() => navigate("/content?tab=gerador&mode=avulso")}><Plus className="h-3.5 w-3.5 mr-1" />Criar avulso</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const planApproved = plan.conteudo.statusPlanejamento === "aprovado";
  const plannedTotal = Number(plan.conteudo.totalAcoesPlanejadas ?? 0);
  const canGenerateNextBatch = planApproved
    && plannedTotal > 0
    && calendar.length < plannedTotal
    && !calendar.some((item) => item.status === "planejado");
  const automaticPublication = plan.conteudo.publicacaoOrganica?.modo === "automatico";
  const journeyPhase = deriveJourneyPhase(productionSummary);
  const journeySteps = buildJourneySteps(journeyPhase);
  const currentProject = currentItem ? projectByItem.get(currentItem.id) : undefined;
  const planMismatch = Boolean(requestedMediaPlanId && requestedMediaPlanId !== plan.id);

  return (
    <div className="px-4 pt-4 md:px-6 space-y-3" data-vendorai-content-queue>
      {planMismatch && (
        <Card className="border-amber-500/30 bg-amber-500/15">
          <CardContent className="py-3 text-sm text-amber-800 dark:text-amber-300">Este link pertence a uma versão anterior do plano. A fila abaixo mostra o planejamento atual.</CardContent>
        </Card>
      )}

      {!planApproved && (
        <Card className="border-amber-500/30 bg-amber-500/15">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="text-sm font-semibold text-amber-950 dark:text-amber-200">O Plano de Mídia ainda está em revisão</p>
              <p className="text-xs text-amber-900 dark:text-amber-300">
                Você já pode <strong>gerar peças individuais</strong> com o briefing atual e aprovar cada uma olhando o resultado.
                Aprovar o planejamento é o que libera a produção em lote e a publicação.
              </p>
              {planApprovalError ? <p className="mt-1 text-xs font-medium text-red-700 dark:text-red-300">{planApprovalError}</p> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => void approvePlan()} disabled={approvingPlan}>
                {approvingPlan ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />}
                {approvingPlan ? "Aprovando..." : "Aprovar planejamento"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => navigate(`/content?source=media-plan&tab=planejamento&mediaPlanId=${encodeURIComponent(plan.id)}`)}
              >
                Revisar planejamento
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="border-primary/20 bg-primary/[0.02]">
        <CardContent className="py-4 space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="outline" className="gap-1"><Layers3 className="h-3 w-3" />Conteúdos do plano</Badge>
                <Badge className={planApproved ? "bg-emerald-500/15" : ""}>{planApproved ? "Plano aprovado" : "Novo lote em revisão"}</Badge>
                <span className="text-xs text-muted-foreground">{plan.conteudo.periodoDias ?? 30} dias</span>
              </div>
              <p className="mt-2 text-sm font-semibold">Conteúdos do plano</p>
              <p className="text-xs text-muted-foreground mt-0.5 max-w-3xl">
                O Vendi usa somente o briefing da campanha vinculada a cada ação. Revise, aprove ou gere novamente sem preencher tudo outra vez.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {canGenerateNextBatch && (
                <Button type="button" size="sm" variant="outline" onClick={() => void generateNextBatch()} disabled={generatingBatch}>
                  {generatingBatch ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Layers3 className="h-3.5 w-3.5 mr-1" />}
                  {generatingBatch ? "Gerando lote…" : "Gerar próximo lote"}
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" onClick={() => navigate("/content?tab=gerador&mode=avulso")}>
                <Plus className="h-3.5 w-3.5 mr-1" />Criação avulsa
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
                <RefreshCw className="h-3.5 w-3.5 mr-1" />Atualizar
              </Button>
              {batchEligible.length > 0 && planApproved && (
                <Button type="button" size="sm" onClick={() => void runBatch()} disabled={batchRunning}>
                  {batchRunning ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 mr-1" />}
                  {batchRunning ? `${batchProgress.done}/${batchProgress.total}` : `Gerar conteúdos (${batchEligible.length})`}
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-[11px]">
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <Send className={`h-3.5 w-3.5 ${automaticPublication ? "text-emerald-600 dark:text-emerald-300" : "text-muted-foreground"}`} />
              <span className="font-semibold">{automaticPublication ? "Publicação automática ativada" : "Publicação manual"}</span>
              <span className="text-muted-foreground">
                {automaticPublication
                  ? "Após sua aprovação, a peça segue para os canais conectados na data e hora do calendário."
                  : "As peças aprovadas ficam aguardando publicação manual."}
              </span>
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={savingPublicationMode}
              onClick={() => void updatePublicationMode(automaticPublication ? "manual" : "automatico")}
            >
              {savingPublicationMode ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Send className="h-3 w-3 mr-1" />}
              {automaticPublication ? "Revisar antes de publicar" : "Ativar publicação automática"}
            </Button>
          </div>

          {plannedTotal > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Lote atual: <span className="font-medium">{calendar.length}</span> de{" "}
              <span className="font-medium">{plannedTotal}</span> ações planejadas
              {calendar.length < plannedTotal
                ? " — aprove e produza este lote; depois gere o próximo."
                : " — planejamento totalmente materializado."}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {journeySteps.map((step) => (
              <div key={step.label} className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                  <span className={`grid h-5 w-5 place-items-center rounded-full border text-[10px] ${
                    step.state === "done"
                      ? "border-emerald-500/30 bg-emerald-500/15 text-white"
                      : step.state === "active"
                        ? "border-2 border-primary"
                        : "border-border"
                  }`}>
                    {step.state === "done" ? "✓" : ""}
                  </span>
                  <span className={step.state === "pending" ? "text-muted-foreground" : "text-foreground"}>{step.label}</span>
                </div>
                <p className="mt-1 pl-[26px] text-[10px] text-muted-foreground">{step.help}</p>
              </div>
            ))}
          </div>

          {productionSummary.review > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-300">
              <span>
                <strong>{productionSummary.review} conteúdo(s) aguardando aprovação</strong> — selecione os itens e clique em “Aprovar selecionados”.
              </span>
              <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={selectAllReviewItems}>
                Selecionar todos
              </Button>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-5 gap-2" data-vendorai-queue-metrics>
            {[
              ["Prontos", productionSummary.ready],
              ["Em revisão", productionSummary.review],
              ["Aprovados", productionSummary.approved],
              ["Publicados", productionSummary.published],
              ["Outros", productionSummary.pending],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-md border bg-background px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
                <p className="text-lg font-semibold mt-0.5">{value}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-2 md:grid-cols-[1fr_auto] items-center rounded-lg border bg-background/70 px-3 py-2.5">
            <div>
              <p className="text-xs font-medium flex items-center gap-1.5"><Library className="h-3.5 w-3.5 text-primary" />Referências reais do negócio</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {ownImages.length} foto(s) e {ownVideos.length} vídeo(s) disponíveis. A IA prioriza correspondência com produto, campanha e tema antes de criar material genérico.
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => navigate("/midias")}>
              Adicionar/organizar mídias <ExternalLink className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
            <span>{history?.monthlyUsed ?? 0}/{history?.monthlyLimit ?? 20} gerações usadas no período de consumo atual.</span>
            <span>Feed, Stories, Carrossel e LinkedIn são gerados aqui; vídeos, anúncios, LPs, blog e mensagens abrem seus executores reais já com briefing e referências preenchidos.</span>
          </div>
        </CardContent>
      </Card>

      {fromMediaCalendar && currentItem && (
        <Card className="border-primary/30">
          <CardContent className="py-3 space-y-3">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="secondary">Executando agora</Badge>
                  <Badge variant="outline">{currentItem.canal}</Badge>
                  <Badge variant="outline">{currentItem.tipo.replaceAll("_", " ")}</Badge>
                  <Badge variant="outline" className={statusClass(derivedStatus(currentItem).tone)}>{derivedStatus(currentItem).label}</Badge>
                </div>
                <p className="mt-2 text-sm font-medium">{currentItem.temaSugerido}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{currentCampaign?.nome} · previsto para {new Date(`${currentItem.dataAgendada}T12:00:00`).toLocaleDateString("pt-BR")}</p>
                {currentProject && (
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {Number(currentProject.context?.["versionCount"] ?? 0)} versão(ões) · {Number(currentProject.context?.["failureCount"] ?? 0)} falha(s) registrada(s)
                    {currentProject.context?.["lastReviewStatus"] === "warning" ? " · revisão automática com alerta" : currentProject.context?.["lastReviewStatus"] === "ok" ? " · revisão automática OK" : ""}
                  </p>
                )}
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => navigate("/content?tab=planejamento")}>
                Ver no planejamento <ExternalLink className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
            {currentCampaign && (() => {
              const refs = referenceMediaForItem(assets, currentCampaign, currentItem);
              const imageCount = refs.filter((asset) => asset.type === "image").length;
              const videoCount = refs.filter((asset) => asset.type === "video").length;
              return (
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap border-t pt-2">
                  {imageCount > 0 && <span className="inline-flex items-center gap-1"><ImageIcon className="h-3.5 w-3.5" />{imageCount} foto(s) relacionada(s)</span>}
                  {videoCount > 0 && <span className="inline-flex items-center gap-1"><Film className="h-3.5 w-3.5" />{videoCount} vídeo(s) relacionado(s)</span>}
                  {refs.length === 0 && <span>Nenhuma referência específica encontrada; a IA pode criar o visual e você pode complementar pela Central de Mídias.</span>}
                </div>
              );
            })()}
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-background p-2" data-vendorai-queue-toolbar>
        {[
          ["all", "Todos", visibleItems.length],
          ["overdue", "Atrasados", visibleItems.filter((item) => !FINAL_STATUSES.has(item.status) && new Date(item.dataAgendada).getTime() < Date.now()).length],
          ["ready", "A gerar", productionSummary.ready],
          ["review", "Em revisão", productionSummary.review],
          ["approved", "Aprovados", productionSummary.approved],
          ["published", "Publicados", productionSummary.published],
        ].map(([value, label, count]) => (
          <Button
            key={String(value)}
            type="button"
            size="sm"
            variant={contentFilter === value ? "default" : "ghost"}
            className="h-8"
            onClick={() => setContentFilter(value as typeof contentFilter)}
          >
            {label} ({count})
          </Button>
        ))}
        <div className="flex items-center gap-1 rounded-md border p-0.5">
          <Button
            type="button"
            size="sm"
            variant={visaoFila === "lista" ? "default" : "ghost"}
            className="h-7 px-2 text-xs"
            onClick={() => setVisaoFila("lista")}
          >
            <List className="mr-1 h-3 w-3" />Lista
          </Button>
          <Button
            type="button"
            size="sm"
            variant={visaoFila === "calendario" ? "default" : "ghost"}
            className="h-7 px-2 text-xs"
            onClick={() => setVisaoFila("calendario")}
          >
            <CalendarDays className="mr-1 h-3 w-3" />Calendário
          </Button>
        </div>
        <div className="flex-1" />
        {approvableSelectedItems.length > 0 && (
          <Button type="button" size="sm" onClick={() => void approveSelectedContent()} disabled={batchApproving}>
            {batchApproving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />}
            Aprovar selecionados ({approvableSelectedItems.length})
          </Button>
        )}
      </div>

      {visaoFila === "calendario" && (
        <CalendarioDoLote itens={filteredItems} onAbrir={abrirDoCalendario} onMover={moverDoCalendario} />
      )}

      <div className={visaoFila === "calendario" ? "hidden" : "space-y-2"}>
        {filteredItems.map((item) => {
          const status = derivedStatus(item);
          const project = projectByItem.get(item.id);
          const versionCount = Number(project?.context?.["versionCount"] ?? 0);
          const failureCount = Number(project?.context?.["failureCount"] ?? 0);
          const reviewWarning = project?.context?.["lastReviewStatus"] === "warning";
          const isDirect = DIRECT_GENERATOR_TYPES.has(item.tipo);
          const generation = item.contentGenerationId ? generationById.get(item.contentGenerationId) : undefined;
          const generationBrief = generation?.result?.contextAudit?.generationBrief ?? (project?.context?.["lastContentGenerationId"] === generation?.id
            ? project?.context?.["lastGenerationBrief"] as { model: string; direction: string; references: string[] } | undefined
            : undefined);
          const approveAction = pieceActionFor(item, generation);
          const approveBlocked = approveAction.code !== "approve" || !approveAction.enabled;
          const carouselIssue = item.tipo === "carrossel" ? guidedCarouselIssue(generation?.result, item.variationIdx ?? 0) : null;
          const preview = previewData(generation, item.variationIdx ?? 0);
          const expanded = expandedItemId === item.id;
          const itemCampaign = campaignForItem(plan, item);
          const refs = itemCampaign ? referenceMediaForItem(assets, itemCampaign, item) : [];
          return (
            <div
              key={item.id}
              className={`rounded-lg border bg-background px-3 py-2.5 ${item.id === requestedCalendarItemId ? "ring-1 ring-primary/40" : ""}`}
              data-vendorai-queue-item
              data-vendorai-item-id={item.id}
              data-vendorai-item-status={status.label}
              data-vendorai-item-failures={failureCount}
            >
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {item.status === "gerado" && item.contentGenerationId && (
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-primary"
                        aria-label="Selecionar conteúdo"
                        checked={selectedContentIds.includes(item.id)}
                        onChange={(event) => setSelectedContentIds((current) =>
                          event.target.checked ? Array.from(new Set([...current, item.id])) : current.filter((id) => id !== item.id)
                        )}
                      />
                    )}
                    <Badge variant="outline" className="text-[10px]">{item.canal}</Badge>
                    <Badge variant="outline" className="text-[10px]">{item.tipo.replaceAll("_", " ")}</Badge>
                    <Badge variant="outline" className={`text-[10px] ${statusClass(status.tone)}`}>{status.label}</Badge>
                    {refs.length > 0 && <span className="text-[10px] text-muted-foreground">{refs.length} ref.</span>}
                    {versionCount > 0 && <span className="text-[10px] text-muted-foreground">v{versionCount}</span>}
                    {failureCount > 0 && <span className="text-[10px] text-amber-700 dark:text-amber-300">{failureCount} falha(s)</span>}
                    {reviewWarning && <span className="inline-flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-300"><AlertTriangle className="h-3 w-3" />revisar alertas</span>}
                  </div>
                  <p className="mt-1.5 text-sm font-medium">{item.temaSugerido}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{campaignNameFromPilar(item.pilar)} · {new Date(`${item.dataAgendada}T12:00:00`).toLocaleDateString("pt-BR")}</p>
                  {metricasPorItem.get(item.id) && (
                    <p className="mt-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                      Desempenho: {metricasPorItem.get(item.id)!.likes ?? 0} curtida(s) · {metricasPorItem.get(item.id)!.comments ?? 0} comentário(s) · {metricasPorItem.get(item.id)!.linkClicks ?? 0} clique(s)
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {item.contentGenerationId && !["reels", "tiktok", "youtube_short", "youtube_video"].includes(item.tipo) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      disabled={actionBusy === item.id}
                      onClick={() => void refazerEmAlta(item)}
                      title="Refazer esta imagem no motor premium (FLUX Ultra)"
                    >
                      {actionBusy === item.id ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Sparkles className="h-3 w-3 mr-1" />}
                      Refazer em alta
                    </Button>
                  )}
                  {item.contentGenerationId && isDirect && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => {
                        setExpandedItemId(expanded ? null : item.id);
                        if (expanded) setEditingMaterialId((current) => (current === item.id ? null : current));
                      }}
                    >
                      <Eye className="h-3 w-3 mr-1" />{expanded ? "Fechar" : "Revisar"}
                    </Button>
                  )}
                  {item.contentGenerationId && isDirect && item.status !== "publicado" && (
                    <Button
                      type="button"
                      size="sm"
                      variant={editingMaterialId === item.id ? "default" : "outline"}
                      className="h-7 text-xs"
                      onClick={() => {
                        setExpandedItemId(item.id);
                        setEditingMaterialId(editingMaterialId === item.id ? null : item.id);
                      }}
                      title="Editar o texto e a imagem desta peça sem gerar outra"
                    >
                      <Pencil className="h-3 w-3 mr-1" />{editingMaterialId === item.id ? "Fechar edição" : "Editar material"}
                    </Button>
                  )}
                  {item.status === "gerado" && item.contentGenerationId && VIDEO_GENERATOR_TYPES.has(item.tipo) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => navigate(`/marketing/revisao/${item.id}`)}
                    >
                      <Eye className="h-3 w-3 mr-1" />Revisar material
                    </Button>
                  )}
                  {item.contentGenerationId && isDirect && ["feed", "stories", "carrossel", "linkedin_post"].includes(item.tipo) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      disabled={frameBusy === item.id}
                      onClick={() => void applyBrandToItem(item)}
                    >
                      {frameBusy === item.id ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Sparkles className="h-3 w-3 mr-1" />}
                      {frameBusy === item.id ? "Aplicando…" : "Aplicar marca"}
                    </Button>
                  )}
                  {item.status === "gerado" && item.contentGenerationId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      disabled={actionBusy === item.id || approveBlocked}
                      title={approveBlocked ? approveAction.reason ?? "Ação indisponível para o estado atual" : undefined}
                      onClick={() => void approveContent(item)}
                    >
                      {actionBusy === item.id ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <CheckCircle2 className="h-3 w-3 mr-1" />}Aprovar
                    </Button>
                  )}
                  {["aprovado", "gerado"].includes(item.status) && (
                    <Button type="button" size="sm" variant={item.contentGenerationId ? "ghost" : "outline"} className="h-7 text-xs" disabled={actionBusy === item.id} onClick={() => openExecutor(item)}>
                      {actionBusy === item.id ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Play className="h-3 w-3 mr-1" />}
                      {isDirect ? (item.contentGenerationId ? "Nova versão" : "Gerar automático") : (item.contentGenerationId ? "Ver / revisar" : "Abrir executor")}
                    </Button>
                  )}
                  {["planejado", "aprovado"].includes(item.status) && !item.contentGenerationId && (
                    <Button
                      type="button"
                      size="sm"
                      variant={item.status === "planejado" ? "default" : "outline"}
                      className="h-7 text-xs"
                      disabled={actionBusy === item.id}
                      onClick={() => openItemEditor(item)}
                    >
                      <Pencil className="h-3 w-3 mr-1" />
                      {item.status === "planejado" ? "Abrir / Editar" : "Editar planejamento"}
                    </Button>
                  )}
                </div>
              </div>

              {editingItemId === item.id && editorDraft && (
                <div className="mt-3 rounded-lg border bg-muted/20 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold flex items-center gap-2">
                        <Pencil className="h-4 w-4 text-primary" />Editar conteúdo planejado
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Altere este item antes da produção. Salvar atualiza o mesmo planejamento e não cria uma nova peça.
                      </p>
                    </div>
                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={closeItemEditor} aria-label="Fechar editor">
                      <X className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    <label className="md:col-span-2">
                      <span className="text-xs font-medium">Tema / título *</span>
                      <textarea
                        className="mt-1 min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                        value={editorDraft.temaSugerido}
                        onChange={(event) => setEditorDraft((current) => current ? { ...current, temaSugerido: event.target.value } : current)}
                      />
                    </label>

                    <label>
                      <span className="text-xs font-medium">Data planejada *</span>
                      <input
                        type="date"
                        className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                        value={editorDraft.dataAgendada}
                        onChange={(event) => setEditorDraft((current) => current ? { ...current, dataAgendada: event.target.value } : current)}
                      />
                    </label>

                    <label>
                      <span className="text-xs font-medium">Canal *</span>
                      <input
                        className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                        value={editorDraft.canal}
                        onChange={(event) => setEditorDraft((current) => current ? { ...current, canal: event.target.value } : current)}
                        placeholder="Ex.: Instagram, Google Search, Blog/SEO"
                      />
                    </label>

                    <label>
                      <span className="text-xs font-medium">Formato *</span>
                      <select
                        className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                        value={editorDraft.tipo}
                        onChange={(event) => setEditorDraft((current) => current ? { ...current, tipo: event.target.value } : current)}
                      >
                        {EDITABLE_CONTENT_TYPES.map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </label>

                    <label>
                      <span className="text-xs font-medium">Campanha</span>
                      <input
                        className="mt-1 h-9 w-full rounded-md border bg-muted px-3 text-sm text-muted-foreground"
                        value={campaignNameFromPilar(item.pilar)}
                        readOnly
                      />
                    </label>

                    <label className="md:col-span-2">
                      <span className="text-xs font-medium">Direcionamento / pilar *</span>
                      <textarea
                        className="mt-1 min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                        value={editorDraft.contentPillar}
                        onChange={(event) => setEditorDraft((current) => current ? { ...current, contentPillar: event.target.value } : current)}
                        placeholder="Ex.: Educação, prova social, conversão, demonstração do produto"
                      />
                    </label>
                  </div>

                  {itemCampaign && (
                    <div className="mt-4 grid gap-2 rounded-md border bg-background p-3 text-xs md:grid-cols-2 xl:grid-cols-4">
                      <div><span className="text-muted-foreground">Produto/serviço: </span><span className="font-medium">{itemCampaign.produtoServico}</span></div>
                      <div><span className="text-muted-foreground">Objetivo: </span><span className="font-medium">{itemCampaign.objetivo}</span></div>
                      <div><span className="text-muted-foreground">Público: </span><span className="font-medium">{itemCampaign.publico}</span></div>
                      <div><span className="text-muted-foreground">Oferta/CTA: </span><span className="font-medium">{itemCampaign.oferta}</span></div>
                      <div className="md:col-span-2 xl:col-span-4"><span className="text-muted-foreground">Mensagem central: </span><span className="font-medium">{itemCampaign.mensagemCentral}</span></div>
                    </div>
                  )}

                  <div className="mt-4 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <CircleDashed className="h-3.5 w-3.5" />
                      {item.status === "planejado" ? "Gere o material para ver a peça — a aprovação é feita depois, olhando o resultado." : "Material gerado ou briefing aprovado; ajuste antes de publicar."}
                    </div>
                    {!planApproved && (
                      <p className="w-full text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        O Plano de Mídia ainda está em revisão — esta peça pode ser gerada agora com o briefing atual.
                        <strong> Aprovar planejamento</strong> (no aviso do topo) libera o lote e a publicação.
                      </p>
                    )}
                    <div className="flex items-center gap-2 flex-wrap">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={actionBusy === item.id}
                        onClick={() => void removePlannedItem(item)}
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" />Remover
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={actionBusy === item.id}
                        onClick={() => void persistItemEditor(item, false)}
                      >
                        {actionBusy === item.id ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
                        Salvar
                      </Button>
                      {item.status === "planejado" && DIRECT_GENERATOR_TYPES.has(item.tipo) && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={actionBusy === item.id}
                          onClick={async () => {
                            // Captura o rascunho antes de salvar: persistItemEditor fecha o editor.
                            const draft = editorDraft;
                            if (!await persistItemEditor(item, false)) return;
                            await generateDirectItem(draft
                              ? { ...item, temaSugerido: draft.temaSugerido.trim(), canal: draft.canal.trim(), tipo: draft.tipo }
                              : item);
                          }}
                          title="Gera o material desta peça agora; a aprovação é feita depois, olhando a peça"
                        >
                          {actionBusy === item.id ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 mr-1" />}
                          Gerar material
                        </Button>
                      )}
                      {item.status === "planejado" && !DIRECT_GENERATOR_TYPES.has(item.tipo) && (() => {
                        const producer = producerLabelFor(item.tipo, capabilities);
                        return (
                          <Button
                            type="button"
                            size="sm"
                            disabled={!producer.available}
                            title={producer.available
                              ? `Abre o produtor deste tipo de peça (${producer.label.replace("Produzir ", "")})`
                              : producer.reason ?? "Este tipo ainda não tem produtor nativo; o briefing fica preservado no plano"}
                            onClick={() => openExecutor(item)}
                          >
                            <ExternalLink className="h-3.5 w-3.5 mr-1" />
                            {producer.label}
                          </Button>
                        );
                      })()}
                      {item.status === "planejado" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={actionBusy === item.id}
                          onClick={() => void persistItemEditor(item, true)}
                          title="Só marca o briefing como aprovado, sem gerar o material"
                        >
                          {actionBusy === item.id ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1" />}
                          Aprovar briefing
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {editingMaterialId === item.id && generation && (
                <ContentMaterialEditor
                  key={`${generation.id}:${item.variationIdx ?? 0}`}
                  tenantId={tenantId}
                  contentGenerationId={generation.id}
                  calendarItemId={item.id}
                  variationIndex={item.variationIdx ?? 0}
                  contentType={item.tipo}
                  variation={materialVariationOf(generation, item.variationIdx ?? 0)}
                  assets={assets}
                  onClose={() => setEditingMaterialId(null)}
                  onTextSaved={async () => {
                    setEditingMaterialId(null);
                    await handleMaterialSaved(item, "texto");
                  }}
                  onImageChanged={() => handleMaterialSaved(item, "imagem")}
                />
              )}

              {carouselIssue && item.status === "gerado" && (
                <p className="mt-2 text-xs text-muted-foreground">{carouselIssue} Abra Editar material para ajustar as imagens.</p>
              )}

              {(expanded || editingMaterialId === item.id) && generationBrief && (
                <details className="mt-3 rounded-lg border bg-background p-3 text-sm">
                  <summary className="cursor-pointer font-medium">Como foi gerado</summary>
                  <p className="mt-2 font-medium">{generationBrief.model}</p>
                  <p className="mt-1 text-muted-foreground">{generationBrief.direction}</p>
                  <p className="mt-2 text-muted-foreground">
                    {generationBrief.references.length
                      ? `Referências enviadas: ${generationBrief.references.map((reference) => reference.split("/").pop() || reference).join(", ")}.`
                      : "A geração foi solicitada sem imagens de referência."}
                  </p>
                </details>
              )}

              {expanded && item.contentGenerationId && editingMaterialId !== item.id && (
                <div className="mt-3 border-t pt-3">
                  {preview ? (
                    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_220px]">
                      <div className="space-y-2">
                        <p className="text-xs font-semibold">Prévia da versão atual</p>
                        {preview.text && <p className="whitespace-pre-wrap text-sm leading-relaxed">{preview.text}</p>}
                        {preview.hashtags && <p className="text-xs text-muted-foreground">{preview.hashtags}</p>}
                        {!preview.text && !preview.hashtags && <p className="text-xs text-muted-foreground">A geração foi concluída, mas esta versão não possui texto estruturado para prévia rápida.</p>}
                        {generation?.result?.manualEdit?.at && (
                          <p className="text-[10px] text-muted-foreground">
                            Editado manualmente em {new Date(generation.result.manualEdit.at).toLocaleString("pt-BR")}
                            {generation.result.manualEdit.by ? ` por ${generation.result.manualEdit.by}` : ""}.
                          </p>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2 md:grid-cols-1">
                        {preview.imageUrls.slice(0, 2).map((url) => (
                          <img key={url} src={url} alt="Prévia do conteúdo" className="w-full max-h-48 rounded-md border object-cover" />
                        ))}
                        {preview.imageUrls.length === 0 && (
                          <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">Sem imagem na prévia</div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">O conteúdo foi gerado, mas a prévia não está mais no histórico carregado. O vínculo e a versão continuam preservados na Central de Mídias.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {filteredItems.length === 0 && (
          <div className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">Nenhum conteúdo neste status.</div>
        )}
      </div>

      <div className="flex items-center gap-2 text-[11px] text-muted-foreground px-1 pb-2">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" />
        Conteúdos do plano usam o briefing aprovado automaticamente. O formulário de Estratégia da divulgação fica reservado à Criação avulsa.
      </div>
    </div>
  );
}
