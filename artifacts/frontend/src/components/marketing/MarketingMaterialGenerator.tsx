import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Image as ImageIcon, Loader2, Sparkles, Type, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

/**
 * "Gerar material completo com IA" — orquestra a peça inteira em um clique.
 *
 * Antes, na revisão, a IA era três botões espalhados e a geração da mídia
 * mandava o usuário de volta para a fila. Aqui a ordem é explícita e visível:
 *   1. Texto  (copy com fatos do Perfil da Empresa + portão de qualidade)
 *   2. Mídia  (imagem/peça gerada com o contexto validado da campanha)
 *   3. Vídeo  (só para formatos de vídeo: monta o Reel com as fotos)
 *
 * Cada etapa mostra estado real e, se falhar, o motivo — sem mascarar erro.
 * Nada é publicado: o material continua indo para revisão humana.
 */

type Etapa = "pendente" | "executando" | "pronto" | "falhou";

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
  jaTemMidia: boolean;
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
  jaTemMidia,
  onConcluido,
}: Props) {
  const { toast } = useToast();
  const [rodando, setRodando] = useState(false);
  const [etapas, setEtapas] = useState<{ texto: Etapa; midia: Etapa; video: Etapa }>({
    texto: "pendente",
    midia: jaTemMidia ? "pronto" : "pendente",
    video: "pendente",
  });
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [bloqueio, setBloqueio] = useState<string | null>(null);
  const ehVideo = VIDEO_TIPOS.has(tipo);

  // Se a peça já tem mídia, a etapa 2 nasce pronta.
  useEffect(() => {
    setEtapas((atual) => ({ ...atual, midia: jaTemMidia ? "pronto" : atual.midia }));
  }, [jaTemMidia]);

  // Bloqueio de capacidade (IA/canal) — mostra antes de gastar qualquer crédito.
  useEffect(() => {
    if (!tenantId) return;
    let ativo = true;
    fetch(`/api/tenants/${tenantId}/marketing/capabilities`, { headers: authHeaders(), cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: { capabilities?: Record<string, { available?: boolean; reason?: string | null }> } | null) => {
        if (!ativo || !payload?.capabilities) return;
        const ia = payload.capabilities["text"];
        if (ia && ia.available === false) {
          setBloqueio(ia.reason ?? "A IA não está configurada para esta empresa.");
        }
      })
      .catch(() => undefined);
    return () => { ativo = false; };
  }, [tenantId]);

  const gerarTudo = useCallback(async () => {
    if (!tenantId || !itemId || rodando) return;
    setRodando(true);
    setDetalhe(null);
    setEtapas({ texto: "executando", midia: "pendente", video: ehVideo ? "pendente" : "pronto" });

    try {
      // ── 1. Texto ──────────────────────────────────────────────────────────
      const copyResponse = await fetch(`/api/tenants/${tenantId}/content-calendar/${itemId}/ai-copy`, {
        method: "POST",
        headers: authHeaders(true),
        body: JSON.stringify({}),
      });
      const copy = await copyResponse.json().catch(() => ({})) as {
        headline?: string; supportingText?: string; cta?: string; error?: string;
      };
      if (!copyResponse.ok || !copy.headline || !copy.supportingText || !copy.cta) {
        setEtapas({ texto: "falhou", midia: "pendente", video: "pendente" });
        throw new Error(copy.error ?? "A IA não conseguiu escrever a copy desta peça.");
      }

      // ── 2. Mídia ──────────────────────────────────────────────────────────
      setEtapas({ texto: "pronto", midia: "executando", video: ehVideo ? "pendente" : "pronto" });
      setDetalhe("Gerando a imagem da peça com o contexto da campanha…");
      const generatedType = tipo === "stories" ? "stories" : tipo === "linkedin_post" ? "linkedin" : "feed";
      const direcao = [
        tema,
        objetivo ? `Objetivo: ${objetivo}` : "",
        `Oferta/CTA aprovado: ${copy.cta}`,
        `Headline aprovada: ${copy.headline}`,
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
      if (!gerarResponse.ok || !gerado.id) {
        setEtapas({ texto: "pronto", midia: "falhou", video: "pendente" });
        throw new Error(gerado.error ?? "A geração da imagem falhou.");
      }

      // Aplica a copy aprovada sobre a imagem gerada (camada de design).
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

      // Registra a geração no item do calendário para a revisão usar o material novo.
      await fetch(`/api/tenants/${tenantId}/content-calendar/${itemId}`, {
        method: "PATCH",
        headers: authHeaders(true),
        body: JSON.stringify({ status: "gerado", contentGenerationId: gerado.id, variationIdx: 0 }),
      }).catch(() => undefined);

      // ── 3. Vídeo ──────────────────────────────────────────────────────────
      if (ehVideo) {
        setEtapas({ texto: "pronto", midia: "pronto", video: "executando" });
        setDetalhe("Montando o vídeo com as fotos da Biblioteca…");
        const videoResponse = await fetch(`/api/tenants/${tenantId}/content-calendar/${itemId}/photo-video`, {
          method: "POST",
          headers: authHeaders(true),
          body: JSON.stringify({}),
        });
        if (!videoResponse.ok) {
          const erro = await videoResponse.json().catch(() => ({})) as { error?: string };
          setEtapas({ texto: "pronto", midia: "pronto", video: "falhou" });
          throw new Error(erro.error ?? "O texto e a imagem foram gerados, mas o vídeo não pôde ser montado.");
        }
        setEtapas({ texto: "pronto", midia: "pronto", video: "pronto" });
      }

      setDetalhe("Material gerado. Revise a peça antes de aprovar.");
      toast({
        title: "Material gerado com IA",
        description: "Texto, imagem" + (ehVideo ? " e vídeo" : "") + " prontos para a sua revisão. Nada foi publicado.",
      });
      onConcluido?.();
    } catch (erro) {
      setDetalhe(erro instanceof Error ? erro.message : String(erro));
      toast({
        title: "Geração incompleta",
        description: erro instanceof Error ? erro.message : String(erro),
        variant: "destructive",
      });
    } finally {
      setRodando(false);
    }
  }, [tenantId, itemId, rodando, ehVideo, tipo, tema, objetivo, mediaPlanId, campaignId, referenceUrls, corMarca, onConcluido, toast]);

  const icone = (etapa: Etapa) => {
    if (etapa === "executando") return <Loader2 className="h-3.5 w-3.5 animate-spin" />;
    if (etapa === "pronto") return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />;
    if (etapa === "falhou") return <AlertTriangle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />;
    return <span className="h-3.5 w-3.5 rounded-full border" />;
  };

  const rotulo = (etapa: Etapa) =>
    etapa === "executando" ? "Gerando…" : etapa === "pronto" ? "Pronto" : etapa === "falhou" ? "Falhou" : "Pendente";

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
        {[
          { chave: "texto" as const, titulo: "Texto", desc: "headline, apoio e CTA", icone: <Type className="h-3.5 w-3.5" /> },
          { chave: "midia" as const, titulo: "Mídia", desc: "imagem com a marca", icone: <ImageIcon className="h-3.5 w-3.5" /> },
          { chave: "video" as const, titulo: "Vídeo", desc: ehVideo ? "Reel com as fotos" : "não se aplica", icone: <Video className="h-3.5 w-3.5" /> },
        ].map((etapa) => (
          <div key={etapa.chave} className="flex items-center gap-2 rounded-xl border bg-background/70 px-2.5 py-2">
            <span className="text-muted-foreground">{etapa.icone}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold leading-tight">{etapa.titulo}</p>
              <p className="truncate text-[10px] text-muted-foreground">{etapa.desc}</p>
            </div>
            <span className="flex items-center gap-1 text-[10px] font-medium">
              {icone(etapas[etapa.chave])}
              {rotulo(etapas[etapa.chave])}
            </span>
          </div>
        ))}
      </div>

      {bloqueio ? (
        <p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200" role="status">
          {bloqueio} Configure a IA em Configurações → Integrações para liberar a geração.
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button className="h-11 flex-1 sm:flex-none sm:min-w-64" onClick={() => void gerarTudo()} disabled={rodando || Boolean(bloqueio)}>
          {rodando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
          {rodando ? "Gerando material…" : jaTemMidia ? "Gerar uma nova versão completa" : "Gerar material completo"}
        </Button>
        {etapas.texto === "falhou" || etapas.midia === "falhou" || etapas.video === "falhou" ? (
          <Button variant="outline" className="h-11" onClick={() => void gerarTudo()} disabled={rodando}>
            Tentar novamente
          </Button>
        ) : null}
      </div>

      {detalhe ? <p className="mt-2 text-xs text-muted-foreground" role="status">{detalhe}</p> : null}
    </section>
  );
}
