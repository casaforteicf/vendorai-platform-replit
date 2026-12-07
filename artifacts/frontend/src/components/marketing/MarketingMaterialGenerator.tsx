import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Image as ImageIcon, Loader2, MinusCircle, Sparkles, Type, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

/**
 * "Gerar material com IA" — a tela NÃO adivinha o que falta: pergunta ao
 * servidor (GET /content-calendar/:id/pipeline) qual etapa está pendente e
 * executa só essa. Assim:
 *
 *   - nunca chama o montador de vídeo quando já existe vídeo final
 *     (o erro "Este vídeo já é arquivo final" vinha disso);
 *   - repetir o comando retoma de onde parou, em vez de refazer tudo;
 *   - formato que não é vídeo mostra a etapa como "não se aplica".
 *
 * A peça tem três artefatos: TEXTO, MÍDIA e VÍDEO. Nada é publicado aqui —
 * o material volta para revisão humana.
 */

type EtapaEstado = "pronto" | "pendente" | "nao_aplicavel";
type Pipeline = {
  isVideo: boolean;
  steps: Record<"texto" | "midia" | "video", { state: EtapaEstado; detail: string }>;
  nextStep: "texto" | "midia" | "video" | null;
  hasFinalVideo: boolean;
  textoTemCopy?: boolean;
  generationId: string | null;
  tipo?: string;
};

type Props = {
  tenantId: string;
  itemId: string;
  mediaPlanId?: string | null;
  campaignId?: string | null;
  tipo: string;
  tema: string;
  objetivo?: string | null;
  referenceUrls?: string[];
  corMarca?: string | null;
  onConcluido?: () => void;
};

function authHeaders(json = false): Record<string, string> {
  const token = typeof localStorage !== "undefined" ? localStorage.getItem("vendorai_token") : null;
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

const VIDEO_TIPOS = new Set(["reels", "tiktok", "youtube_short", "youtube_video"]);

export default function MarketingMaterialGenerator({
  tenantId,
  itemId,
  mediaPlanId,
  campaignId,
  tipo,
  tema,
  objetivo,
  referenceUrls = [],
  corMarca,
  onConcluido,
}: Props) {
  const { toast } = useToast();
  const [rodando, setRodando] = useState(false);
  const [etapaAtual, setEtapaAtual] = useState<"texto" | "midia" | "video" | null>(null);
  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [bloqueio, setBloqueio] = useState<string | null>(null);
  const ehVideo = VIDEO_TIPOS.has(String(tipo).toLowerCase());

  const carregarPipeline = useCallback(async (): Promise<Pipeline | null> => {
    if (!tenantId || !itemId) return null;
    const resposta = await fetch(`/api/tenants/${tenantId}/content-calendar/${itemId}/pipeline`, {
      headers: authHeaders(),
      cache: "no-store",
    });
    if (!resposta.ok) return null;
    const dados = await resposta.json().catch(() => null) as Pipeline | null;
    if (dados) setPipeline(dados);
    return dados;
  }, [tenantId, itemId]);

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    void carregarPipeline().finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [carregarPipeline]);

  // Bloqueio de capacidade: evita tentar gerar sem IA configurada.
  useEffect(() => {
    if (!tenantId) return;
    let ativo = true;
    fetch(`/api/tenants/${tenantId}/marketing/capabilities`, { headers: authHeaders(), cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: { capabilities?: Record<string, { available?: boolean; reason?: string | null }> } | null) => {
        if (!ativo || !payload?.capabilities) return;
        const ia = payload.capabilities["text"];
        if (ia && ia.available === false) setBloqueio(ia.reason ?? "A IA não está configurada para esta empresa.");
      })
      .catch(() => undefined);
    return () => { ativo = false; };
  }, [tenantId]);

  const gerarTexto = useCallback(async () => {
    const resposta = await fetch(`/api/tenants/${tenantId}/content-calendar/${itemId}/ai-copy`, {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({}),
    });
    const corpo = await resposta.json().catch(() => ({})) as { headline?: string; error?: string; quality?: unknown };
    if (!resposta.ok || !corpo.headline) throw new Error(corpo.error ?? "A IA não conseguiu escrever a copy desta peça.");
    return corpo;
  }, [tenantId, itemId]);

  const gerarMidia = useCallback(async (copy?: { headline?: string; supportingText?: string; cta?: string }) => {
    const generatedType = tipo === "stories" ? "stories" : tipo === "linkedin_post" ? "linkedin" : "feed";
    const direcao = [
      tema,
      objetivo ? `Objetivo: ${objetivo}` : "",
      copy?.headline ? `Headline aprovada: ${copy.headline}` : "",
      copy?.cta ? `Oferta/CTA aprovado: ${copy.cta}` : "",
    ].filter(Boolean).join(" | ");

    const gerarResponse = await fetch(`/api/tenants/${tenantId}/content/generate`, {
      method: "POST",
      headers: {
        ...authHeaders(true),
        "x-vendorai-calendar-item-id": itemId,
        ...(mediaPlanId ? { "x-vendorai-media-plan-id": mediaPlanId } : {}),
        ...(campaignId ? { "x-vendorai-campaign-id": campaignId } : {}),
      },
      body: JSON.stringify({
        type: generatedType,
        theme: direcao,
        variations: 1,
        imageCount: tipo === "carrossel" ? 4 : 1,
        contentFormat: tipo === "stories" ? "stories" : "feed_portrait",
        aspectRatio: tipo === "stories" ? "9:16" : "4:5",
        postObjective: objetivo ?? undefined,
        postMaterialUrls: referenceUrls.slice(0, 3),
      }),
    });
    const gerado = await gerarResponse.json().catch(() => ({})) as { id?: string; error?: string };
    if (!gerarResponse.ok || !gerado.id) throw new Error(gerado.error ?? "A geração da imagem falhou.");

    if (copy?.headline) {
      await fetch(`/api/tenants/${tenantId}/content/${gerado.id}/design`, {
        method: "PATCH",
        headers: authHeaders(true),
        body: JSON.stringify({
          headline: copy.headline,
          supportingText: copy.supportingText,
          cta: copy.cta,
          ...(corMarca ? { brandColor: corMarca } : {}),
        }),
      }).catch(() => undefined);
    }

    // Rota correta do item de calendário é /api/content-calendar/:id (sem tenant
    // no caminho). Com o prefixo antigo o PATCH dava 404 e o material gerado
    // nunca era vinculado à peça.
    await fetch(`/api/content-calendar/${itemId}`, {
      method: "PATCH",
      headers: authHeaders(true),
      body: JSON.stringify({ status: "gerado", contentGenerationId: gerado.id, variationIdx: 0 }),
    }).catch(() => undefined);

    return gerado.id;
  }, [tenantId, itemId, tipo, tema, objetivo, mediaPlanId, campaignId, referenceUrls, corMarca]);

  const gerarVideo = useCallback(async () => {
    const resposta = await fetch(`/api/tenants/${tenantId}/content-calendar/${itemId}/photo-video`, {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({}),
    });
    if (!resposta.ok) {
      const corpo = await resposta.json().catch(() => ({})) as { error?: string };
      throw new Error(corpo.error ?? "Não foi possível montar o vídeo.");
    }
  }, [tenantId, itemId]);

  const executar = useCallback(async () => {
    if (!tenantId || !itemId || rodando) return;
    setRodando(true);
    setErro(null);
    try {
      const atual = await carregarPipeline();
      if (!atual) throw new Error("Não foi possível consultar o estado do material.");
      if (atual.nextStep === null) {
        toast({ title: "Material já está completo", description: "Texto, mídia e vídeo já existem. Revise e aprove." });
        return;
      }

      let passo = atual.nextStep;
      let copy: { headline?: string; supportingText?: string; cta?: string } | undefined;

      // Executa em sequência a partir do passo pendente, revalidando o estado.
      for (let i = 0; i < 3 && passo; i += 1) {
        setEtapaAtual(passo);
        if (passo === "texto") {
          copy = await gerarTexto() as { headline?: string; supportingText?: string; cta?: string };
          // Se a peça já existe, aplica a copy nova sobre ela — não gera imagem
          // nova só porque o texto melhorou.
          const geracaoAtual = (await carregarPipeline())?.generationId;
          if (geracaoAtual && copy.headline) {
            await fetch(`/api/tenants/${tenantId}/content/${geracaoAtual}/design`, {
              method: "PATCH",
              headers: authHeaders(true),
              body: JSON.stringify({
                headline: copy.headline,
                supportingText: copy.supportingText,
                cta: copy.cta,
                ...(corMarca ? { brandColor: corMarca } : {}),
              }),
            }).catch(() => undefined);
          }
        } else if (passo === "midia") {
          if (!copy) copy = await gerarTexto().catch(() => undefined) as { headline?: string } | undefined;
          await gerarMidia(copy);
        } else if (passo === "video") {
          await gerarVideo();
        }
        const proximo = await carregarPipeline();
        passo = proximo?.nextStep ?? null;
        // Vídeo só roda uma vez: se já existe final, o pipeline diz que acabou.
      }

      onConcluido?.();
      toast({
        title: "Material gerado com IA",
        description: "Texto, mídia" + (ehVideo ? " e vídeo" : "") + " prontos para revisão. Nada foi publicado.",
      });
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
      toast({
        title: "Geração incompleta",
        description: falha instanceof Error ? falha.message : String(falha),
        variant: "destructive",
      });
    } finally {
      setEtapaAtual(null);
      setRodando(false);
    }
  }, [tenantId, itemId, rodando, carregarPipeline, gerarTexto, gerarMidia, gerarVideo, onConcluido, toast, ehVideo]);

  const icone = (estado: EtapaEstado | undefined, ativa: boolean) => {
    if (ativa) return <Loader2 className="h-3.5 w-3.5 animate-spin" />;
    if (estado === "pronto") return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />;
    if (estado === "nao_aplicavel") return <MinusCircle className="h-3.5 w-3.5 text-muted-foreground" />;
    return <span className="h-3.5 w-3.5 rounded-full border" />;
  };

  const rotulo = (estado: EtapaEstado | undefined, ativa: boolean) => {
    if (ativa) return "Gerando…";
    if (estado === "pronto") return "Pronto";
    if (estado === "nao_aplicavel") return "Não se aplica";
    return "Pendente";
  };

  const estados = pipeline?.steps;
  const completo = pipeline?.nextStep === null && pipeline !== null;
  const etapas: Array<{ chave: "texto" | "midia" | "video"; titulo: string; desc: string; icone: ReactNode }> = [
    { chave: "texto", titulo: "Texto", desc: "headline, apoio e CTA", icone: <Type className="h-3.5 w-3.5" /> },
    { chave: "midia", titulo: "Mídia", desc: "imagem com a marca", icone: <ImageIcon className="h-3.5 w-3.5" /> },
    { chave: "video", titulo: "Vídeo", desc: ehVideo ? "Reel com as fotos" : "não se aplica", icone: <Video className="h-3.5 w-3.5" /> },
  ];

  return (
    <section className="rounded-3xl border border-primary/30 bg-gradient-to-br from-primary/[0.06] to-transparent p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <h2 className="text-base font-semibold">Gerar material com IA</h2>
          <Badge variant="outline" className="text-[10px]">texto → mídia → vídeo</Badge>
        </div>
        <span className="text-[11px] text-muted-foreground">Nada é publicado. O material volta para revisão.</span>
      </div>

      <div className="mt-3 grid gap-1.5 sm:grid-cols-3">
        {etapas.map((etapa) => {
          const estado = estados?.[etapa.chave]?.state;
          const ativa = rodando && etapaAtual === etapa.chave;
          return (
            <div key={etapa.chave} className="flex items-center gap-2 rounded-xl border bg-background/70 px-2.5 py-2">
              <span className="text-muted-foreground">{etapa.icone}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold leading-tight">{etapa.titulo}</p>
                <p className="truncate text-[10px] text-muted-foreground" title={estados?.[etapa.chave]?.detail ?? etapa.desc}>
                  {estados?.[etapa.chave]?.detail ?? etapa.desc}
                </p>
              </div>
              <span className="flex shrink-0 items-center gap-1 text-[10px] font-medium">
                {icone(estado, ativa)}
                {rotulo(estado, ativa)}
              </span>
            </div>
          );
        })}
      </div>

      {bloqueio ? (
        <p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200" role="status">
          {bloqueio} Configure a IA em Configurações → Integrações para liberar a geração.
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          className="h-11 flex-1 sm:flex-none sm:min-w-64"
          onClick={() => void executar()}
          disabled={rodando || carregando || Boolean(bloqueio) || completo}
        >
          {rodando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
          {rodando
            ? etapaAtual === "texto" ? "Escrevendo o texto…" : etapaAtual === "midia" ? "Gerando a imagem…" : "Montando o vídeo…"
            : completo
              ? "Material completo"
              : pipeline?.nextStep === "texto" && pipeline?.textoTemCopy
                ? "Melhorar o texto com IA"
                : pipeline?.nextStep === "midia"
                  ? "Gerar a imagem"
                  : pipeline?.nextStep === "video"
                    ? "Montar o vídeo"
                    : "Gerar material completo"}
        </Button>
        {erro ? (
          <Button variant="outline" className="h-11" onClick={() => void executar()} disabled={rodando}>
            Tentar novamente
          </Button>
        ) : null}
      </div>

      {erro ? (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-red-700 dark:text-red-300" role="alert">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {erro}
        </p>
      ) : null}
    </section>
  );
}
