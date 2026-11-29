import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ArrowLeft, Camera, CheckCircle2, Printer, RefreshCw, Ruler, TriangleAlert } from "lucide-react";
import PhotoMeasureEditor from "@/components/measure/PhotoMeasureEditor";
import MeasurementPrintReport from "@/components/measure/MeasurementPrintReport";
import SurveyElementsEditor, { type SurveyElement } from "@/components/measure/SurveyElementsEditor";

type ItemStatus = "nao_conferido" | "conferido" | "divergente" | "nao_executado" | "resolvido";
type ChecklistItem = {
  id: string;
  codigo?: string | null;
  tipo?: string | null;
  descricao: string;
  quantidade: number;
  larguraOriginal?: number | null;
  alturaOriginal?: number | null;
  larguraConferida?: number | null;
  alturaConferida?: number | null;
  diferencaLargura?: number | null;
  diferencaAltura?: number | null;
  unidadeMedida?: string | null;
  localizacao?: string | null;
  observacao?: string | null;
  imagemUrl?: string | null;
  fotos?: string[];
  photoMeasurements?: import("@/components/measure/PhotoMeasureEditor").PhotoMeasure[];
  surveyElements?: SurveyElement[];
  status: ItemStatus;
};
type ChecklistRun = {
  id: string;
  name: string;
  revision: number;
  updatedAt: string;
  status: string;
  toleranceMm: number;
  headerSnapshot: Record<string, unknown>;
  items: ChecklistItem[];
};
type CurrentPayload = {
  run: ChecklistRun | null;
  context: {
    deal?: { id: string; titulo?: string; etapa?: string };
    lead?: { nome?: string; empresa?: string };
    tenant?: { name?: string };
    propostaId?: string | null;
  };
};

function dealIdFromPath() {
  const match = window.location.pathname.match(/\/checklists\/medidas\/([^/]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

function statusLabel(status: ItemStatus) {
  if (status === "conferido") return "Conferido";
  if (status === "divergente") return "Divergente";
  if (status === "nao_executado") return "Não executado";
  if (status === "resolvido") return "Resolvido";
  return "Não conferido";
}

function statusClass(status: ItemStatus) {
  if (status === "conferido" || status === "resolvido") return "bg-emerald-500/15/10 text-emerald-700 dark:text-emerald-300 dark:text-emerald-300 dark:text-emerald-300 border-emerald-500/30/30";
  if (status === "divergente") return "bg-red-500/15/10 text-red-700 dark:text-red-300 dark:text-red-300 dark:text-red-300 border-red-500/30/30";
  if (status === "nao_executado") return "bg-muted/40 text-foreground border-border";
  return "bg-amber-500/15/10 text-amber-700 dark:text-amber-300 dark:text-amber-300 dark:text-amber-300 border-amber-500/30/30";
}

export default function OperationalMeasurementChecklist() {
  const { token, user } = useAuth();
  const dealId = useMemo(dealIdFromPath, []);
  const [data, setData] = useState<CurrentPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [photoItemId, setPhotoItemId] = useState<string | null>(null);
  const [createdDraft, setCreatedDraft] = useState<string | null>(null);
  const runVersionRef = useRef<string | null>(null);
  const [photoAccess, setPhotoAccess] = useState<Record<string, Array<{ storageUrl: string; accessUrl: string }>>>({});

  async function api(path: string, init?: RequestInit) {
    const response = await fetch(path, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 409 && payload?.code === "CHECKLIST_CONFLICT")
        throw new Error("Outra operação atualizou esta conferência. Suas alterações locais não foram gravadas. Recarregue o checklist e confira antes de salvar novamente.");
      throw new Error(payload?.error || payload?.message || "Não foi possível concluir a operação.");
    }
    return payload;
  }

  async function load() {
    if (!dealId) return;
    setLoading(true);
    setError(null);
    try {
      const payload = await api(`/api/operational-checklists/deals/${dealId}/current`);
      runVersionRef.current = payload.run?.updatedAt ?? null;
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar checklist.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [dealId, token]);

  async function loadPhoto(itemId: string, runId: string) {
    try {
      const result = await api(`/api/operational-checklists/runs/${runId}/items/${itemId}/photos`);
      setPhotoAccess((prev) => ({ ...prev, [itemId]: result.photos ?? [] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao consultar fotos.");
    }
  }

  async function preparePhotoReport() {
    if (!data?.run) return;
    setBusy("report");
    setError(null);
    try {
      const runId = data.run.id;
      const photographed = data.run.items.filter(item => (item.fotos?.length ?? 0) > 0);
      const all = await Promise.all(photographed.map(async item => {
        const response = await api(`/api/operational-checklists/runs/${runId}/items/${item.id}/photos`);
        return [item.id, response.photos ?? []] as const;
      }));
      const next = Object.fromEntries(all);
      setPhotoAccess(previous => ({ ...previous, ...next }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao preparar imagens para o relatório.");
    } finally {
      setBusy(null);
    }
  }

  async function uploadPhoto(itemId: string, file: File, uploadId?: string): Promise<{ storageUrl: string; accessUrl: string }> {
    if (!data?.run) throw new Error("Conferência não iniciada.");
    if (file.size > 5 * 1024 * 1024) throw new Error("Máximo de 5 MB por foto.");
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Falha ao ler foto."));
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.readAsDataURL(file);
    });
    const result = await api(`/api/operational-checklists/runs/${data.run.id}/items/${itemId}/photos`, {
      method: "POST",
      body: JSON.stringify({ name: file.name, contentType: file.type, dataBase64: base64, uploadId }),
    });
    // A photo upload mutates the server checklist revision; refresh before saving dimensions.
    const fresh = await api(`/api/operational-checklists/deals/${dealId}/current`);
    if (!fresh.run || fresh.run.id !== data.run.id) throw new Error("A revisão do checklist mudou após o envio. Recarregue antes de salvar cotas.");
    runVersionRef.current = fresh.run.updatedAt;
    setData(fresh);
    setPhotoAccess((prev) => ({ ...prev, [itemId]: [...(prev[itemId] ?? []).filter(photo => photo.storageUrl !== result.storageUrl), { storageUrl: result.storageUrl, accessUrl: result.accessUrl }] }));
    return { storageUrl: result.storageUrl, accessUrl: result.accessUrl };
  }

  async function start() {
    setBusy("start");
    setError(null);
    try {
      const run = await api(`/api/operational-checklists/deals/${dealId}/start`, {
        method: "POST",
        body: JSON.stringify({ name: "Conferência de Medidas" }),
      });
      runVersionRef.current = run.updatedAt;
      setData((prev) => prev ? { ...prev, run } : prev);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao iniciar conferência.");
    } finally {
      setBusy(null);
    }
  }

  async function saveItem(item: ChecklistItem, patch: Partial<ChecklistItem>) {
    if (!data?.run) return;
    setBusy(item.id);
    setError(null);
    try {
      const run = await api(`/api/operational-checklists/runs/${data.run.id}/items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ ...patch, expectedUpdatedAt: runVersionRef.current ?? data.run.updatedAt }),
      });
      setData((prev) => prev ? { ...prev, run } : prev);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar item.");
    } finally {
      setBusy(null);
    }
  }

  async function createArqdorDraft() {
    if (!data?.run || !window.confirm("Criar um NOVO rascunho Arqdor com as paredes e aberturas verificadas? O projeto atual não será alterado.")) return;
    setBusy("arqdor");
    setError(null);
    try {
      const result = await api(`/api/operational-checklists/runs/${data.run.id}/create-arqdor-draft`, {
        method: "POST",
        body: JSON.stringify({ confirmed: true, title: "Levantamento " + (data.context.deal?.titulo ?? data.run.name) + " R" + data.run.revision }),
      });
      setCreatedDraft(result.archProjetoId);
      if (result.reused) setError("Já existia um rascunho para esta revisão. O projeto existente foi reutilizado, sem duplicação.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível criar o rascunho.");
    } finally { setBusy(null); }
  }

  async function recordExternalAcknowledgement() {
    if (!data?.run || data.run.status !== "concluido") return;
    const signerName = window.prompt("Nome da pessoa que declarou ciência presencialmente:");
    if (signerName === null) return;
    const signerRole = window.prompt("Relação da pessoa com a obra (cliente, representante etc.):");
    if (signerRole === null) return;
    if (signerName.trim().length < 3 || signerRole.trim().length < 3) {
      setError("Informe nome e vínculo com a obra (mínimo 3 caracteres).");
      return;
    }
    if (!window.confirm("Registrar declaração presencial informada pelo operador? Isto NÃO é assinatura digital ou verificação independente de identidade.")) return;
    setBusy("external-ack");
    setError(null);
    try {
      const updated = await api(`/api/operational-checklists/runs/${data.run.id}/external-acknowledgement`, {
        method: "POST", body: JSON.stringify({ signerName: signerName.trim(), signerRole: signerRole.trim(), declaration: true }),
      });
      setData(previous => previous ? { ...previous, run: updated } : previous);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao registrar ciência presencial.");
    } finally { setBusy(null); }
  }

  async function complete() {
    if (!data?.run) return;
    const signerName = window.prompt("Nome do responsável pelo aceite técnico:");
    if (signerName === null) return;
    if (signerName.trim().length < 3) { setError("Informe o nome do responsável com pelo menos 3 caracteres."); return; }
    if (!window.confirm("Confirmo que revisei o levantamento. Este aceite autenticado não equivale a assinatura digital certificada. Concluir?")) return;
    setBusy("complete");
    setError(null);
    try {
      const run = await api(`/api/operational-checklists/runs/${data.run.id}/complete`, { method: "POST", body: JSON.stringify({ acknowledged: true, signerName: signerName.trim() }) });
      setData((prev) => prev ? { ...prev, run } : prev);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível concluir.");
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <div className="p-8 flex items-center gap-2 text-muted-foreground"><RefreshCw className="h-4 w-4 animate-spin" /> Carregando conferência...</div>;

  const run = data?.run;
  const items = run?.items ?? [];
  const pending = items.filter((item) => item.status === "nao_conferido").length;
  const divergent = items.filter((item) => item.status === "divergente").length;
  const completed = items.filter((item) => item.status === "conferido" || item.status === "resolvido" || item.status === "nao_executado").length;
  const progress = items.length ? Math.round((completed / items.length) * 100) : 0;

  return (
    <div className="mx-auto max-w-[1500px] p-4 md:p-6 space-y-5 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => history.back()}><ArrowLeft className="mr-2 h-4 w-4" /> Voltar</Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2"><Ruler className="h-5 w-5" /> Conferência de Medidas</h1>
            <p className="text-sm text-muted-foreground">Checklist operacional vinculado ao pedido e ao cliente.</p>
          </div>
        </div>
        {run && <div className="flex gap-2">
          <Button variant="outline" disabled={busy === "arqdor"} onClick={createArqdorDraft}>Criar rascunho Arqdor</Button>
          {run.status === "concluido" && !run.headerSnapshot?.externalAcknowledgement && <Button variant="outline" disabled={busy === "external-ack"} onClick={recordExternalAcknowledgement}>Registrar ciência presencial</Button>}
          <Button variant="outline" disabled={busy === "report"} onClick={() => { void preparePhotoReport(); }}>Preparar fotos para PDF</Button>
          <Button variant="outline" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" /> Gerar PDF</Button>
          <Button onClick={complete} disabled={busy === "complete" || run.status === "concluido" || pending > 0 || divergent > 0}>
            <CheckCircle2 className="mr-2 h-4 w-4" /> {run.status === "concluido" ? "Concluído" : "Concluir conferência"}
          </Button>
        </div>}
      </div>

      {createdDraft && <div role="status" className="rounded-lg border p-3 text-sm">Rascunho Arqdor criado: {createdDraft}. Revisão técnica obrigatória antes de fabricação.</div>}
      {error && <div className="rounded-lg border border-red-500/30/30 bg-red-500/15/10 p-3 text-sm text-red-700 dark:text-red-300 dark:text-red-300 dark:text-red-300 flex gap-2"><TriangleAlert className="h-4 w-4 mt-0.5" />{error}</div>}

      {!run ? (
        <Card>
          <CardContent className="p-8 text-center space-y-4">
            <Ruler className="mx-auto h-10 w-10 text-muted-foreground" />
            <div>
              <h2 className="font-semibold">Nenhuma conferência iniciada</h2>
              <p className="mt-1 text-sm text-muted-foreground">O sistema buscará automaticamente os itens do pedido/orçamento vinculado a este negócio.</p>
            </div>
            <Button onClick={start} disabled={busy === "start"}>{busy === "start" ? "Criando..." : "Iniciar Conferência de Medidas"}</Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              <div className="grid gap-px bg-border md:grid-cols-4">
                {[
                  ["Empresa", run.headerSnapshot?.empresa],
                  ["Cliente", run.headerSnapshot?.cliente],
                  ["Obra", run.headerSnapshot?.obra],
                  ["Pedido", run.headerSnapshot?.pedido],
                  ["Representante", run.headerSnapshot?.representante],
                  ["Revisão", "R" + run.revision],
                  ["Status", run.status === "concluido" ? "Concluído" : "Em andamento"],
                  ["Tolerância", run.toleranceMm + " mm"],
                ].map(([label, value]) => (
                  <div key={String(label)} className="bg-card px-4 py-3">
                    <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{String(label)}</div>
                    <div className="mt-1 text-sm font-semibold">{String(value ?? "—")}</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <MeasurementPrintReport name={run.name} revision={run.revision} toleranceMm={run.toleranceMm} status={run.status} items={items} photoAccess={photoAccess} acceptance={run.headerSnapshot?.technicalAcceptance as { signerName: string; acceptedAt: string; signerUserId: string } | undefined} externalAcknowledgement={run.headerSnapshot?.externalAcknowledgement as { signerName: string; signerRole: string; declaredByOperatorId: string; declaredAt: string } | undefined} />
          <div className="grid gap-3 sm:grid-cols-4 print:hidden">
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Progresso</div><div className="text-2xl font-semibold">{progress}%</div></CardContent></Card>
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Itens</div><div className="text-2xl font-semibold">{items.length}</div></CardContent></Card>
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Pendentes</div><div className="text-2xl font-semibold">{pending}</div></CardContent></Card>
            <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Divergências</div><div className="text-2xl font-semibold text-red-600 dark:text-red-300 dark:text-red-300 dark:text-red-300">{divergent}</div></CardContent></Card>
          </div>

          <div className="space-y-3 print:hidden">
            {items.map((item, index) => (
              <Card key={item.id} className={item.status === "divergente" ? "border-red-500/30/30" : ""}>
                <CardContent className="p-4">
                  <div className="grid gap-4 lg:grid-cols-[110px_1fr_170px_170px_210px] items-start">
                    <div className="flex items-center justify-center min-h-24 rounded-lg border bg-muted/20 overflow-hidden">
                      {item.imagemUrl ? <img src={item.imagemUrl} alt={item.tipo ?? item.descricao} className="max-h-24 max-w-full object-contain" /> : <Ruler className="h-7 w-7 text-muted-foreground/50" />}
                    </div>
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-muted-foreground">ITEM {index + 1}</span>
                        {item.codigo && <Badge variant="outline">{item.codigo}</Badge>}
                        <Badge className={statusClass(item.status)} variant="outline">{statusLabel(item.status)}</Badge>
                      </div>
                      <div className="font-semibold">{item.tipo || item.descricao}</div>
                      {item.tipo && item.descricao !== item.tipo && <div className="text-sm text-muted-foreground">{item.descricao}</div>}
                      <div className="text-xs text-muted-foreground">Quantidade: {item.quantidade} · Localização: {item.localizacao || "não informada"}</div>
                    </div>
                    <div>
                      <div className="text-xs font-medium text-muted-foreground mb-2">Medida original</div>
                      <div className="rounded-md border bg-muted/20 p-3 text-sm">
                        <div>L: <strong>{item.larguraOriginal ?? "—"}</strong> mm</div>
                        <div>A: <strong>{item.alturaOriginal ?? "—"}</strong> mm</div>
                      </div>
                    </div>
                    <div className="print:hidden">
                      <div className="text-xs font-medium text-muted-foreground mb-2">Medida conferida</div>
                      <div className="space-y-2">
                        <Input
                          type="number"
                          step="1"
                          defaultValue={item.larguraConferida ?? ""}
                          placeholder="Largura mm"
                          disabled={run.status === "concluido"}
                          onBlur={(e) => saveItem(item, { larguraConferida: e.target.value ? Number(e.target.value) : null })}
                        />
                        <Input
                          type="number"
                          step="1"
                          defaultValue={item.alturaConferida ?? ""}
                          placeholder="Altura mm"
                          disabled={run.status === "concluido"}
                          onBlur={(e) => saveItem(item, { alturaConferida: e.target.value ? Number(e.target.value) : null })}
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-muted-foreground">Resultado</div>
                      <div className="text-xs text-muted-foreground">Tolerância permitida: ±{run.toleranceMm} mm</div>
                      {(item.larguraOriginal != null && item.larguraConferida == null || item.alturaOriginal != null && item.alturaConferida == null) && <div className="text-xs text-amber-700 dark:text-amber-300 dark:text-amber-300 dark:text-amber-300">Conferência incompleta: informe as medidas previstas.</div>}
                      {(Math.abs(item.diferencaLargura ?? 0) > run.toleranceMm || Math.abs(item.diferencaAltura ?? 0) > run.toleranceMm) && <div className="text-xs text-red-700 dark:text-red-300 dark:text-red-300 dark:text-red-300">Divergência acima da tolerância. Revise antes de liberar.</div>}
                      <div className="text-sm">
                        Δ L: <strong className={Math.abs(item.diferencaLargura ?? 0) > run.toleranceMm ? "text-red-600 dark:text-red-300 dark:text-red-300 dark:text-red-300" : ""}>{item.diferencaLargura ?? "—"}</strong> mm
                      </div>
                      <div className="text-sm">
                        Δ A: <strong className={Math.abs(item.diferencaAltura ?? 0) > run.toleranceMm ? "text-red-600 dark:text-red-300 dark:text-red-300 dark:text-red-300" : ""}>{item.diferencaAltura ?? "—"}</strong> mm
                      </div>
                      <div className="flex flex-wrap gap-1.5 print:hidden">
                        <Button size="sm" variant="outline" disabled={run.status === "concluido" || busy === item.id} onClick={() => saveItem(item, { status: "nao_executado" })}>Não executado</Button>
                        {item.status === "divergente" && <Button size="sm" disabled={run.status === "concluido" || busy === item.id} onClick={() => { const reason = window.prompt("Justifique a resolução (mínimo 15 caracteres):"); if (reason === null) return; if (reason.trim().length < 15) { setError("Informe uma justificativa com pelo menos 15 caracteres."); return; } void saveItem(item, { status: "resolvido", resolutionReason: reason.trim() } as Partial<ChecklistItem>); }}>Marcar resolvido</Button>}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 print:hidden">
                    <Button size="sm" variant="outline" onClick={() => { const next = photoItemId === item.id ? null : item.id; setPhotoItemId(next); if (next && data?.run) void loadPhoto(item.id, data.run.id); }}>
                      <Camera className="mr-2 h-4 w-4" /> {photoItemId === item.id ? "Fechar medição fotográfica" : "Medir na fotografia"}
                    </Button>
                    {photoItemId === item.id && (
                      <PhotoMeasureEditor itemId={item.id} offlineKey={(user?.id ?? "anonymous") + ":" + run.id + ":" + run.revision + ":" + item.id} imageUrl={item.imagemUrl} photos={photoAccess[item.id] ?? []} onUpload={(file, uploadId) => uploadPhoto(item.id, file, uploadId)} initialMeasurements={item.photoMeasurements ?? []} readOnly={run.status === "concluido"} onSave={async (measurements) => {
                        if (!data?.run) throw new Error("Conferência indisponível.");
                        const updated = await api(`/api/operational-checklists/runs/${data.run.id}/items/${item.id}`, {
                          method: "PATCH",
                          body: JSON.stringify({ photoMeasurements: measurements, expectedUpdatedAt: runVersionRef.current ?? data.run.updatedAt }),
                        });
                        runVersionRef.current = updated.updatedAt;
                        setData((prev) => prev ? { ...prev, run: updated } : prev);
                      }} onClose={() => setPhotoItemId(null)} />
                    )}
                  </div>
                  {photoItemId === item.id && <SurveyElementsEditor key={item.id + "-" + (item.surveyElements?.length ?? 0)} draftKey={(user?.id ?? "anonymous") + ":" + run.id + ":" + run.revision + ":" + item.id} elements={item.surveyElements ?? []} photos={item.fotos ?? []} disabled={run.status === "concluido"} onFetchLatest={async () => {
                    if (!data?.run) throw new Error("Checklist indisponível.");
                    const fresh: CurrentPayload = await api(`/api/operational-checklists/deals/${dealId}/current`);
                    if (!fresh.run || fresh.run.id !== data.run.id || fresh.run.revision !== data.run.revision)
                      throw new Error("O levantamento foi substituído por uma nova revisão. Não é seguro mesclar automaticamente.");
                    runVersionRef.current = fresh.run.updatedAt;
                    setData(fresh);
                    return fresh.run.items.find(entry => entry.id === item.id)?.surveyElements ?? [];
                  }} onSave={async (surveyElements) => {
                    if (!data?.run) throw new Error("Checklist indisponível.");
                    const updated = await api(`/api/operational-checklists/runs/${data.run.id}/items/${item.id}`, { method: "PATCH", body: JSON.stringify({ surveyElements, expectedUpdatedAt: runVersionRef.current ?? data.run.updatedAt }) });
                    runVersionRef.current = updated.updatedAt;
                    setData((prev) => prev ? { ...prev, run: updated } : prev);
                  }} />}
                  <div className="mt-3 grid gap-3 md:grid-cols-2 print:hidden">
                    <Input
                      defaultValue={item.localizacao ?? ""}
                      placeholder="Localização / ambiente"
                      disabled={run.status === "concluido"}
                      onBlur={(e) => saveItem(item, { localizacao: e.target.value || null })}
                    />
                    <Input
                      defaultValue={item.observacao ?? ""}
                      placeholder="Observação da conferência"
                      disabled={run.status === "concluido"}
                      onBlur={(e) => saveItem(item, { observacao: e.target.value || null })}
                    />
                  </div>
                  <div className="hidden print:grid print:grid-cols-2 print:gap-4 print:mt-3 print:text-sm">
                    <div><span className="font-medium">Medida conferida:</span> {item.larguraConferida ?? "—"} × {item.alturaConferida ?? "—"} mm</div>
                    <div><span className="font-medium">Observação:</span> {item.observacao || "—"}</div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
