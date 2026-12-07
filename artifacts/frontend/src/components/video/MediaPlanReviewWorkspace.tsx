import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Film,
  Image as ImageIcon,
  Library,
  Loader2,
  Mic2,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Scissors,
  Trash2,
  ShieldCheck,
  Sparkles,
  Subtitles,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import MarketingMaterialGenerator from "@/components/marketing/MarketingMaterialGenerator";
import { avaliarMaterial, inferirContexto } from "@/lib/material-review";

const MEDIA_PLAN_EXECUTION_KEY = "vendorai_media_plan_execution_v1";
const DESIGN_PLAN_KEY = "vendorai_graphic_design_plan_v1";

type ReferenceMedia = {
  assetId: string;
  type: string;
  storageUrl: string;
  originalFilename?: string | null;
};

type ExecutionContext = {
  tenantId: string;
  mediaPlanId?: string;
  campaign?: {
    id?: string;
    nome?: string;
    objetivo?: string;
    produtoServico?: string;
    mensagemCentral?: string;
    oferta?: string;
    provas?: string[] | null;
    objecoes?: string[] | null;
    diferencial?: string | null;
  };
  calendarItem?: {
    id: string;
    temaSugerido?: string;
    canal?: string;
    tipo?: string;
    dataAgendada?: string;
  };
  referenceMedia?: ReferenceMedia[];
};

type StoredDesign = {
  brief?: {
    headline?: string;
    supportingText?: string;
    cta?: string;
    brandColor?: string;
  };
  plan?: {
    overallScore?: number;
    scenes?: Array<{ headline?: string; supportingText?: string; cta?: string; score?: number }>;
  };
};

type ContentGeneration = {
  id: string;
  result?: {
    variations?: Array<Record<string, unknown>>;
    design?: {
      headline?: string;
      supportingText?: string;
      cta?: string;
      brandColor?: string;
    };
  };
};

type MediaProject = {
  id: string;
  context?: Record<string, unknown> | null;
};

type MediaJob = {
  id: string;
  status?: string;
  error?: string | null;
  output?: { videoUrl?: string; videoAssetId?: string } | null;
};

type CalendarItem = {
  id: string;
  mediaPlanId?: string | null;
  status: string;
  contentGenerationId?: string | null;
  dataAgendada?: string;
  temaSugerido?: string;
  canal?: string;
  tipo?: string;
};

function authHeaders(json = false): Record<string, string> {
  const token = localStorage.getItem("vendorai_token") ?? "";
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

function mediaUrl(value?: string) {
  if (!value) return "";
  if (value.startsWith("/objects/")) return `/api/storage${value}`;
  return value;
}

function cleanHeadline(value: string) {
  return value
    .replace(/^reels?\s*\d*\s*[:·-]\s*/i, "")
    .replace(/^educa(?:ç|c)[aã]o\s*[:·-]\s*/i, "")
    .replace(/\s*[—–-]\s*foco.*$/i, "")
    .trim();
}

function defaultHeadline(execution: ExecutionContext | null) {
  const product = execution?.campaign?.produtoServico?.trim();
  if (product) return product.charAt(0).toUpperCase() + product.slice(1);
  const theme = cleanHeadline(execution?.calendarItem?.temaSugerido || "Material do Plano de Mídia");
  return firstSentence(theme, 60);
}

function cleanSupportingText(value: string, max = 140) {
  const text = value.trim();
  if (!text) return "";
  // O planejamento às vezes traz uma INSTRUÇÃO ("Educação: explicar...",
  // "foco em...") no campo de mensagem. Isso não é copy de anúncio.
  const normalized = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/^(educacao|explicar|foco em|criterios de compra|aquisicao|consideracao)/.test(normalized)) return "";
  return firstSentence(text, max);
}

function firstSentence(value: string, max = 110) {
  const text = value.trim();
  if (text.length <= max) return text;
  const sentence = text.split(/[.!?]/)[0]?.trim() ?? text;
  return `${sentence.slice(0, max).trim()}…`;
}

/**
 * Avalia o material por conteúdo, não por tamanho.
 *
 * Antes o score só olhava comprimento de headline/CTA e existência de mídia:
 * qualquer peça com texto e foto chegava a 96 e o painel dizia "nenhum ajuste
 * crítico" — inclusive com CTA quebrado ("Reserve agorai") e headline genérica.
 * Agora o score nasce das verificações abaixo e cada ponto forte citado é um
 * teste que realmente passou.
 */

export default function MediaPlanReviewWorkspace() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const quickEditRef = useRef<HTMLDivElement | null>(null);
  const [execution, setExecution] = useState<ExecutionContext | null>(null);
  const [storedDesign, setStoredDesign] = useState<StoredDesign | null>(null);
  const [calendar, setCalendar] = useState<CalendarItem[]>([]);
  const [headline, setHeadline] = useState("");
  const [supportingText, setSupportingText] = useState("");
  const [cta, setCta] = useState("");
  const [aiCopy, setAiCopy] = useState<{ headline: string; supporting: string; cta: string } | null>(null);
  const [iaReview, setIaReview] = useState<{
    problemas: Array<{ campo: string; severidade: string; mensagem: string }>;
    estrategia?: string;
    reescrita: { headline: string; supportingText: string; cta: string } | null;
  } | null>(null);
  const [revisandoIa, setRevisandoIa] = useState(false);
  const [ctaDestination, setCtaDestination] = useState<{ label: string; destination: string; url: string | null } | null>(null);
  const [channelIssues, setChannelIssues] = useState<Array<{ code: string; message: string }>>([]);
  const [brandColor, setBrandColor] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // Visual gerado por IA sob demanda (imagem/capa) e gatilho de recarga da mídia.
  const [generatingVisual, setGeneratingVisual] = useState(false);
  const [mediaNonce, setMediaNonce] = useState(0);
  const [excluindoMaterial, setExcluindoMaterial] = useState(false);
  const [approving, setApproving] = useState(false);
  const [buildingVideo, setBuildingVideo] = useState(false);
  const [applyingVideoText, setApplyingVideoText] = useState(false);
  const [generatingCopy, setGeneratingCopy] = useState(false);
  const [generatedMedia, setGeneratedMedia] = useState<ReferenceMedia | null>(null);
  const [productionState, setProductionState] = useState<"idle" | "processing" | "ready" | "failed">("idle");
  const [productionDetail, setProductionDetail] = useState("");

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(MEDIA_PLAN_EXECUTION_KEY);
      const designRaw = sessionStorage.getItem(DESIGN_PLAN_KEY);
      const nextExecution = raw ? JSON.parse(raw) as ExecutionContext : null;
      const nextDesign = designRaw ? JSON.parse(designRaw) as StoredDesign : null;
      setExecution(nextExecution);
      setStoredDesign(nextDesign);
      const initialHeadline = nextDesign?.brief?.headline || defaultHeadline(nextExecution);
      setHeadline(cleanHeadline(initialHeadline));
      setSupportingText(
        nextDesign?.brief?.supportingText
        || cleanSupportingText(nextExecution?.campaign?.mensagemCentral || ""),
      );
      setCta(nextDesign?.brief?.cta || nextExecution?.campaign?.oferta || "Reserve agora");
      setBrandColor(nextDesign?.brief?.brandColor || "");
    } catch {
      setExecution(null);
    }
  }, []);

  // Destino real do CTA (WhatsApp/LP/site) resolvido pelo servidor.
  useEffect(() => {
    const tenantId = execution?.tenantId;
    const itemId = execution?.calendarItem?.id;
    if (!tenantId || !itemId) return;
    let active = true;
    fetch(`/api/tenants/${tenantId}/marketing/pieces/${itemId}`, { headers: authHeaders(), cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((body: { piece?: { cta?: { label: string; destination: string; url: string | null } | null; channelIssues?: Array<{ code: string; message: string }> } } | null) => {
        if (!active) return;
        setCtaDestination(body?.piece?.cta ?? null);
        const destinationLabel = body?.piece?.cta?.label;
        if (destinationLabel) {
          setCta((previous) => (!previous.trim() || previous === "Fale com nossa equipe" ? destinationLabel : previous));
        }
        setChannelIssues(Array.isArray(body?.piece?.channelIssues) ? body!.piece!.channelIssues! : []);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [execution?.tenantId, execution?.calendarItem?.id]);

  // A IA já escreveu headline/legenda/CTA na geração. A revisão deve mostrar
  // ESSE texto (não repetir o tema do planejamento), com o design plan tendo
  // prioridade quando existir.
  useEffect(() => {
    const tenantId = execution?.tenantId;
    const generationId = execution?.calendarItem?.contentGenerationId;
    if (!tenantId || !generationId) return;
    let active = true;
    fetch(`/api/tenants/${tenantId}/content`, { headers: authHeaders(), cache: "no-store" })
      .then((response) => response.ok ? response.json() : { items: [] })
      .then((body: { items?: ContentGeneration[] }) => {
        if (!active) return;
        const generation = (body.items ?? []).find((item) => item.id === generationId);
        const savedDesign = generation?.result?.design;
        if (savedDesign) {
          // Design salvo na peça é a fonte de verdade (sobrevive a reload/troca de aba).
          if (savedDesign.headline) setHeadline(savedDesign.headline);
          if (savedDesign.supportingText !== undefined) setSupportingText(savedDesign.supportingText);
          if (savedDesign.cta) setCta(savedDesign.cta);
          if (savedDesign.brandColor) setBrandColor(savedDesign.brandColor);
          return;
        }
        const variation = generation?.result?.variations?.[0] ?? {};
        const caption = String(variation.caption ?? variation.text ?? "").trim();
        const hook = String(variation.hook ?? "").trim();
        if (!caption && !hook) return;
        const next = {
          headline: cleanHeadline(hook || caption.split(/[.!?\n]/)[0] || ""),
          supporting: caption || execution?.campaign?.mensagemCentral || "",
          cta: String(variation.cta ?? "").trim() || execution?.campaign?.oferta || "Fale com nossa equipe",
        };
        setAiCopy(next);
        if (!storedDesign?.brief?.headline) {
          setHeadline(next.headline);
          setSupportingText(next.supporting);
          setCta(next.cta);
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [execution?.tenantId, execution?.calendarItem?.contentGenerationId, storedDesign?.brief?.headline, execution?.campaign?.mensagemCentral, execution?.campaign?.oferta]);

  useEffect(() => {
    if (!execution?.tenantId) return;
    let cancelled = false;
    fetch(`/api/tenants/${execution.tenantId}`, { headers: authHeaders(), cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((tenant: { corPrimaria?: string | null } | null) => {
        if (cancelled) return;
        // Cor oficial do tenant; só preenche se a revisão não trouxe uma cor salva.
        setBrandColor((current) => current || tenant?.corPrimaria?.trim() || "#A78BFA");
      })
      .catch(() => { if (!cancelled) setBrandColor((current) => current || "#A78BFA"); });
    return () => { cancelled = true; };
  }, [execution?.tenantId]);

  // Revisão de texto por IA: pega o que a rubrica não vê (ortografia, promessa vaga).
  async function revisarComIa() {
    const tenantId = execution?.tenantId;
    const itemId = execution?.calendarItem?.id;
    if (!tenantId || !itemId || revisandoIa) return;
    setRevisandoIa(true);
    try {
      const resposta = await fetch(`/api/tenants/${tenantId}/content-calendar/${itemId}/ai-review`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ headline, supportingText, cta }),
      });
      const corpo = await resposta.json().catch(() => ({})) as {
        problemas?: Array<{ campo: string; severidade: string; mensagem: string }>;
        estrategia?: string;
        reescrita?: { headline: string; supportingText: string; cta: string } | null;
        error?: string;
      };
      if (!resposta.ok) throw new Error(corpo.error ?? "Não foi possível revisar o texto agora.");
      setIaReview({ problemas: corpo.problemas ?? [], estrategia: corpo.estrategia, reescrita: corpo.reescrita ?? null });
      if ((corpo.problemas ?? []).length === 0) {
        toast({ title: "Texto aprovado pela revisão", description: "Nenhum problema de escrita ou clareza encontrado." });
      }
    } catch (erro) {
      toast({ title: "Revisão indisponível", description: erro instanceof Error ? erro.message : String(erro), variant: "destructive" });
    } finally {
      setRevisandoIa(false);
    }
  }

  async function generateCopyWithAi() {
    const tenantId = execution?.tenantId;
    const itemId = execution?.calendarItem?.id;
    if (!tenantId || !itemId || generatingCopy) return;
    setGeneratingCopy(true);
    try {
      const response = await fetch(`/api/tenants/${tenantId}/content-calendar/${itemId}/ai-copy`, {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = await response.json().catch(() => ({})) as { headline?: string; supportingText?: string; cta?: string; error?: string };
      if (!response.ok || !payload.headline) {
        throw new Error(payload.error ?? "Não foi possível gerar o texto com IA.");
      }
      const nextHeadline = payload.headline;
      const nextSupporting = payload.supportingText ?? "";
      const nextCta = payload.cta ?? "Fale com nossa equipe";
      setHeadline(nextHeadline);
      setSupportingText(nextSupporting);
      setCta(nextCta);

      // Já aplica na peça: o vídeo/texto consolidado usa exatamente esta copy.
      const generationId = calendar.find((item) => item.id === itemId)?.contentGenerationId;
      const design = { headline: nextHeadline, supportingText: nextSupporting, cta: nextCta, brandColor };
      sessionStorage.setItem(DESIGN_PLAN_KEY, JSON.stringify({ brief: design }));
      if (generationId) {
        const patch = await fetch(`/api/tenants/${tenantId}/content/${generationId}/design`, {
          method: "PATCH",
          headers: authHeaders(true),
          body: JSON.stringify(design),
        }).catch(() => null);
        if (patch && !patch.ok) {
          toast({ title: "Texto gerado, mas não foi aplicado", description: "Use Salvar ajustes para persistir.", variant: "destructive" });
          return;
        }
      }
      toast({ title: "Texto gerado e aplicado", description: "Headline, apoio e CTA atualizados na peça." });
    } catch (error) {
      toast({
        title: "Falha ao gerar texto",
        description: error instanceof Error ? error.message : "Tente novamente em instantes.",
        variant: "destructive",
      });
    } finally {
      setGeneratingCopy(false);
    }
  }

  useEffect(() => {
    if (!execution?.tenantId) return;
    fetch(`/api/tenants/${execution.tenantId}/content-calendar`, { headers: authHeaders(), cache: "no-store" })
      .then((response) => response.ok ? response.json() : [])
      .then((items: CalendarItem[]) => setCalendar(items.filter((item) => !execution.mediaPlanId || item.mediaPlanId === execution.mediaPlanId)))
      .catch(() => setCalendar([]));
  }, [execution?.tenantId, execution?.mediaPlanId]);

  useEffect(() => {
    if (!execution?.tenantId || !execution.calendarItem?.id) return;
    let active = true;
    const loadGeneratedMedia = async () => {
      try {
        const projectsResponse = await fetch(`/api/tenants/${execution.tenantId}/media/projects?limit=200`, { headers: authHeaders(), cache: "no-store" });
        const projectsBody = await projectsResponse.json().catch(() => ({})) as { projects?: MediaProject[] };
        const project = (projectsBody.projects ?? []).find((entry) => String(entry.context?.calendarItemId ?? "") === execution.calendarItem?.id);
        if (!active || !project) {
          if (active) setProductionState("idle");
          return;
        }
        const context = project.context ?? {};
        const outputUrl = typeof context.executorOutputUrl === "string" ? context.executorOutputUrl : "";
        const projectId = typeof context.executorProjectId === "string" ? context.executorProjectId : "";
        const jobId = typeof context.executorJobId === "string" ? context.executorJobId : "";
        const materialStatus = String(context.materializationStatus ?? "");
        if (outputUrl) {
          setGeneratedMedia({ assetId: String(context.executorOutputAssetId ?? jobId ?? project.id), type: "video", storageUrl: outputUrl, originalFilename: "Vídeo gerado pela IA" });
          setProductionState("ready");
          setProductionDetail("Vídeo gerado e pronto para revisão");
          return;
        }
        if (projectId && jobId) {
          const detailResponse = await fetch(`/api/tenants/${execution.tenantId}/media/projects/${projectId}`, { headers: authHeaders(), cache: "no-store" });
          const detail = await detailResponse.json().catch(() => ({})) as { jobs?: MediaJob[] };
          const job = (detail.jobs ?? []).find((entry) => entry.id === jobId);
          const jobUrl = job?.output?.videoUrl ?? "";
          if (job?.status === "done" && jobUrl) {
            setGeneratedMedia({ assetId: job.output?.videoAssetId ?? job.id, type: "video", storageUrl: jobUrl, originalFilename: "Vídeo gerado pela IA" });
            setProductionState("ready");
            setProductionDetail("Vídeo gerado e pronto para revisão");
          } else if (job?.status === "error" || materialStatus === "failed") {
            setProductionState("failed");
            setProductionDetail(job?.error ?? String(context.executorDetail ?? "A geração da mídia falhou."));
          } else {
            setProductionState("processing");
            setProductionDetail("A IA está criando as cenas e montando o vídeo.");
          }
          return;
        }
        setProductionState(materialStatus === "failed" ? "failed" : materialStatus === "processing" ? "processing" : "idle");
        setProductionDetail(String(context.executorDetail ?? ""));
      } catch {
        if (active) setProductionDetail("Não foi possível consultar a produção agora.");
      }
    };
    void loadGeneratedMedia();
    const timer = window.setInterval(() => void loadGeneratedMedia(), 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [execution?.tenantId, execution?.calendarItem?.id, mediaNonce]);

  const currentItem = useMemo(() => calendar.find((item) => item.id === execution?.calendarItem?.id), [calendar, execution?.calendarItem?.id]);
  const media = generatedMedia ? [generatedMedia, ...(execution?.referenceMedia ?? [])] : (execution?.referenceMedia ?? []);
  const mainMedia = media[0];
  const contentId = String(execution?.calendarItem?.contentGenerationId ?? "");
  const previewUrl = mediaUrl(mainMedia?.storageUrl);
  const itemTipo = String(currentItem?.tipo ?? execution?.calendarItem?.tipo ?? "").toLowerCase();
  const isVideoItem = ["reels", "tiktok", "youtube_short", "youtube_video"].includes(itemTipo);
  const hasFinalVideo = generatedMedia?.type === "video";
  // Vocabulário da avaliação vem do segmento real do negócio — uma peça de
  // hotelaria não pode ser cobrada por "obra entregue" (03/12/2026).
  const contextoNegocio = inferirContexto(
    execution?.campaign?.nome,
    execution?.campaign?.produtoServico,
    execution?.calendarItem?.temaSugerido,
    execution?.calendarItem?.tipo,
    headline,
  );
  const score = avaliarMaterial({ headline, support: supportingText, cta, hasMedia: Boolean(previewUrl) }, contextoNegocio).score;
  const sortedItems = useMemo(() => [...calendar].sort((a, b) => String(a.dataAgendada ?? "").localeCompare(String(b.dataAgendada ?? ""))), [calendar]);
  const currentIndex = Math.max(0, sortedItems.findIndex((item) => item.id === execution?.calendarItem?.id));
  const batchPosition = sortedItems.length > 0 ? currentIndex + 1 : 1;
  const batchTotal = Math.min(10, sortedItems.length || 10);

  const scenes = useMemo(() => {
    const stored = storedDesign?.plan?.scenes ?? [];
    if (stored.length > 0) return stored.slice(0, 4).map((scene, index) => ({
      title: scene.headline || `Cena ${index + 1}`,
      score: scene.score ?? Math.max(60, score - index * 3),
      start: index === 0 ? "0:00" : `0:${String(index * 5).padStart(2, "0")}`,
      end: `0:${String(index === 0 ? 4 : index * 5 + 5).padStart(2, "0")}`,
    }));
    return [0, 1, 2, 3].map((index) => ({
      title: index === 0 ? headline : index === 1 ? execution?.campaign?.produtoServico || "Benefício principal" : index === 2 ? "Prova e resultado" : cta,
      score: Math.max(55, score - index * 3),
      start: index === 0 ? "0:00" : `0:${String(index * 5).padStart(2, "0")}`,
      end: `0:${String(index === 0 ? 4 : index * 5 + 5).padStart(2, "0")}`,
    }));
  }, [storedDesign, score, headline, cta, execution?.campaign?.produtoServico]);

  const generateAiVisual = async () => {
    if (!execution || !contentId || generatingVisual) return;
    setGeneratingVisual(true);
    try {
      const base = `/api/tenants/${execution.tenantId}/content/${contentId}/variations/0`;
      const response = await fetch(isVideoItem ? `${base}/reel-cover/generate` : `${base}/regenerate-image`, {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify(isVideoItem ? {} : { imageCount: 1 }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Não foi possível gerar o visual com IA.");
      toast({
        title: isVideoItem ? "Capa gerada com IA" : "Imagem gerada com IA",
        description: "A peça foi atualizada com o novo visual.",
      });
      setMediaNonce((value) => value + 1);
    } catch (error) {
      toast({
        title: "Falha ao gerar visual com IA",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setGeneratingVisual(false);
    }
  };

  const saveQuickEdits = async () => {
    if (!execution) return;
    const updated: ExecutionContext = {
      ...execution,
      campaign: {
        ...execution.campaign,
        mensagemCentral: supportingText,
        oferta: cta,
      },
      calendarItem: execution.calendarItem ? { ...execution.calendarItem, temaSugerido: headline } : execution.calendarItem,
    };
    const design = { headline, supportingText, cta, brandColor };
    sessionStorage.setItem(MEDIA_PLAN_EXECUTION_KEY, JSON.stringify(updated));
    sessionStorage.setItem(DESIGN_PLAN_KEY, JSON.stringify({ brief: design }));
    setExecution(updated);

    // Persiste na geração para a camada de marca usar exatamente estes textos.
    const generationId = calendar.find((item) => item.id === execution.calendarItem?.id)?.contentGenerationId;
    if (generationId) {
      try {
        const response = await fetch(`/api/tenants/${execution.tenantId}/content/${generationId}/design`, {
          method: "PATCH",
          headers: authHeaders(true),
          body: JSON.stringify(design),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(body.error ?? "Falha ao salvar o design na peça.");
        }
      } catch (error) {
        toast({
          title: "Ajustes salvos só na prévia",
          description: error instanceof Error ? error.message : "Não foi possível persistir na peça.",
          variant: "destructive",
        });
        return;
      }
    }
    // Re-render automático, sem custo de IA: vídeo regrava a camada, imagem
    // recompõe a partir do original. O usuário continua livre para editar e,
    // se quiser, usar "Aplicar texto no vídeo"/"Gerar capa com IA" manualmente.
    try {
      if (isVideoItem) {
        await applyVideoBrand();
      } else if (generationId) {
        const indice = execution.calendarItem?.variationIdx ?? 0;
        const resposta = await fetch(`/api/tenants/${execution.tenantId}/content/${generationId}/variations/${indice}/apply-brand-frame`, {
          method: "POST",
          headers: { ...authHeaders(true), "Content-Type": "application/json" },
          body: JSON.stringify({ headline, cta }),
        });
        const corpo = await resposta.json().catch(() => ({})) as { imageUrl?: string };
        if (resposta.ok && corpo.imageUrl) {
          setGeneratedMedia({ assetId: "brand-frame", type: "image", storageUrl: corpo.imageUrl, originalFilename: "Peça com marca" });
        }
      }
    } catch {
      // Falha no re-render não invalida o texto já salvo.
    }
    toast({ title: "Ajustes salvos e aplicados", description: "O texto foi gravado e a peça re-renderizada sem consumir créditos de IA." });
  };

  // Volta para a versão anterior do vídeo (histórico guardado no servidor).
  const [restaurandoVersao, setRestaurandoVersao] = useState(false);
  // Destino do CTA resolvido direto na revisão: sem isso a peça não tem para
  // onde levar o clique e o operador precisa sair para o plano.
  const [destinoAberto, setDestinoAberto] = useState(false);
  const [destinoTipo, setDestinoTipo] = useState<"formulario" | "landing" | "whatsapp">("formulario");
  const [destinoUrl, setDestinoUrl] = useState("");
  const [salvandoDestino, setSalvandoDestino] = useState(false);
  const desfazerUltimaAplicacao = async () => {
    if (!execution?.calendarItem?.id || restaurandoVersao) return;
    setRestaurandoVersao(true);
    try {
      const resposta = await fetch(
        `/api/tenants/${execution.tenantId}/content-calendar/${execution.calendarItem.id}/versions/0/restore`,
        { method: "POST", headers: authHeaders(true) },
      );
      const corpo = await resposta.json().catch(() => ({})) as { videoUrl?: string; error?: string };
      if (!resposta.ok || !corpo.videoUrl) throw new Error(corpo.error || "Não foi possível voltar a versão.");
      setGeneratedMedia({ assetId: "video-restored", type: "video", storageUrl: mediaUrl(corpo.videoUrl), originalFilename: "Vídeo restaurado" });
      setProductionState("ready");
      setProductionDetail("Versão anterior restaurada");
      toast({ title: "Versão anterior restaurada", description: "O vídeo voltou para a aplicação de texto anterior." });
    } catch (erro) {
      toast({ title: "Não foi possível voltar", description: erro instanceof Error ? erro.message : String(erro), variant: "destructive" });
    } finally {
      setRestaurandoVersao(false);
    }
  };

  async function salvarDestino() {
    const tenantId = execution?.tenantId;
    const planId = execution?.mediaPlanId;
    const campanhaId = execution?.campaign?.id;
    const valor = destinoUrl.trim();
    if (!tenantId || !planId || !campanhaId || !valor || salvandoDestino) return;
    setSalvandoDestino(true);
    try {
      const atual = await fetch(`/api/tenants/${tenantId}/media-plan`, { headers: authHeaders(), cache: "no-store" });
      const plano = await atual.json().catch(() => ({})) as { conteudo?: { campanhas?: Array<Record<string, unknown>> } };
      const campanhas = plano.conteudo?.campanhas ?? [];
      if (!campanhas.length) throw new Error("Plano de mídia não encontrado.");
      const patch = campanhas.map((campanha) =>
        String(campanha["id"] ?? "") === String(campanhaId)
          ? { ...campanha, formularioUrl: destinoTipo === "formulario" ? valor : null }
          : campanha,
      );
      const resposta = await fetch(`/api/tenants/${tenantId}/media-plan/${planId}`, {
        method: "PATCH",
        headers: { ...authHeaders(true), "Content-Type": "application/json" },
        body: JSON.stringify({ patch: { campanhas: patch } }),
      });
      if (!resposta.ok) {
        const corpo = await resposta.json().catch(() => ({})) as { error?: string };
        throw new Error(corpo.error ?? "Não foi possível salvar o destino.");
      }
      toast({ title: "Destino salvo", description: "O CTA da peça passa a apontar para este link." });
      setDestinoAberto(false);
      window.location.reload();
    } catch (erro) {
      toast({ title: "Destino não salvo", description: erro instanceof Error ? erro.message : String(erro), variant: "destructive" });
    } finally {
      setSalvandoDestino(false);
    }
  }

  const applyVideoBrand = async (): Promise<boolean> => {
    if (!execution?.calendarItem?.id || applyingVideoText) return false;
    setApplyingVideoText(true);
    try {
      const response = await fetch(`/api/tenants/${execution.tenantId}/content-calendar/${execution.calendarItem.id}/apply-video-brand`, {
        method: "POST",
        headers: { ...authHeaders(true), "Content-Type": "application/json" },
        body: JSON.stringify({ headline, supportingText, cta, brandColor }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string; videoUrl?: string; previewUrl?: string };
      if (!response.ok || !body.videoUrl) throw new Error(body.error || "Não foi possível gravar o texto no vídeo.");
      const url = body.previewUrl || mediaUrl(body.videoUrl);
      setGeneratedMedia({ assetId: "video-brand", type: "video", storageUrl: url, originalFilename: "Vídeo com marca" });
      setProductionState("ready");
      setProductionDetail("Headline, CTA e marca gravados no vídeo");
      toast({ title: "Texto aplicado no vídeo", description: "A headline, o CTA e a marca agora fazem parte do MP4." });
      return true;
    } catch (error) {
      toast({
        title: "Não foi possível aplicar o texto no vídeo",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
      return false;
    } finally {
      setApplyingVideoText(false);
    }
  };

  const applyTextAndFinalize = async () => {
    const applied = await applyVideoBrand();
    if (!applied) return;
    const itemId = execution?.calendarItem?.id ?? "";
    navigate(`/content-studio/video/edicao?from=review&calendarItemId=${encodeURIComponent(itemId)}`);
  };

  /**
   * Exclui o material da peça (geração) e devolve a ação para "planejado".
   * Saída limpa quando o material ficou ruim/duplicado e não vale recuperar.
   */
  async function excluirMaterial() {
    const tenantId = execution?.tenantId;
    const itemId = execution?.calendarItem?.id;
    if (!tenantId || !itemId) return;
    setExcluindoMaterial(true);
    try {
      const generationId = String(currentItem?.contentGenerationId ?? execution?.calendarItem?.contentGenerationId ?? "");
      if (generationId) {
        const del = await fetch(`/api/tenants/${tenantId}/content/${generationId}`, { method: "DELETE", headers: authHeaders() });
        if (!del.ok && del.status !== 404) {
          const corpo = await del.json().catch(() => ({})) as { error?: string };
          throw new Error(corpo.error ?? "Não foi possível excluir o material.");
        }
      }
      const reset = await fetch(`/api/content-calendar/${itemId}`, {
        method: "PATCH",
        headers: authHeaders(true),
        body: JSON.stringify({ status: "planejado", contentGenerationId: null, variationIdx: null }),
      });
      if (!reset.ok) {
        const corpo = await reset.json().catch(() => ({})) as { error?: string };
        throw new Error(corpo.error ?? "Material excluído, mas a peça não voltou para planejado.");
      }
      toast({ title: "Material excluído", description: "A ação voltou para planejado e pode ser produzida de novo." });
      window.setTimeout(() => window.location.reload(), 700);
    } catch (erro) {
      toast({ title: "Não foi possível excluir", description: erro instanceof Error ? erro.message : String(erro), variant: "destructive" });
    } finally {
      setExcluindoMaterial(false);
    }
  }

  const buildPhotoVideo = async () => {
    if (!execution?.calendarItem?.id || buildingVideo) return;
    setBuildingVideo(true);
    try {
      const response = await fetch(`/api/tenants/${execution.tenantId}/content-calendar/${execution.calendarItem.id}/photo-video`, {
        method: "POST",
        headers: authHeaders(true),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(body.error || "Não foi possível montar o vídeo com as fotos.");
      setProductionState("processing");
      setProductionDetail("Montando o vídeo com as fotos do negócio…");
      toast({ title: "Montando vídeo com as fotos", description: "A prévia atualiza em instantes." });
    } catch (error) {
      toast({
        title: "Não foi possível montar o vídeo",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setBuildingVideo(false);
    }
  };

  const approve = async () => {
    if (!execution?.calendarItem?.id) return;
    if (isVideoItem && !hasFinalVideo) {
      toast({
        title: "Vídeo ainda não está pronto",
        description: "Este material só pode ser aprovado depois que o arquivo final do vídeo existir. A montagem com as fotos acontece automaticamente.",
        variant: "destructive",
      });
      return;
    }
    if (!previewUrl) {
      toast({ title: "Mídia ainda não está pronta", description: productionState === "processing" ? "A IA ainda está montando o material. Aguarde a conclusão." : "Gere a mídia com IA ou selecione uma mídia própria antes de aprovar.", variant: "destructive" });
      return;
    }
    setApproving(true);
    try {
      if (currentItem?.status === "gerado" && currentItem.contentGenerationId) {
        const response = await fetch(`/api/content-calendar/${currentItem.id}`, {
          method: "PATCH",
          headers: authHeaders(true),
          body: JSON.stringify({ status: "aprovado" }),
        });
        if (!response.ok) throw new Error("Não foi possível aprovar o material.");
      }
      sessionStorage.setItem(`vendorai_material_review_approved:${execution.calendarItem.id}`, new Date().toISOString());
      toast({ title: "Material aprovado", description: "A aprovação não consumiu créditos de IA." });
    } catch (error) {
      toast({ title: "Não foi possível aprovar", description: error instanceof Error ? error.message : "Tente novamente.", variant: "destructive" });
    } finally {
      setApproving(false);
    }
  };

  const openAdvanced = () => {
    const params = new URLSearchParams(window.location.search);
    params.set("advanced", "1");
    navigate(`${window.location.pathname}?${params.toString()}`);
  };

  const avaliacao = avaliarMaterial({ headline, support: supportingText, cta, hasMedia: Boolean(previewUrl) }, contextoNegocio);
  const strongPoints = avaliacao.fortes;
  const suggestions = [
    ...avaliacao.sugestoes,
    isVideoItem && !hasFinalVideo ? "Aguardar a montagem do vídeo (fotos do negócio) antes de aprovar" : null,
    !previewUrl && productionState === "processing" ? "Aguardar a IA concluir a mídia principal" : null,
  ].filter(Boolean) as string[];

  if (!execution?.calendarItem) {
    return <div className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">Não foi possível identificar o material vindo do Plano de Mídia.</div>;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-28 sm:pb-10">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Button variant="ghost" size="icon" className="mt-0.5" onClick={() => navigate(`/content?tab=campanhas&source=media-plan&mediaPlanId=${execution.mediaPlanId ?? ""}`)}><ArrowLeft className="h-5 w-5" /></Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Revisão do material</h1>
            <p className="mt-1 text-sm text-muted-foreground">Confira o conteúdo, faça ajustes rápidos e aprove quando estiver pronto.</p>
          </div>
        </div>
        <div className="hidden items-center gap-2 text-sm sm:flex"><span className="font-semibold">{batchPosition} / {batchTotal}</span><span className="text-muted-foreground">no lote atual</span></div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.02fr)_minmax(420px,.98fr)]">
        <div className="space-y-4">
          <section className="rounded-3xl border bg-card p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/10">Em revisão</Badge>
              <Badge variant="secondary">{execution.calendarItem.canal || "Instagram"} / {(execution.calendarItem.tipo || "reels").replaceAll("_", " ")}</Badge>
              <Badge variant="outline">Lote 1 de {Math.max(1, Math.ceil((sortedItems.length || 10) / 10))}</Badge>
            </div>
            <h2 className="mt-4 text-2xl font-semibold">{execution.calendarItem.tipo?.toLowerCase() === "reels" ? "Reels" : "Material"} · {cleanHeadline(execution.calendarItem.temaSugerido || "Conteúdo")}</h2>
            <p className="mt-1 text-base text-muted-foreground">{execution.campaign?.nome || execution.campaign?.produtoServico || "Campanha do Plano de Mídia"}</p>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Objetivo", execution.campaign?.objetivo || "—"],
                ["Tema", "Educação"],
                ["Data", execution.calendarItem.dataAgendada ? new Date(`${execution.calendarItem.dataAgendada}T12:00:00`).toLocaleDateString("pt-BR") : "—"],
                ["CTA", cta || "—"],
              ].map(([label, value]) => <div key={label} className="rounded-xl border bg-background p-3"><p className="text-[11px] text-muted-foreground">{label}</p><p className="mt-1 text-sm font-medium">{value}</p></div>)}
            </div>
          </section>

          <MarketingMaterialGenerator
            tenantId={execution.tenantId}
            itemId={String(execution.calendarItem.id)}
            mediaPlanId={execution.mediaPlanId ?? null}
            campaignId={execution.campaign?.id ?? null}
            tipo={itemTipo || "feed"}
            tema={String(execution.calendarItem.temaSugerido ?? "")}
            objetivo={execution.campaign?.objetivo ?? null}
            referenceUrls={(execution.referenceMedia ?? []).map((item) => mediaUrl(item.storageUrl)).filter(Boolean)}
            corMarca={brandColor}
            onConcluido={() => setMediaNonce((atual) => atual + 1)}
          />

          <section className="rounded-3xl border bg-card p-4 shadow-sm sm:p-5">
            <div className="mx-auto max-w-[430px]">
              <div className="relative aspect-[9/16] overflow-hidden rounded-[28px] border bg-muted shadow-xl">
                {previewUrl ? (
                  mainMedia?.type === "video"
                    ? <video src={previewUrl} controls autoPlay loop muted playsInline className="absolute inset-0 h-full w-full object-cover" />
                    : <img src={previewUrl} alt="Prévia do material" className="absolute inset-0 h-full w-full object-cover" />
                ) : <div className="absolute inset-0" style={{ background: `linear-gradient(145deg, ${brandColor}, #151515 78%)` }} />}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/15 via-transparent to-black/55" />
                <div className="pointer-events-none absolute left-6 top-6 rounded-xl bg-blue-500/15 px-3 py-2 text-sm font-bold text-white">V</div>
                <div className="pointer-events-none absolute right-5 top-5 rounded-full bg-black/45 px-3 py-1 text-[11px] font-semibold text-white">REELS</div>
                {mainMedia?.type !== "video" ? (
                  <div className="pointer-events-none absolute inset-x-6 bottom-8 text-white">
                    <h3 className="max-w-[90%] text-3xl font-extrabold leading-[.98] sm:text-4xl">{firstSentence(headline, 70)}</h3>
                    {supportingText ? <p className="mt-4 max-w-[88%] text-sm leading-snug text-white/90">{firstSentence(supportingText, 105)}</p> : null}
                    {cta ? <span className="mt-5 inline-flex rounded-full bg-blue-500/15 px-4 py-2 text-xs font-semibold">{firstSentence(cta, 32)} →</span> : null}
                  </div>
                ) : null}
                {!previewUrl ? <div className="absolute right-5 bottom-5 rounded-full bg-black/45 p-2 text-white/70"><ImageIcon className="h-5 w-5" /></div> : null}
              </div>
            </div>

            <div className="mt-4 rounded-2xl border bg-background p-3">
              <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Mídia utilizada</p>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{media.length} item(ns)</span>
                  <button
                    type="button"
                    onClick={() => void generateAiVisual()}
                    disabled={generatingVisual || !contentId}
                    title={contentId ? "Cria um visual novo com IA para esta peça" : "Gere a peça antes de criar o visual com IA"}
                    className="inline-flex items-center gap-1 rounded-lg border bg-background px-2 py-1 text-[11px] font-medium hover:bg-muted disabled:opacity-50"
                  >
                    {generatingVisual ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    {isVideoItem ? "Gerar capa com IA" : "Gerar imagem com IA"}
                  </button>
                </div>
              </div>
              <div className="mt-3 flex gap-2 overflow-x-auto">
                {media.slice(0, 4).map((item) => <div key={item.assetId} className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border bg-muted">{item.type === "video" ? <video src={mediaUrl(item.storageUrl)} muted className="h-full w-full object-cover" /> : <img src={mediaUrl(item.storageUrl)} alt="" className="h-full w-full object-cover" />}</div>)}
                {productionState === "processing" ? (
                  <div className="flex h-20 min-w-48 shrink-0 items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-xs font-medium text-indigo-800"><Loader2 className="h-4 w-4 animate-spin" />IA criando cenas e montando vídeo</div>
                ) : !previewUrl ? (
                  <button type="button" onClick={() => navigate(`/content?tab=campanhas&source=media-plan&mediaPlanId=${execution.mediaPlanId ?? ""}`)} className="flex h-20 min-w-40 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-blue-500/30 bg-blue-500/10 text-xs font-semibold text-blue-800 dark:text-blue-300"><Sparkles className="mb-1 h-5 w-5" />{productionState === "failed" ? "Tentar gerar novamente" : "Gerar mídia com IA"}</button>
                ) : null}
                <button type="button" onClick={openAdvanced} className="flex h-20 min-w-32 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed text-xs text-muted-foreground"><Plus className="mb-1 h-5 w-5" />Usar mídia própria</button>
                {(previewUrl || mainMedia) ? (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button
                        type="button"
                        disabled={excluindoMaterial}
                        className="flex h-20 min-w-36 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-red-500/40 bg-red-500/5 text-xs font-semibold text-red-700 disabled:opacity-60 dark:text-red-300"
                      >
                        {excluindoMaterial ? <Loader2 className="mb-1 h-5 w-5 animate-spin" /> : <Trash2 className="mb-1 h-5 w-5" />}
                        {excluindoMaterial ? "Excluindo…" : "Excluir material"}
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Excluir o material desta ação?</AlertDialogTitle>
                        <AlertDialogDescription>
                          A geração (texto, imagem e vídeo desta peça) será apagada e a ação volta para <strong>planejado</strong>.
                          O plano e o calendário continuam intactos. Esta ação não pode ser desfeita.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={() => void excluirMaterial()}>
                          Excluir material
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                ) : null}
                {isVideoItem && hasFinalVideo ? (
                  // Recuperação visível: se o vídeo recebeu texto mais de uma vez,
                  // não existe base limpa e o texto fica sobreposto. Remontar com
                  // as fotos devolve a base limpa para gravar o texto uma vez.
                  <button
                    type="button"
                    onClick={() => void buildPhotoVideo()}
                    disabled={buildingVideo || productionState === "processing"}
                    className="flex h-20 min-w-44 shrink-0 flex-col items-center justify-center rounded-xl border border-dashed border-amber-500/50 bg-amber-500/10 text-xs font-semibold text-amber-800 disabled:opacity-60 dark:text-amber-200"
                  >
                    {buildingVideo ? <Loader2 className="mb-1 h-5 w-5 animate-spin" /> : <Film className="mb-1 h-5 w-5" />}
                    {buildingVideo ? "Remontando…" : "Remontar vídeo (base limpa)"}
                  </button>
                ) : null}
              </div>
              {productionDetail ? <p className={`mt-2 text-xs ${productionState === "failed" ? "text-red-700 dark:text-red-300" : "text-muted-foreground"}`}>{productionDetail}</p> : null}
              {productionState === "failed" ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => navigate("/midias")}>
                    <Library className="mr-1.5 h-3.5 w-3.5" />Abrir Biblioteca
                  </Button>
                  <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => navigate("/content?tab=planejamento")}>
                    Revisar plano
                  </Button>
                </div>
              ) : null}
            </div>

            {isVideoItem && !hasFinalVideo ? (
              <Button
                className="mt-4 h-12 w-full rounded-xl bg-blue-500/15 text-base hover:bg-blue-500/15"
                onClick={() => void buildPhotoVideo()}
                disabled={buildingVideo || productionState === "processing"}
              >
                {buildingVideo || productionState === "processing" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Film className="mr-2 h-4 w-4" />}
                {buildingVideo || productionState === "processing" ? "Montando o vídeo…" : "Montar vídeo com as fotos"}
              </Button>
            ) : (
              <Button className="mt-4 h-12 w-full rounded-xl bg-blue-500/15 text-base hover:bg-blue-500/15" onClick={() => void approve()} disabled={approving || !previewUrl}>{approving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : productionState === "processing" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}{productionState === "processing" ? "Aguardando mídia da IA" : !previewUrl ? "Gere a mídia para aprovar" : "Aprovar material"}</Button>
            )}
            {isVideoItem && hasFinalVideo ? (
              // Saída de recuperação: se o texto foi gravado por cima de outro
              // texto, a peça não tem cópia limpa. Remontar o vídeo com as fotos
              // devolve uma base limpa para aplicar o texto uma única vez.
              <Button
                variant="outline"
                className="mt-2 h-10 w-full text-xs"
                onClick={() => void buildPhotoVideo()}
                disabled={buildingVideo || productionState === "processing"}
              >
                {buildingVideo ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Film className="mr-1.5 h-3.5 w-3.5" />}
                {buildingVideo ? "Remontando o vídeo…" : "Remontar vídeo com as fotos (base limpa)"}
              </Button>
            ) : null}
            <div className="mt-2 grid grid-cols-3 gap-2">
              <Button variant="outline" className="h-11" onClick={() => quickEditRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}><Pencil className="mr-1.5 h-4 w-4" />Editar texto</Button>
              <Button variant="outline" className="h-11" onClick={openAdvanced}><ImageIcon className="mr-1.5 h-4 w-4" />Trocar mídia</Button>
              {mainMedia?.type === "video" && previewUrl && (
                <Button variant="outline" className="h-11" onClick={() => void applyVideoBrand()} disabled={applyingVideoText}>
                  {applyingVideoText ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Palette className="mr-1.5 h-4 w-4" />}
                  {applyingVideoText ? "Gravando texto…" : "Aplicar texto no vídeo"}
                </Button>
              )}
              {mainMedia?.type === "video" && previewUrl && (
                <Button className="h-11" onClick={() => void applyTextAndFinalize()} disabled={applyingVideoText}>
                  {applyingVideoText ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
                  {applyingVideoText ? "Gravando texto…" : "Aplicar texto e finalizar"}
                </Button>
              )}
              <Button variant="outline" className="h-11" onClick={() => void desfazerUltimaAplicacao()} disabled={restaurandoVersao}>
                <RefreshCw className={`mr-1.5 h-4 w-4 ${restaurandoVersao ? "animate-spin" : ""}`} />{restaurandoVersao ? "Voltando…" : "Desfazer aplicação"}
              </Button>
              <Button variant="outline" className="h-11" onClick={openAdvanced}><Sparkles className="mr-1.5 h-4 w-4" />Nova versão</Button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Aprovar, editar texto ou trocar mídia não consome créditos. Gerar uma nova versão pode consumir créditos de IA e exige confirmação no editor.</p>
          </section>
        </div>

        <div className="space-y-4">
          <section className="rounded-3xl border bg-card p-5 shadow-sm">
            <h3 className="text-lg font-semibold">Qualidade do material</h3>
            {channelIssues.length > 0 ? (
              <div className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-900 dark:text-amber-200">
                <p className="font-semibold">Ajustes necessários para o canal</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {channelIssues.map((issue) => <li key={issue.code}>{issue.message}</li>)}
                </ul>
              </div>
            ) : null}
            <div className="mt-4 grid gap-5 sm:grid-cols-[150px_1fr]">
              <div className="flex h-36 w-36 items-center justify-center rounded-full" style={{ background: `conic-gradient(#10b981 ${score * 3.6}deg, #e5e7eb 0)` }}><div className="flex h-28 w-28 flex-col items-center justify-center rounded-full bg-card"><span className="text-4xl font-semibold">{score}</span><span className="text-sm text-muted-foreground">/ 100</span></div></div>
              <div className="space-y-3">
                <div><p className="text-sm font-semibold">Pontos fortes</p><div className="mt-2 space-y-1.5">{strongPoints.map((item) => <p key={item} className="flex items-center gap-2 text-sm text-muted-foreground"><span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/15 text-white"><Check className="h-3 w-3" /></span>{item}</p>)}</div></div>
                <div><p className="text-sm font-semibold">Ajustes sugeridos</p><div className="mt-2 space-y-1.5">{suggestions.length ? suggestions.map((item) => <p key={item} className="text-sm text-blue-700 dark:text-blue-300">• {item}</p>) : <p className="text-sm text-emerald-700 dark:text-emerald-300">Nenhum ajuste crítico identificado.</p>}</div></div>
              </div>
            </div>
          </section>

          <section ref={quickEditRef} className="rounded-3xl border bg-card p-5 shadow-sm scroll-mt-24">
{/* Aviso (não bloqueio): sem oferta/prova a copy sai genérica. */}
          {(() => {
            const campanha = execution?.campaign;
            const provas = Array.isArray(campanha?.provas) ? campanha.provas.filter(Boolean).length : 0;
            const temOferta = Boolean(String(campanha?.oferta ?? "").trim());
            const faltas: string[] = [];
            if (!temOferta) faltas.push("oferta com número");
            if (provas === 0) faltas.push("prova real");
            if (faltas.length === 0) return null;
            return (
              <div className="mb-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3">
                <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Insumo incompleto: a copy tende a sair genérica</p>
                <p className="mt-1 text-xs text-amber-800/90 dark:text-amber-200/90">
                  Falta {faltas.join(" e ")} na campanha. Preencha em <b>Plano de mídia → Editar plano</b> (provas, objeções e diferencial).
                  Você pode gerar mesmo assim — o aviso não bloqueia.
                </p>
              </div>
            );
          })()}
          <div className="flex items-center justify-between"><h3 className="text-lg font-semibold">Ajustes rápidos</h3><div className="flex items-center gap-1.5"><Button size="sm" variant="outline" onClick={() => void generateCopyWithAi()} disabled={generatingCopy}><Sparkles className="mr-1.5 h-4 w-4" />{generatingCopy ? "Gerando…" : "Gerar texto com IA"}</Button><Button size="sm" variant="outline" onClick={() => void revisarComIa()} disabled={revisandoIa}><ShieldCheck className="mr-1.5 h-4 w-4" />{revisandoIa ? "Revisando…" : "Revisar com IA"}</Button><Button size="sm" variant="ghost" onClick={() => {
                if (aiCopy) {
                  setHeadline(aiCopy.headline);
                  setSupportingText(aiCopy.supporting);
                  setCta(aiCopy.cta);
                  return;
                }
                setHeadline(defaultHeadline(execution));
                setSupportingText(cleanSupportingText(execution.campaign?.mensagemCentral || ""));
                setCta(execution.campaign?.oferta || "Reserve agora");
              }}><RefreshCw className="mr-1.5 h-4 w-4" />Redefinir</Button></div></div>
            {iaReview && (
              <div className="mt-3 rounded-2xl border bg-background p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">
                    Revisão por IA
                    {iaReview.estrategia ? <span className="ml-1 font-normal text-muted-foreground">· estratégia: {iaReview.estrategia}</span> : null}
                    {" · "}
                    <span className={iaReview.problemas.length ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}>
                      {iaReview.problemas.length ? `${iaReview.problemas.length} problema(s)` : "sem problemas"}
                    </span>
                  </p>
                  <div className="flex gap-2">
                    {iaReview.reescrita && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setHeadline(iaReview.reescrita!.headline);
                          setSupportingText(iaReview.reescrita!.supportingText);
                          setCta(iaReview.reescrita!.cta);
                          toast({ title: "Reescrita aplicada", description: "Os campos foram atualizados; revise e salve." });
                        }}
                      >
                        Aplicar reescrita
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => setIaReview(null)}>Fechar</Button>
                  </div>
                </div>
                {iaReview.problemas.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm">
                    {iaReview.problemas.map((problema, indice) => (
                      <li key={indice} className="flex gap-2">
                        <span className={`mt-0.5 rounded px-1 text-[10px] uppercase ${problema.severidade === "alta" ? "bg-red-500/15 text-red-700 dark:text-red-300" : problema.severidade === "media" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300" : "bg-muted text-muted-foreground"}`}>
                          {problema.severidade}
                        </span>
                        <span className="text-muted-foreground">
                          <b className="text-foreground">{problema.campo}:</b> {problema.mensagem}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {iaReview.reescrita && (
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    Sugestão: “{iaReview.reescrita.headline}” · {iaReview.reescrita.cta}
                  </p>
                )}
              </div>
            )}
            <div className="mt-4 space-y-3">
              <label className="block"><span className="text-xs font-medium text-muted-foreground">Headline principal</span><textarea value={headline} onChange={(event) => setHeadline(event.target.value)} rows={2} className="mt-1.5 w-full rounded-xl border bg-background px-3 py-2.5 text-sm" /><span className="mt-1 block text-right text-[11px] text-muted-foreground">{headline.length}/80</span></label>
              <label className="block"><span className="text-xs font-medium text-muted-foreground">Texto de apoio</span><textarea value={supportingText} onChange={(event) => setSupportingText(event.target.value)} rows={3} className="mt-1.5 w-full rounded-xl border bg-background px-3 py-2.5 text-sm" /><span className="mt-1 block text-right text-[11px] text-muted-foreground">{supportingText.length}/140</span></label>
              <label className="block"><span className="text-xs font-medium text-muted-foreground">CTA</span><input value={cta} onChange={(event) => setCta(event.target.value)} className="mt-1.5 w-full rounded-xl border bg-background px-3 py-2.5 text-sm" />
                {destinoAberto && !ctaDestination && (
                  <div className="mt-2 grid gap-2 rounded-xl border bg-muted/40 p-2 sm:grid-cols-[130px_1fr_auto]">
                    <select
                      className="h-9 rounded-md border bg-background px-2 text-xs"
                      value={destinoTipo}
                      onChange={(evento) => setDestinoTipo(evento.target.value as typeof destinoTipo)}
                    >
                      <option value="formulario">Formulário</option>
                      <option value="landing">Landing</option>
                      <option value="whatsapp">WhatsApp</option>
                    </select>
                    <input
                      className="h-9 rounded-md border bg-background px-2 text-xs"
                      placeholder={destinoTipo === "whatsapp" ? "https://wa.me/5547999999999" : "https://..."}
                      value={destinoUrl}
                      onChange={(evento) => setDestinoUrl(evento.target.value)}
                    />
                    <Button size="sm" className="h-9" onClick={() => void salvarDestino()} disabled={salvandoDestino || !destinoUrl.trim()}>
                      {salvandoDestino ? "Salvando…" : "Salvar"}
                    </Button>
                  </div>
                )}
                {ctaDestination ? (
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <span>
                      Destino: <strong className="text-foreground">{ctaDestination.label}</strong>
                      {ctaDestination.url ? ` · ${(() => { try { return new URL(ctaDestination.url).host; } catch { return "URL configurada"; } })()}` : ""}
                    </span>
                    {cta.trim().toLowerCase() !== ctaDestination.label.trim().toLowerCase() && (
                      <button
                        type="button"
                        className="rounded-md border px-2 py-0.5 text-[10px] font-medium hover:bg-muted"
                        onClick={() => setCta(ctaDestination.label)}
                      >
                        Usar “{ctaDestination.label}”
                      </button>
                    )}
                  </span>
                ) : (
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    Destino não configurado: conecte WhatsApp, publique uma landing page ou informe o formulário Meta/Google no plano.
                    <button type="button" className="ml-1 underline" onClick={() => setDestinoAberto((v) => !v)}>
                      {destinoAberto ? "fechar" : "configurar agora"}
                    </button>
                  </span>
                )}
              </label>
              <div className="grid grid-cols-2 gap-3"><label><span className="text-xs font-medium text-muted-foreground">Layout</span><div className="mt-1.5 flex h-11 items-center justify-between rounded-xl border bg-background px-3 text-sm">Reels (9:16)<ChevronDown className="h-4 w-4" /></div></label><label><span className="text-xs font-medium text-muted-foreground">Cor da marca</span><div className="mt-1.5 flex h-11 items-center gap-2 rounded-xl border bg-background px-3"><input type="color" value={brandColor || "#A78BFA"} onChange={(event) => setBrandColor(event.target.value)} className="h-7 w-7 rounded border-0 p-0" /><span className="text-sm">{brandColor || "#A78BFA"}</span></div></label></div>
              <Button className="w-full" onClick={saveQuickEdits}>Salvar texto</Button>
              <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
                Salvar guarda o texto na peça, mas não redesenha a imagem. Para aplicar no visual, use
                “Aplicar texto no vídeo” ou “Gerar capa com IA”.
              </p>
            </div>
          </section>

          <section className="rounded-3xl border bg-card p-5 shadow-sm">
            <div className="flex items-center justify-between"><h3 className="text-lg font-semibold">Cenas do vídeo</h3><button type="button" onClick={openAdvanced} className="text-sm font-medium text-primary">Ver todas →</button></div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">{scenes.map((scene, index) => <button type="button" key={`${scene.title}-${index}`} onClick={openAdvanced} className="text-left"><div className="relative aspect-[4/5] overflow-hidden rounded-xl border bg-muted">{(() => {
                  // Cada cena usa uma mídia diferente (rotação), em vez de repetir a primeira.
                  const sceneItem = media.length > 0 ? media[index % media.length] : null;
                  const sceneUrl = mediaUrl(sceneItem?.storageUrl);
                  if (!sceneUrl) return <div className="h-full w-full" style={{ background: `linear-gradient(145deg, ${brandColor}, #111)` }} />;
                  return sceneItem?.type === "video"
                    ? <video src={sceneUrl} muted playsInline preload="metadata" className="h-full w-full object-cover opacity-80" />
                    : <img src={sceneUrl} alt="" className="h-full w-full object-cover opacity-80" />;
                })()}<div className="absolute inset-0 bg-black/25" /><span className="absolute bottom-2 right-2 rounded-full bg-card px-2 py-1 text-[10px] font-bold text-foreground">{scene.score}</span><span className="absolute inset-x-2 bottom-9 line-clamp-3 text-[10px] font-semibold uppercase leading-tight text-white">{scene.title}</span></div><p className="mt-1 text-xs font-medium">Cena {index + 1}</p><p className="text-[10px] text-muted-foreground">{scene.start} – {scene.end}</p></button>)}</div>
          </section>

          <section className="rounded-3xl border bg-card shadow-sm">
            <button type="button" onClick={() => setAdvancedOpen((value) => !value)} className="flex w-full items-center justify-between gap-3 p-5 text-left"><div><div className="flex items-center gap-2"><h3 className="text-lg font-semibold">Editor avançado</h3><Badge variant="secondary">Novo</Badge></div><p className="mt-1 text-sm text-muted-foreground">Ferramentas profissionais para design, vídeo, áudio e IA.</p></div>{advancedOpen ? <ChevronUp className="h-5 w-5" /> : <ChevronDown className="h-5 w-5" />}</button>
            {advancedOpen ? <div className="grid grid-cols-3 gap-2 border-t p-4">{[
              [Palette, "Direção de arte", openAdvanced], [Mic2, "Pessoas & Vozes", () => navigate("/content-studio/video/avatar")], [Scissors, "Edição profissional", () => navigate("/content-studio/video/edicao")], [Subtitles, "Legendagem", () => navigate("/content-studio/video/legenda")], [Film, "Clipes automáticos", () => navigate("/content-studio/video/clipes")], [Video, "Vídeo em lote", () => navigate("/content-studio/video/lote")], [Library, "Biblioteca", () => navigate("/midias")], [Sparkles, "Media Intelligence", openAdvanced], [ImageIcon, "Mídia e layout", openAdvanced],
            ].map(([Icon, label, action]) => { const ToolIcon = Icon as typeof Palette; return <button type="button" key={String(label)} onClick={action as () => void} className="flex min-h-24 flex-col items-center justify-center rounded-xl border bg-background p-2 text-center text-xs font-medium hover:bg-muted"><ToolIcon className="mb-2 h-5 w-5" />{String(label)}</button>; })}</div> : null}
          </section>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-2xl border bg-card px-4 py-3 text-sm"><button type="button" className="flex items-center gap-2 text-left text-muted-foreground" disabled={currentIndex <= 0}><ArrowLeft className="h-4 w-4" />Anterior</button><button type="button" className="flex items-center gap-2 text-right text-muted-foreground" disabled={currentIndex < 0 || currentIndex >= sortedItems.length - 1}>Próximo<ArrowRight className="h-4 w-4" /></button></div>
    </div>
  );
}
