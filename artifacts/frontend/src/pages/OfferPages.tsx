import { DIALOG_AMPLO_STYLE } from "@/lib/dialogLayout";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  FileText,
  Globe2,
  History,
  Image as ImageIcon,
  Link2,
  Loader2,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
  Upload,
} from "lucide-react";

type PageType = "pacote_completo" | "captacao_interesse";
type SourceType = "pacote" | "campanha" | "manual";

interface DailyRate { label: string; price: string; note?: string }
interface OfferData {
  title: string;
  subtitle?: string;
  description?: string;
  startDate?: string | null;
  endDate?: string | null;
  price?: string | null;
  dailyRates?: DailyRate[];
  inclusions?: string[];
  conditions?: string[];
  mediaAssetIds?: string[];
  ctaLabel?: string;
  ctaDestination?: string | null;
  notes?: string;
  reference?: string;
  documents?: Array<{ name: string; importedAt: string; fields: string[] }>;
}

interface MediaOption { id: string; url: string; title: string; approved: boolean }
interface BrandContext {
  identityState: "approved" | "neutral" | "missing" | "suggested";
  brandKitId: string | null;
  logoAssetId: string | null;
  logoUrl: string | null;
  logoBackdrop?: string | null;
  palette: string[];
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  typography: { headline: string; body: string; notes?: string };
  toneOfVoice: string[];
  companyName: string;
  segment: string | null;
  site: string | null;
  location?: { city: string | null; state: string | null; address: string | null };
  contact: { whatsapp?: string | null; phone?: string | null; email?: string | null; label?: string | null };
  suggestions: { palette: string[]; createdAt: string | null; state: "suggested" | "approved" };
  approvedMedia: MediaOption[];
  availableMedia: MediaOption[];
  pending: Array<{ field: string; label: string; severity: "blocker" | "warning" }>;
}

interface OfferSource { type: "pacote" | "campanha"; id: string; name: string; summary: string; updatedAt: string | null; active: boolean }

interface ContextPayload {
  brand: BrandContext;
  sources: OfferSource[];
  permissions: { canEdit: boolean; canPublish: boolean };
}

interface PageSummary {
  id: string;
  name: string;
  slug: string;
  status: "draft" | "published" | "archived";
  pageType: PageType;
  sourceType: SourceType;
  sourceId: string | null;
  publicPath: string;
  updatedAt: string | null;
  draftNumber: number | null;
  draftState: string | null;
  publishedNumber: number | null;
  blockers: Array<{ code: string; message: string }>;
  warnings: Array<{ code: string; message: string }>;
  offer: OfferData;
}

interface ValidationIssue { code: string; field?: string; message: string }
interface Validation {
  ok: boolean;
  blockers: ValidationIssue[];
  warnings: ValidationIssue[];
  checks: {
    essential: { ok: boolean; missing: string[] };
    contrast: { ok: boolean; ratio: number; foreground: string; background: string };
    mobile: { ok: boolean; issues: string[] };
    cta: { ok: boolean; destination: string | null; issues: string[] };
    brand: { state: string; ok: boolean; issues: string[] };
  };
}

interface RevisionSummary {
  id: string;
  revisionNumber: number;
  kind: "preview" | "published";
  state: string;
  validation: Validation | null;
  approvedAt: string | null;
  publishedAt: string | null;
  createdAt: string | null;
}

interface Revision extends RevisionSummary {
  html: string;
  config: {
    pageType: PageType;
    offer: OfferData;
    manualFields: string[];
    cta: { label: string; destination: string; channel: string; reference: string };
  };
}

interface PendingField { field: string; label: string; severity: "blocker" | "warning"; source: string; detail?: string }

interface PageDetail {
  page: PageSummary & { fieldSources: Record<string, string>; draftRevisionId: string | null; publishedRevisionId: string | null; publishedAt: string | null };
  brand: BrandContext;
  revisions: RevisionSummary[];
  draftRevision: Revision | null;
  pending: PendingField[];
  permissions: { canEdit: boolean; canPublish: boolean };
}

interface DiffRow {
  field: string;
  label: string;
  before: string | null;
  after: string | null;
  kind: "brand" | "offer" | "manual" | "cta";
  preservedManual: boolean;
}

function useApi(token: string | null) {
  return useMemo(() => async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
    const isForm = typeof FormData !== "undefined" && init.body instanceof FormData;
    const headers: Record<string, string> = {
      ...(isForm ? {} : { "Content-Type": "application/json" }),
      ...(init.headers as Record<string, string> | undefined),
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(path, { credentials: "include", ...init, headers });
    const contentType = response.headers.get("content-type") ?? "";
    const body = contentType.includes("application/json")
      ? await response.json().catch(() => ({}))
      : await response.text().catch(() => "");
    if (!response.ok) {
      const message = typeof body === "object" && body && "error" in body
        ? String((body as { error?: string }).error ?? `HTTP ${response.status}`)
        : `HTTP ${response.status}`;
      const error = new Error(message) as Error & { body?: unknown; status?: number };
      error.body = body;
      error.status = response.status;
      throw error;
    }
    return body as T;
  }, [token]);
}

function splitLines(value: string): string[] {
  return value.split(/\n/).map((line) => line.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
}

function toLines(values: string[] | undefined): string {
  return (values ?? []).join("\n");
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function stateLabel(state: string): string {
  const labels: Record<string, string> = {
    draft: "Rascunho",
    approved: "Aprovada",
    published: "Publicada",
    superseded: "Substituída",
    restored: "Restaurada",
  };
  return labels[state] ?? state;
}

export default function OfferPages() {
  const { user, token, isEffectiveAdmin } = useAuth();
  const tenantId = (user as { tenantId?: string } | null)?.tenantId ?? "";
  const api = useApi(token);
  const { toast } = useToast();

  const [context, setContext] = useState<ContextPayload | null>(null);
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<PageDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const autoCreateRef = useRef(false);

  async function loadList() {
    if (!tenantId) return;
    setLoading(true);
    try {
      const [ctx, list] = await Promise.all([
        api<ContextPayload>(`/api/tenants/${tenantId}/offer-pages/context`),
        api<{ pages: PageSummary[] }>(`/api/tenants/${tenantId}/offer-pages`),
      ]);
      setContext(ctx);
      setPages(list.pages);
      setSelectedId((current) => current ?? list.pages[0]?.id ?? null);
    } catch (error) {
      toast({
        title: "Não foi possível carregar as páginas",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  async function loadDetail(pageId: string) {
    if (!tenantId) return;
    setDetailLoading(true);
    try {
      const data = await api<PageDetail>(`/api/tenants/${tenantId}/offer-pages/${pageId}`);
      setDetail(data);
    } catch (error) {
      toast({ title: "Erro ao abrir a página", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, tenantId]);

  async function refresh() {
    await loadList();
    if (selectedId) await loadDetail(selectedId);
  }

  useEffect(() => {
    if (autoCreateRef.current || !tenantId || !context || loading) return;
    const params = new URLSearchParams(window.location.search);
    const pacoteId = params.get("pacoteId");
    if (!pacoteId) return;
    autoCreateRef.current = true;
    void (async () => {
      try {
        const created = await api<{ page: PageSummary }>(`/api/tenants/${tenantId}/offer-pages`, {
          method: "POST",
          body: JSON.stringify({ sourceType: "pacote", sourceId: pacoteId }),
        });
        window.history.replaceState({}, "", "/paginas");
        await loadList();
        setSelectedId(created.page.id);
        toast({ title: "Página criada a partir do pacote" });
      } catch (error) {
        toast({ title: "Não foi possível criar a página", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context, tenantId, loading]);

  const selected = pages.find((page) => page.id === selectedId) ?? null;

  if (!tenantId) {
    return <div className="p-6 text-sm text-muted-foreground">Selecione um tenant para gerenciar páginas de oferta.</div>;
  }

  return (
    <div className="vendor-page-canvas mx-auto w-full max-w-[1500px] space-y-5 px-3 py-4 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Globe2 className="h-5 w-5 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight">Páginas de oferta</h1>
            <Badge variant="outline" className="text-[10px] uppercase tracking-wide">Marca do tenant</Badge>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Gere uma prévia com a identidade aprovada, os dados comerciais cadastrados e o canal oficial de atendimento. A publicação só acontece após a sua aprovação.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href="/configuracoes?tab=marketing"><Palette className="mr-2 h-4 w-4" />Kit da marca</Link>
          </Button>
          <Button onClick={() => setNewOpen(true)}><Plus className="mr-2 h-4 w-4" />Nova página</Button>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-sm">
                <span>Páginas</span>
                <Badge variant="secondary">{pages.length}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {loading && pages.length === 0 ? (
                <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Carregando…</div>
              ) : pages.length === 0 ? (
                <div className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground">
                  Nenhuma página ainda. Comece por um pacote ou campanha para reaproveitar os dados já cadastrados.
                </div>
              ) : pages.map((page) => (
                <button
                  key={page.id}
                  type="button"
                  onClick={() => setSelectedId(page.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${selectedId === page.id ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-2 text-sm font-semibold">{page.name}</span>
                    <Badge variant={page.status === "published" ? "default" : "outline"} className="shrink-0 text-[10px]">
                      {page.status === "published" ? "Publicada" : "Rascunho"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">{page.publicPath}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <Badge variant="secondary" className="text-[10px]">{page.pageType === "captacao_interesse" ? "Captação" : "Pacote completo"}</Badge>
                    {page.blockers.length > 0 && <Badge variant="destructive" className="text-[10px]">{page.blockers.length} pendência(s)</Badge>}
                    {page.draftNumber ? <span className="text-muted-foreground">prévia #{page.draftNumber}</span> : null}
                    {page.publishedNumber ? <span className="text-muted-foreground">· publicada #{page.publishedNumber}</span> : null}
                  </div>
                </button>
              ))}
            </CardContent>
          </Card>

          {context ? (
            <Card>
              <CardContent className="space-y-2 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Marca do tenant</span>
                  <Badge variant={context.brand.identityState === "approved" ? "default" : "outline"} className="text-[10px]">
                    {context.brand.identityState === "approved" ? "Aprovada" : "Neutra"}
                  </Badge>
                </div>
                <p className="text-muted-foreground">{context.brand.companyName}</p>
                <div className="flex gap-1">
                  {context.brand.palette.slice(0, 5).map((color) => (
                    <span key={color} className="h-4 w-4 rounded-full border" style={{ background: color }} title={color} />
                  ))}
                </div>
                <p className="text-muted-foreground">
                  {context.brand.contact.whatsapp ? `WhatsApp oficial: ${context.brand.contact.whatsapp}` : "WhatsApp oficial não cadastrado"}
                </p>
              </CardContent>
            </Card>
          ) : null}
        </aside>

        <main className="min-w-0">
          {detailLoading && !detail ? (
            <Card><CardContent className="flex items-center gap-2 p-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Abrindo página…</CardContent></Card>
          ) : detail && context ? (
            <Studio
              tenantId={tenantId}
              api={api}
              detail={detail}
              context={context}
              canPublish={isEffectiveAdmin && detail.permissions.canPublish}
              onRefresh={refresh}
              onNew={() => setNewOpen(true)}
            />
          ) : (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-3 p-12 text-center">
                <Globe2 className="h-10 w-10 text-muted-foreground/40" />
                <div>
                  <p className="font-semibold">Crie sua primeira página de oferta</p>
                  <p className="text-sm text-muted-foreground">Escolha um pacote ou campanha; a marca e o contato entram automaticamente.</p>
                </div>
                <Button onClick={() => setNewOpen(true)}><Plus className="mr-2 h-4 w-4" />Nova página</Button>
              </CardContent>
            </Card>
          )}
        </main>
      </div>

      <NewPageDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        tenantId={tenantId}
        api={api}
        sources={context?.sources ?? []}
        defaultType={context?.brand.identityState === "approved" ? "pacote_completo" : "captacao_interesse"}
        onCreated={async (pageId) => {
          setNewOpen(false);
          await loadList();
          setSelectedId(pageId);
        }}
      />
    </div>
  );
}

function Studio(input: {
  tenantId: string;
  api: ReturnType<typeof useApi>;
  detail: PageDetail;
  context: ContextPayload;
  canPublish: boolean;
  onRefresh: () => Promise<void>;
  onNew: () => void;
}) {
  const { tenantId, api, detail, context, canPublish, onRefresh } = input;
  const { toast } = useToast();
  const [tab, setTab] = useState<"editor" | "preview" | "history">("editor");
  const [offer, setOffer] = useState<OfferData>(detail.page.offer);
  const [name, setName] = useState(detail.page.name);
  const [pageType, setPageType] = useState<PageType>(detail.page.pageType);
  const [busy, setBusy] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState(detail.draftRevision?.html ?? "");
  const [device, setDevice] = useState<"mobile" | "tablet" | "desktop">("desktop");
  const [brandOpen, setBrandOpen] = useState(false);
  const [docOpen, setDocOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [diff, setDiff] = useState<{ from: RevisionSummary; to: RevisionSummary; diffs: DiffRow[]; preserved?: DiffRow[] } | null>(null);
  const [useAI, setUseAI] = useState(true);

  useEffect(() => {
    setOffer(detail.page.offer);
    setName(detail.page.name);
    setPageType(detail.page.pageType);
    setPreviewHtml(detail.draftRevision?.html ?? "");
  }, [detail.page.id, detail.page.updatedAt, detail.draftRevision?.id, detail.page.offer, detail.page.name, detail.page.pageType]);

  const manualFields = detail.draftRevision?.config.manualFields ?? [];
  const pendingBlockers = detail.pending.filter((item) => item.severity === "blocker");
  const validation = detail.draftRevision?.validation ?? null;
  const published = detail.revisions.find((rev) => rev.id === detail.page.publishedRevisionId) ?? null;
  const hasDraft = Boolean(detail.draftRevision);

  const deviceWidth = device === "mobile" ? 390 : device === "tablet" ? 768 : 1280;

  async function run(action: string, fn: () => Promise<void>) {
    setBusy(action);
    try {
      await fn();
    } catch (error) {
      const body = (error as { body?: unknown }).body;
      const message = error instanceof Error ? error.message : "Erro inesperado";
      const validationErrors = body && typeof body === "object" && "validation" in body
        ? (body as { validation?: Validation }).validation
        : null;
      toast({
        title: message,
        description: validationErrors?.blockers?.map((item) => item.message).slice(0, 3).join(" · "),
        variant: "destructive",
      });
    } finally {
      setBusy(null);
    }
  }

  async function saveDraft() {
    await run("save", async () => {
      await api(`/api/tenants/${tenantId}/offer-pages/${detail.page.id}/draft`, {
        method: "PATCH",
        body: JSON.stringify({ name, pageType, offer }),
      });
      toast({ title: "Rascunho salvo" });
      await onRefresh();
    });
  }

  async function generate() {
    await run("generate", async () => {
      const response = await api<{ revision: Revision; pending: PendingField[]; cta: { label: string; destination: string } }>(
        `/api/tenants/${tenantId}/offer-pages/${detail.page.id}/generate`,
        { method: "POST", body: JSON.stringify({ pageType, offer, useAI }) },
      );
      setPreviewHtml(response.revision.html);
      setTab("preview");
      toast({
        title: "Prévia gerada",
        description: response.revision.validation?.ok
          ? "Sem pendências impeditivas. Revise e aprove."
          : `${response.revision.validation?.blockers.length ?? 0} pendência(s) impeditiva(s) para publicar.`,
      });
      await onRefresh();
    });
  }

  async function reapply() {
    await run("reapply", async () => {
      const response = await api<{ revision: Revision; changes: DiffRow[]; preserved: DiffRow[] }>(
        `/api/tenants/${tenantId}/offer-pages/${detail.page.id}/reapply`,
        { method: "POST", body: JSON.stringify({}) },
      );
      setPreviewHtml(response.revision.html);
      setTab("preview");
      setDiff({ from: detail.draftRevision ?? ({} as RevisionSummary), to: response.revision, diffs: response.changes, preserved: response.preserved });
      setDiffOpen(true);
      toast({ title: "Marca e dados reaplicados", description: `${response.changes.length} alteração(ões), ${response.preserved.length} ajuste(s) manual(is) preservado(s).` });
      await onRefresh();
    });
  }

  async function approve(revisionId: string) {
    await run("approve", async () => {
      await api(`/api/tenants/${tenantId}/offer-pages/${detail.page.id}/revisions/${revisionId}/approve`, { method: "POST" });
      toast({ title: "Prévia aprovada", description: "Agora a publicação pode ser feita pelo administrador." });
      await onRefresh();
    });
  }

  async function publish(revisionId: string) {
    await run("publish", async () => {
      const response = await api<{ publicUrl: string }>(`/api/tenants/${tenantId}/offer-pages/${detail.page.id}/publish`, {
        method: "POST",
        body: JSON.stringify({ revisionId }),
      });
      toast({ title: "Página publicada", description: response.publicUrl });
      await onRefresh();
    });
  }

  async function compareWithPublished() {
    await run("diff", async () => {
      if (!published || !detail.page.draftRevisionId) throw new Error("É preciso ter prévia e versão publicada para comparar.");
      const response = await api<{ from: RevisionSummary; to: RevisionSummary; diffs: DiffRow[] }>(
        `/api/tenants/${tenantId}/offer-pages/${detail.page.id}/diff?from=${published.id}&to=${detail.page.draftRevisionId}`,
      );
      setDiff(response);
      setDiffOpen(true);
    });
  }

  async function restoreRevision(revisionId: string) {
    await run("restore", async () => {
      const response = await api<{ revision: Revision }>(`/api/tenants/${tenantId}/offer-pages/${detail.page.id}/revisions/${revisionId}/restore`, { method: "POST" });
      setPreviewHtml(response.revision.html);
      setTab("preview");
      toast({ title: "Versão restaurada como nova prévia", description: "Aprove novamente para publicar." });
      await onRefresh();
    });
  }

  async function viewRevision(revisionId: string) {
    await run("view", async () => {
      const response = await api<{ revision: Revision }>(`/api/tenants/${tenantId}/offer-pages/${detail.page.id}/revisions/${revisionId}`);
      setPreviewHtml(response.revision.html);
      setTab("preview");
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-lg font-semibold">{detail.page.name}</h2>
              <Badge variant={detail.page.status === "published" ? "default" : "outline"}>
                {detail.page.status === "published" ? "Publicada" : "Rascunho"}
              </Badge>
              <Badge variant="secondary">{pageType === "captacao_interesse" ? "Captação de interesse" : "Pacote completo"}</Badge>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="font-mono">{detail.page.publicPath}</span>
              {detail.page.sourceType !== "manual" ? <span>origem: {detail.page.sourceType}</span> : null}
              <span>atualizado {formatDate(detail.page.updatedAt)}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {detail.page.status === "published" ? (
              <Button variant="outline" asChild>
                <a href={detail.page.publicPath} target="_blank" rel="noreferrer"><Link2 className="mr-2 h-4 w-4" />Abrir publicada</a>
              </Button>
            ) : null}
            <Button variant="outline" onClick={() => setBrandOpen(true)}><Palette className="mr-2 h-4 w-4" />Marca</Button>
            <Button variant="outline" onClick={() => setDocOpen(true)}><FileText className="mr-2 h-4 w-4" />Conferir documento</Button>
            <Button variant="outline" disabled={busy !== null || !hasDraft} onClick={() => void reapply()}>
              {busy === "reapply" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}Reaplicar marca e dados
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-1 rounded-xl border bg-muted/40 p-1">
        {([
          ["editor", "Editor", Sparkles],
          ["preview", "Prévia", Eye],
          ["history", "Revisões", History],
        ] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition ${tab === key ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            <Icon className="h-4 w-4" />{label}
            {key === "editor" && pendingBlockers.length > 0 ? <Badge variant="destructive" className="text-[10px]">{pendingBlockers.length}</Badge> : null}
          </button>
        ))}
      </div>

      {tab === "editor" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Página</CardTitle></CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label>Nome interno</Label>
                  <Input value={name} onChange={(event) => setName(event.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Tipo de página</Label>
                  <select value={pageType} onChange={(event) => setPageType(event.target.value as PageType)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                    <option value="pacote_completo">Pacote completo (exige dados essenciais)</option>
                    <option value="captacao_interesse">Captação de interesse (consulta)</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Texto do botão (CTA)</Label>
                  <Input value={offer.ctaLabel ?? ""} placeholder="Garantir minha reserva" onChange={(event) => setOffer((current) => ({ ...current, ctaLabel: event.target.value }))} />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-sm">
                  <span>Oferta</span>
                  {detail.page.sourceType !== "manual" ? <Badge variant="outline" className="text-[10px]">Importada de {detail.page.sourceType}</Badge> : null}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label>Título <span className="text-destructive">*</span></Label>
                  <Input value={offer.title} onChange={(event) => setOffer((current) => ({ ...current, title: event.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Subtítulo</Label>
                  <Input value={offer.subtitle ?? ""} onChange={(event) => setOffer((current) => ({ ...current, subtitle: event.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Descrição</Label>
                  <Textarea rows={3} value={offer.description ?? ""} onChange={(event) => setOffer((current) => ({ ...current, description: event.target.value }))} />
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Início</Label>
                    <Input type="date" value={(offer.startDate ?? "").slice(0, 10)} onChange={(event) => setOffer((current) => ({ ...current, startDate: event.target.value || null }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Fim</Label>
                    <Input type="date" value={(offer.endDate ?? "").slice(0, 10)} onChange={(event) => setOffer((current) => ({ ...current, endDate: event.target.value || null }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Valor do pacote</Label>
                    <Input value={offer.price ?? ""} placeholder="R$ 1.890,00" onChange={(event) => setOffer((current) => ({ ...current, price: event.target.value }))} />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Inclusões (uma por linha)</Label>
                    <Textarea rows={5} value={toLines(offer.inclusions)} onChange={(event) => setOffer((current) => ({ ...current, inclusions: splitLines(event.target.value) }))} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Condições (uma por linha)</Label>
                    <Textarea rows={5} value={toLines(offer.conditions)} onChange={(event) => setOffer((current) => ({ ...current, conditions: splitLines(event.target.value) }))} />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Diárias</Label>
                    <Button type="button" size="sm" variant="outline" onClick={() => setOffer((current) => ({ ...current, dailyRates: [...(current.dailyRates ?? []), { label: "", price: "" }] }))}>
                      <Plus className="mr-1 h-3.5 w-3.5" />Adicionar
                    </Button>
                  </div>
                  {(offer.dailyRates ?? []).map((rate, index) => (
                    <div key={index} className="grid gap-2 sm:grid-cols-[1fr_160px_32px]">
                      <Input placeholder="Adulto / fim de semana" value={rate.label} onChange={(event) => setOffer((current) => ({
                        ...current,
                        dailyRates: (current.dailyRates ?? []).map((item, itemIndex) => itemIndex === index ? { ...item, label: event.target.value } : item),
                      }))} />
                      <Input placeholder="R$ 450,00" value={rate.price} onChange={(event) => setOffer((current) => ({
                        ...current,
                        dailyRates: (current.dailyRates ?? []).map((item, itemIndex) => itemIndex === index ? { ...item, price: event.target.value } : item),
                      }))} />
                      <Button size="icon" variant="ghost" onClick={() => setOffer((current) => ({ ...current, dailyRates: (current.dailyRates ?? []).filter((_, itemIndex) => itemIndex !== index) }))}>×</Button>
                    </div>
                  ))}
                </div>
                <div className="rounded-lg border bg-muted/30 p-3 text-xs">
                  <p className="font-medium">Contato oficial (somente leitura)</p>
                  <p className="text-muted-foreground">
                    {context.brand.contact.whatsapp ? `WhatsApp ${context.brand.contact.whatsapp}` : "WhatsApp não cadastrado"}
                    {context.brand.contact.email ? ` · ${context.brand.contact.email}` : ""}
                  </p>
                  <p className="mt-1 text-muted-foreground">O CTA usa esse canal e inclui a referência da oferta. Para trocar, atualize o cadastro do tenant.</p>
                </div>
                {manualFields.length > 0 ? (
                  <p className="text-xs text-amber-700">Ajustes manuais preservados: {manualFields.join(", ")}</p>
                ) : null}
              </CardContent>
            </Card>

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" disabled={busy !== null} onClick={() => void saveDraft()}>
                {busy === "save" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}Salvar rascunho
              </Button>
              <Button disabled={busy !== null} onClick={() => void generate()}>
                {busy === "generate" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}Gerar prévia
              </Button>
              <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={useAI} onChange={(event) => setUseAI(event.target.checked)} />
                Adaptar redação com IA
              </label>
            </div>
          </div>

          <div className="space-y-4">
            <PendingPanel pending={detail.pending} validation={validation} />
            <BrandPanel brand={context.brand} onOpen={() => setBrandOpen(true)} />
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Publicação</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-xs">
                {hasDraft ? (
                  <>
                    <p>Prévia #{detail.draftRevision?.revisionNumber} · {stateLabel(detail.draftRevision?.state ?? "draft")}</p>
                    <p className="text-muted-foreground">
                      {validation?.ok ? "Validação concluída sem blockers." : `${validation?.blockers.length ?? 0} blocker(s) impedem a publicação.`}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button size="sm" variant="outline" disabled={busy !== null || detail.draftRevision?.state === "approved"} onClick={() => void approve(detail.draftRevision!.id)}>
                        <ShieldCheck className="mr-1 h-3.5 w-3.5" />Aprovar prévia
                      </Button>
                      <Button size="sm" disabled={!canPublish || busy !== null || detail.draftRevision?.state !== "approved"} onClick={() => void publish(detail.draftRevision!.id)}>
                        <Globe2 className="mr-1 h-3.5 w-3.5" />Publicar
                      </Button>
                    </div>
                    {!canPublish ? <p className="text-muted-foreground">A publicação exige o administrador do tenant.</p> : null}
                    {published ? (
                      <Button size="sm" variant="ghost" className="w-full" onClick={() => void compareWithPublished()}>
                        Comparar prévia com publicada
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <p className="text-muted-foreground">Gere a primeira prévia para validar e publicar.</p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "preview" ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <Card className="overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm">Prévia responsiva</CardTitle>
              <div className="flex gap-1 rounded-lg border p-0.5">
                {([
                  ["mobile", Smartphone, "390px"],
                  ["tablet", Tablet, "768px"],
                  ["desktop", Monitor, "1280px"],
                ] as const).map(([key, Icon, label]) => (
                  <button key={key} type="button" title={label} onClick={() => setDevice(key)} className={`rounded-md p-1.5 ${device === key ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>
                    <Icon className="h-4 w-4" />
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="bg-muted/40 p-3">
              {previewHtml ? (
                <div className="mx-auto w-full overflow-auto rounded-xl border bg-white shadow-sm" style={{ maxWidth: deviceWidth }}>
                  <iframe title="Prévia da página de oferta" srcDoc={previewHtml} sandbox="allow-same-origin allow-popups" className="h-[70vh] min-h-[520px] w-full border-0" />
                </div>
              ) : (
                <div className="flex h-[420px] flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
                  <Eye className="h-8 w-8 opacity-40" />
                  Gere uma prévia para visualizar a página.
                </div>
              )}
            </CardContent>
          </Card>
          <div className="space-y-4">
            <ValidationPanel validation={validation} />
            <PendingPanel pending={detail.pending} validation={validation} />
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Ações</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <Button className="w-full" variant="outline" disabled={busy !== null || !hasDraft} onClick={() => void reapply()}>
                  <RefreshCw className="mr-2 h-4 w-4" />Reaplicar marca e dados
                </Button>
                {detail.draftRevision && detail.draftRevision.state !== "approved" ? (
                  <Button className="w-full" variant="outline" disabled={busy !== null} onClick={() => void approve(detail.draftRevision!.id)}>
                    <ShieldCheck className="mr-2 h-4 w-4" />Aprovar esta prévia
                  </Button>
                ) : null}
                {detail.draftRevision?.state === "approved" ? (
                  <Button className="w-full" disabled={!canPublish || busy !== null} onClick={() => void publish(detail.draftRevision!.id)}>
                    <Globe2 className="mr-2 h-4 w-4" />Publicar no endereço público
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "history" ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm">Histórico de revisões</CardTitle>
            <Button size="sm" variant="ghost" disabled={!published || !detail.page.draftRevisionId} onClick={() => void compareWithPublished()}>
              Comparar com publicada
            </Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {detail.revisions.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma revisão registrada.</p> : detail.revisions.map((revision) => (
              <div key={revision.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">#{revision.revisionNumber}</span>
                    <Badge variant={revision.kind === "published" ? "default" : "outline"} className="text-[10px]">
                      {revision.kind === "published" ? "Publicação" : "Prévia"}
                    </Badge>
                    <Badge variant="secondary" className="text-[10px]">{stateLabel(revision.state)}</Badge>
                    {revision.id === detail.page.draftRevisionId ? <Badge variant="outline" className="text-[10px]">atual</Badge> : null}
                    {revision.validation?.ok === false ? <Badge variant="destructive" className="text-[10px]">{revision.validation.blockers.length} blocker(s)</Badge> : null}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatDate(revision.createdAt)}
                    {revision.approvedAt ? ` · aprovada ${formatDate(revision.approvedAt)}` : ""}
                    {revision.publishedAt ? ` · publicada ${formatDate(revision.publishedAt)}` : ""}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void viewRevision(revision.id)}><Eye className="mr-1 h-3.5 w-3.5" />Ver</Button>
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void restoreRevision(revision.id)}><History className="mr-1 h-3.5 w-3.5" />Restaurar</Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <BrandDialog
        open={brandOpen}
        onOpenChange={setBrandOpen}
        tenantId={tenantId}
        api={api}
        brand={context.brand}
        canApprove={canPublish}
        onSaved={onRefresh}
      />
      <DocumentDialog
        open={docOpen}
        onOpenChange={setDocOpen}
        tenantId={tenantId}
        api={api}
        pageId={detail.page.id}
        onApplied={onRefresh}
      />
      <DiffDialog open={diffOpen} onOpenChange={setDiffOpen} diff={diff} />
    </div>
  );
}

function PendingPanel(input: { pending: PendingField[]; validation: Validation | null }) {
  const blockers = input.pending.filter((item) => item.severity === "blocker");
  const warnings = input.pending.filter((item) => item.severity === "warning");
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <AlertTriangle className={`h-4 w-4 ${blockers.length ? "text-destructive" : "text-amber-600"}`} />
          Pendências
          {blockers.length ? <Badge variant="destructive" className="text-[10px]">{blockers.length}</Badge> : <Badge variant="secondary" className="text-[10px]">0</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-xs">
        {input.pending.length === 0 ? (
          <p className="flex items-center gap-1.5 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />Nenhuma pendência encontrada.</p>
        ) : null}
        {[...blockers, ...warnings].map((item) => (
          <div key={`${item.field}-${item.severity}`} className="rounded-lg border p-2">
            <div className="flex items-start gap-1.5">
              <Badge variant={item.severity === "blocker" ? "destructive" : "outline"} className="mt-0.5 shrink-0 text-[9px]">
                {item.severity === "blocker" ? "impede" : "atenção"}
              </Badge>
              <div>
                <p className="font-medium">{item.label}</p>
                <p className="text-muted-foreground">fonte: {item.source}</p>
                {item.detail ? <p className="text-muted-foreground">{item.detail}</p> : null}
              </div>
            </div>
          </div>
        ))}
        {input.validation?.blockers.length ? (
          <p className="text-muted-foreground">Validação do servidor: {input.validation.blockers.map((item) => item.message).join(" · ")}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ValidationPanel(input: { validation: Validation | null }) {
  if (!input.validation) {
    return (
      <Card><CardContent className="p-4 text-xs text-muted-foreground">A validação aparece depois da primeira prévia.</CardContent></Card>
    );
  }
  const checks = [
    ["Dados essenciais", input.validation.checks.essential.ok],
    ["Contraste", input.validation.checks.contrast.ok],
    ["Celular", input.validation.checks.mobile.ok],
    ["Destino do CTA", input.validation.checks.cta.ok],
    ["Marca", input.validation.checks.brand.ok],
  ] as const;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Validação</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-xs">
        {checks.map(([label, ok]) => (
          <div key={label} className="flex items-center justify-between gap-2">
            <span>{label}</span>
            <Badge variant={ok ? "secondary" : "destructive"} className="text-[10px]">{ok ? "OK" : "Falha"}</Badge>
          </div>
        ))}
        <Separator />
        <p className="text-muted-foreground">Contraste do botão: {input.validation.checks.contrast.ratio}:1</p>
        {input.validation.checks.cta.destination ? <p className="break-all text-muted-foreground">CTA: {input.validation.checks.cta.destination}</p> : null}
        {input.validation.warnings.length ? (
          <p className="text-amber-700">{input.validation.warnings.map((item) => item.message).join(" · ")}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function BrandPanel(input: { brand: BrandContext; onOpen: () => void }) {
  const brand = input.brand;
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Identidade aplicada</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Estado</span>
          <Badge variant={brand.identityState === "approved" ? "default" : "outline"}>
            {brand.identityState === "approved" ? "Aprovada" : brand.identityState === "suggested" ? "Sugestão pendente" : "Neutra"}
          </Badge>
        </div>
        <div className="flex items-center gap-1">
          {brand.palette.slice(0, 6).map((color) => <span key={color} className="h-4 w-4 rounded-full border" style={{ background: color }} title={color} />)}
        </div>
        <p className="text-muted-foreground">{brand.typography.headline} · {brand.typography.body}</p>
        <p className="text-muted-foreground">{brand.toneOfVoice.slice(0, 3).join(", ") || "Tom de voz não aprovado"}</p>
        <p className="text-muted-foreground">{brand.approvedMedia.length} foto(s) aprovada(s)</p>
        <Button size="sm" variant="outline" className="w-full" onClick={input.onOpen}><Upload className="mr-1 h-3.5 w-3.5" />Importar / aprovar marca</Button>
      </CardContent>
    </Card>
  );
}

function BrandDialog(input: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  api: ReturnType<typeof useApi>;
  brand: BrandContext;
  canApprove: boolean;
  onSaved: () => Promise<void>;
}) {
  const { open, onOpenChange, tenantId, api, brand, canApprove, onSaved } = input;
  const { toast } = useToast();
  const [logoAssetId, setLogoAssetId] = useState(brand.logoAssetId ?? "");
  const [logoBackdrop, setLogoBackdrop] = useState(brand.logoBackdrop ?? "");
  const [palette, setPalette] = useState<string[]>(brand.suggestions.palette.length ? brand.suggestions.palette : brand.palette.length ? brand.palette : ["#0E7490"]);
  const [headline, setHeadline] = useState(brand.typography.headline);
  const [body, setBody] = useState(brand.typography.body);
  const [tone, setTone] = useState(brand.toneOfVoice.join("; "));
  const [mediaIds, setMediaIds] = useState<string[]>(brand.approvedMedia.map((item) => item.id));
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLogoAssetId(brand.logoAssetId ?? "");
    setLogoBackdrop(brand.logoBackdrop ?? "");
    setPalette(brand.suggestions.palette.length ? brand.suggestions.palette : brand.palette.length ? brand.palette : ["#0E7490"]);
    setHeadline(brand.typography.headline);
    setBody(brand.typography.body);
    setTone(brand.toneOfVoice.join("; "));
    setMediaIds(brand.approvedMedia.map((item) => item.id));
  }, [open, brand]);

  async function extract() {
    if (!logoAssetId) {
      toast({ title: "Selecione um logo da biblioteca", variant: "destructive" });
      return;
    }
    setBusy("extract");
    try {
      const response = await api<{ palette: string[] }>(`/api/tenants/${tenantId}/offer-pages/brand/extract`, {
        method: "POST",
        body: JSON.stringify({ logoAssetId }),
      });
      setPalette(response.palette);
      toast({ title: "Cores extraídas", description: "Ainda são uma sugestão até você aprovar a identidade." });
    } catch (error) {
      toast({ title: "Não foi possível extrair as cores", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  async function approve() {
    setBusy("approve");
    try {
      await api(`/api/tenants/${tenantId}/offer-pages/brand/approve`, {
        method: "POST",
        body: JSON.stringify({
          logoAssetId: logoAssetId || null,
          logoBackdrop: logoBackdrop || null,
          palette,
          typography: { headline, body },
          toneOfVoice: tone.split(/[;\n]/).map((item) => item.trim()).filter(Boolean),
          mediaAssetIds: mediaIds,
        }),
      });
      toast({ title: "Identidade aprovada", description: "A paleta e as fotos passam a ser aplicadas nas próximas prévias." });
      onOpenChange(false);
      await onSaved();
    } catch (error) {
      toast({ title: "Não foi possível aprovar a marca", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Identidade da marca</DialogTitle>
          <DialogDescription>Reaproveite o logo e as fotos já autorizados no tenant. Cores extraídas do logo ficam como sugestão até a aprovação do administrador.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <p className="rounded-lg bg-muted/50 p-2 text-xs text-muted-foreground">
            Precisa de um material novo? <Link href="/configuracoes?tab=marketing" className="font-medium text-primary underline">Envie no Kit da Marca</Link> e volte para aprovar aqui.
          </p>
          <div className="space-y-1.5">
            <Label>Fundo do logo (opcional)</Label>
            <div className="flex items-center gap-2">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(logoBackdrop) ? logoBackdrop : "#1A2E40"} onChange={(event) => setLogoBackdrop(event.target.value.toUpperCase())} className="h-9 w-12 cursor-pointer rounded border bg-transparent p-0.5" />
              <Input className="h-9 max-w-[9rem] font-mono text-xs" value={logoBackdrop} placeholder="Automático" onChange={(event) => setLogoBackdrop(event.target.value.toUpperCase())} />
              <Button type="button" size="sm" variant="ghost" onClick={() => setLogoBackdrop("")}>Limpar</Button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Logo da biblioteca</Label>
            <select value={logoAssetId} onChange={(event) => setLogoAssetId(event.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
              <option value="">Sem logo (usar nome da empresa)</option>
              {brand.availableMedia.map((asset) => <option key={asset.id} value={asset.id}>{asset.title}{asset.approved ? " · aprovada" : ""}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Button type="button" variant="outline" disabled={busy !== null || !logoAssetId} onClick={() => void extract()}>
              {busy === "extract" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImageIcon className="mr-2 h-4 w-4" />}Extrair cores do logo
            </Button>
            <p className="text-xs text-muted-foreground">As cores entram como sugestão; nada é aplicado antes de aprovar.</p>
          </div>
          <div className="space-y-2">
            <Label>Paleta aprovada</Label>
            <div className="flex flex-wrap gap-2">
              {palette.map((color, index) => (
                <div key={`${color}-${index}`} className="flex items-center gap-1 rounded-lg border p-1">
                  <input type="color" value={/#[0-9a-f]{6}/i.test(color) ? color : "#0E7490"} onChange={(event) => setPalette((current) => current.map((item, itemIndex) => itemIndex === index ? event.target.value.toUpperCase() : item))} className="h-7 w-7 cursor-pointer border-0 bg-transparent p-0" />
                  <Input className="h-7 w-24 px-1 font-mono text-xs" value={color} onChange={(event) => setPalette((current) => current.map((item, itemIndex) => itemIndex === index ? event.target.value.toUpperCase() : item))} />
                  {palette.length > 1 ? <button type="button" className="px-1 text-muted-foreground" onClick={() => setPalette((current) => current.filter((_, itemIndex) => itemIndex !== index))}>×</button> : null}
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={() => setPalette((current) => [...current, "#334155"].slice(0, 6))}>+ cor</Button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Fonte de títulos</Label>
              <Input value={headline} onChange={(event) => setHeadline(event.target.value)} placeholder="Playfair Display" />
            </div>
            <div className="space-y-1.5">
              <Label>Fonte de texto</Label>
              <Input value={body} onChange={(event) => setBody(event.target.value)} placeholder="Inter" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Tom de voz aprovado</Label>
            <Textarea rows={2} value={tone} onChange={(event) => setTone(event.target.value)} placeholder="acolhedor; familiar; direto" />
          </div>
          <div className="space-y-2">
            <Label>Fotos aprovadas do tenant</Label>
            <div className="grid max-h-48 gap-2 overflow-y-auto sm:grid-cols-3">
              {brand.availableMedia.map((asset) => (
                <label key={asset.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-xs ${mediaIds.includes(asset.id) ? "border-primary bg-primary/5" : ""}`}>
                  <input
                    type="checkbox"
                    checked={mediaIds.includes(asset.id)}
                    onChange={(event) => setMediaIds((current) => event.target.checked ? [...current, asset.id] : current.filter((id) => id !== asset.id))}
                  />
                  <span className="line-clamp-2">{asset.title}</span>
                </label>
              ))}
              {brand.availableMedia.length === 0 ? <p className="text-xs text-muted-foreground">Nenhuma imagem na biblioteca. Envie materiais no Kit da Marca.</p> : null}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button disabled={!canApprove || busy !== null || palette.length === 0} onClick={() => void approve()}>
            {busy === "approve" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}Aprovar identidade
          </Button>
        </DialogFooter>
        {!canApprove ? <p className="text-xs text-destructive">Somente o administrador do tenant pode aprovar a identidade.</p> : null}
      </DialogContent>
    </Dialog>
  );
}

function DocumentDialog(input: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  api: ReturnType<typeof useApi>;
  pageId: string;
  onApplied: () => Promise<void>;
}) {
  const { open, onOpenChange, tenantId, api, pageId, onApplied } = input;
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    fileName: string;
    extracted: Record<string, unknown>;
    divergences: Array<{ field: string; label: string; registered: string | null; document: string | null; kind: string }>;
    notes: string[];
  } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  async function submit() {
    setBusy(true);
    try {
      const form = new FormData();
      if (file) form.append("file", file);
      if (text.trim()) form.append("text", text);
      form.append("fileName", file?.name ?? "documento-colado.txt");
      const response = await api<typeof result>(`/api/tenants/${tenantId}/offer-pages/${pageId}/document`, { method: "POST", body: form });
      setResult(response);
      setSelected((response?.divergences ?? []).filter((row) => row.kind !== "same").map((row) => row.field));
    } catch (error) {
      toast({ title: "Não foi possível conferir o documento", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!result) return;
    setBusy(true);
    try {
      await api(`/api/tenants/${tenantId}/offer-pages/${pageId}/document/apply`, {
        method: "POST",
        body: JSON.stringify({ fileName: result.fileName, extracted: result.extracted, selectedFields: selected }),
      });
      toast({ title: "Campos conferidos aplicados", description: "Gere uma nova prévia para atualizar a página." });
      onOpenChange(false);
      setResult(null);
      setFile(null);
      setText("");
      await onApplied();
    } catch (error) {
      toast({ title: "Não foi possível aplicar os campos", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Conferir documento anexado</DialogTitle>
          <DialogDescription>O documento não altera o cadastro sozinho. Extraímos os campos e mostramos as divergências para você confirmar.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Arquivo (PDF, DOCX ou TXT)</Label>
            <Input type="file" accept=".pdf,.docx,.txt,.md" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </div>
          <div className="space-y-1.5">
            <Label>Ou cole o texto do documento</Label>
            <Textarea rows={5} value={text} onChange={(event) => setText(event.target.value)} placeholder="Cole aqui o texto da proposta ou do contrato para conferência." />
          </div>
          <Button disabled={busy || (!file && !text.trim())} onClick={() => void submit()}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}Extrair e comparar
          </Button>
          {result ? (
            <div className="space-y-2">
              {result.notes.map((note) => <p key={note} className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{note}</p>)}
              <div className="overflow-hidden rounded-xl border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/60">
                    <tr>
                      <th className="p-2">Aplicar</th>
                      <th className="p-2">Campo</th>
                      <th className="p-2">Cadastro</th>
                      <th className="p-2">Documento</th>
                      <th className="p-2">Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.divergences.map((row) => (
                      <tr key={row.field} className="border-t align-top">
                        <td className="p-2">
                          <input
                            type="checkbox"
                            disabled={row.kind === "same"}
                            checked={selected.includes(row.field)}
                            onChange={(event) => setSelected((current) => event.target.checked ? [...current, row.field] : current.filter((field) => field !== row.field))}
                          />
                        </td>
                        <td className="p-2 font-medium">{row.label}</td>
                        <td className="max-w-[220px] p-2 text-muted-foreground">{row.registered ?? "—"}</td>
                        <td className="max-w-[220px] p-2">{row.document ?? "—"}</td>
                        <td className="p-2">
                          <Badge variant={row.kind === "divergence" ? "destructive" : row.kind === "new" ? "outline" : "secondary"} className="text-[10px]">
                            {row.kind === "divergence" ? "Divergente" : row.kind === "new" ? "Novo" : "Igual"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Button disabled={busy || selected.length === 0} onClick={() => void apply()}>
                <Check className="mr-2 h-4 w-4" />Aplicar {selected.length} campo(s) confirmado(s)
              </Button>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DiffDialog(input: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  diff: { from: RevisionSummary; to: RevisionSummary; diffs: DiffRow[]; preserved?: DiffRow[] } | null;
}) {
  const rows = [...(input.diff?.diffs ?? []), ...(input.diff?.preserved ?? [])];
  return (
    <Dialog open={input.open} onOpenChange={input.onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>O que será alterado</DialogTitle>
          <DialogDescription>
            {input.diff?.from?.revisionNumber ? `Revisão #${input.diff.from.revisionNumber}` : "Versão atual"} → {input.diff?.to?.revisionNumber ? `nova revisão #${input.diff.to.revisionNumber}` : "nova prévia"}.
            Ajustes manuais preservados aparecem identificados.
          </DialogDescription>
        </DialogHeader>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma diferença entre as versões.</p>
        ) : (
          <div className="space-y-2">
            {rows.map((row) => (
              <div key={`${row.field}-${row.kind}`} className="rounded-xl border p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{row.label}</span>
                  <div className="flex gap-1">
                    <Badge variant="outline" className="text-[10px]">{row.kind}</Badge>
                    {row.preservedManual ? <Badge className="text-[10px]">ajuste manual preservado</Badge> : null}
                  </div>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg bg-muted/50 p-2">
                    <p className="text-[10px] uppercase text-muted-foreground">Antes</p>
                    <p className="break-words">{row.before ?? "—"}</p>
                  </div>
                  <div className="rounded-lg bg-emerald-50 p-2">
                    <p className="text-[10px] uppercase text-muted-foreground">Depois</p>
                    <p className="break-words">{row.after ?? "—"}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function NewPageDialog(input: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  api: ReturnType<typeof useApi>;
  sources: OfferSource[];
  defaultType: PageType;
  onCreated: (pageId: string) => Promise<void>;
}) {
  const { open, onOpenChange, tenantId, api, sources, defaultType, onCreated } = input;
  const { toast } = useToast();
  const [sourceType, setSourceType] = useState<SourceType>("manual");
  const [sourceId, setSourceId] = useState("");
  const [name, setName] = useState("");
  const [pageType, setPageType] = useState<PageType>(defaultType);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setSourceType("manual");
      setSourceId("");
      setName("");
      setPageType(defaultType);
    }
  }, [open, defaultType]);

  const filtered = sources.filter((source) => source.type === sourceType);

  async function create() {
    setBusy(true);
    try {
      const response = await api<{ page: PageSummary }>(`/api/tenants/${tenantId}/offer-pages`, {
        method: "POST",
        body: JSON.stringify({ sourceType, sourceId: sourceType === "manual" ? null : sourceId, name: name || undefined, pageType }),
      });
      toast({ title: "Página criada" });
      await onCreated(response.page.id);
    } catch (error) {
      toast({ title: "Não foi possível criar a página", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent style={DIALOG_AMPLO_STYLE} className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Nova página de oferta</DialogTitle>
          <DialogDescription>Comece de um pacote ou campanha para importar os campos estruturados já cadastrados.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Origem da oferta</Label>
            <select value={sourceType} onChange={(event) => { setSourceType(event.target.value as SourceType); setSourceId(""); }} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
              <option value="manual">Começar em branco</option>
              <option value="pacote">Pacote existente</option>
              <option value="campanha">Campanha existente</option>
            </select>
          </div>
          {sourceType !== "manual" ? (
            <div className="space-y-1.5">
              <Label>{sourceType === "pacote" ? "Pacote" : "Campanha"}</Label>
              <select value={sourceId} onChange={(event) => setSourceId(event.target.value)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                <option value="">Selecione…</option>
                {filtered.map((source) => <option key={source.id} value={source.id}>{source.name} — {source.summary}</option>)}
              </select>
              {filtered.length === 0 ? <p className="text-xs text-muted-foreground">Nenhum registro disponível. Crie um pacote ou campanha primeiro.</p> : null}
              {filtered.length > 1 ? <p className="text-xs text-muted-foreground">{filtered.length} ofertas possíveis: selecione a correta para esta página.</p> : null}
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label>Nome interno</Label>
            <Input value={name} placeholder={sourceType === "manual" ? "Ex.: Pacote Tiradentes 2027" : "Usar o nome da oferta"} onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Tipo de página</Label>
            <select value={pageType} onChange={(event) => setPageType(event.target.value as PageType)} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
              <option value="pacote_completo">Pacote completo (exige dados essenciais)</option>
              <option value="captacao_interesse">Captação de interesse (consulta)</option>
            </select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button disabled={busy || (sourceType !== "manual" && !sourceId)} onClick={() => void create()}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ArrowLeft className="mr-2 h-4 w-4 rotate-180" />}Criar página
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
