import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Archive, ArchiveRestore, Loader2, Plus, Save } from "lucide-react";
import { customFetch } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

export type CrmPipelineRow = {
  id: string;
  key: string;
  label: string;
  ordem: number;
  isSystem: boolean;
  archivedAt: string | null;
  versao: number;
  negocios: number;
  negociosAtivos: number;
  etapas: number;
};

export type CrmPipelineCatalogEntry = { key: string; label: string; href: string };

type Props = {
  tenantId: string;
  pipelines: CrmPipelineRow[];
  disponiveis: CrmPipelineCatalogEntry[];
  podeGerenciar: boolean;
  onChanged: () => Promise<unknown> | void;
};

/**
 * Gerenciar pipelines: cria, renomeia, reordena, arquiva e restaura.
 * A `key` nunca muda — negócios, etapas, filtros e automações continuam
 * apontando para o mesmo identificador; só o rótulo é editável.
 */
export function CrmPipelineManager({ tenantId, pipelines, disponiveis, podeGerenciar, onChanged }: Props) {
  const { toast } = useToast();
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [novaKey, setNovaKey] = useState("");
  const [novaLabel, setNovaLabel] = useState("");

  useEffect(() => {
    setLabels(Object.fromEntries(pipelines.map((pipeline) => [pipeline.id, pipeline.label])));
  }, [pipelines]);

  useEffect(() => {
    // Troca de tenant: descarta rascunhos do contexto anterior.
    setLabels({});
    setNovaKey("");
    setNovaLabel("");
  }, [tenantId]);

  function reportError(error: unknown, title: string) {
    toast({
      title,
      description: error instanceof Error ? error.message : String(error),
      variant: "destructive",
    });
  }

  async function request(path: string, init: RequestInit) {
    // customFetch lança ApiError com a mensagem do servidor (inclui 409 de
    // concorrência e o impacto do arquivamento).
    return customFetch<Record<string, unknown>>(path, { ...init, responseType: "json" });
  }

  async function salvarLabel(pipeline: CrmPipelineRow) {
    const label = (labels[pipeline.id] ?? "").trim();
    if (!label || label === pipeline.label) return;
    setSavingId(pipeline.id);
    try {
      await request(`/api/tenants/${encodeURIComponent(tenantId)}/crm/pipelines/${pipeline.id}`, {
        method: "PATCH",
        body: JSON.stringify({ label, versao: pipeline.versao }),
      });
      await onChanged();
      toast({ title: "Pipeline renomeada", description: `A aba agora se chama “${label}”. A chave interna foi preservada.` });
    } catch (error) {
      reportError(error, "Não foi possível renomear");
      setLabels((current) => ({ ...current, [pipeline.id]: pipeline.label }));
    } finally {
      setSavingId(null);
    }
  }

  async function mover(pipeline: CrmPipelineRow, direction: -1 | 1) {
    const visible = [...pipelines].sort((a, b) => a.ordem - b.ordem);
    const index = visible.findIndex((row) => row.id === pipeline.id);
    const other = visible[index + direction];
    if (!other) return;
    const reordered = [...visible];
    reordered[index] = other;
    reordered[index + direction] = pipeline;
    setSavingId(pipeline.id);
    try {
      await request(`/api/tenants/${encodeURIComponent(tenantId)}/crm/pipelines/reorder`, {
        method: "POST",
        body: JSON.stringify({ ids: reordered.map((row) => row.id) }),
      });
      await onChanged();
    } catch (error) {
      reportError(error, "Não foi possível reordenar");
    } finally {
      setSavingId(null);
    }
  }

  async function arquivar(pipeline: CrmPipelineRow, arquivado: boolean) {
    if (arquivado && pipeline.negociosAtivos > 0) {
      const ok = window.confirm(
        `Arquivar “${pipeline.label}”?\n\n${pipeline.negociosAtivos} negócio(s) ativo(s) e ${pipeline.negocios} registro(s) no total continuam preservados e voltam ao restaurar a pipeline. Ela apenas sai da navegação ativa.`,
      );
      if (!ok) return;
    }
    setSavingId(pipeline.id);
    try {
      await request(`/api/tenants/${encodeURIComponent(tenantId)}/crm/pipelines/${pipeline.id}`, {
        method: "PATCH",
        body: JSON.stringify({ arquivado, confirmar: true, versao: pipeline.versao }),
      });
      await onChanged();
      toast({
        title: arquivado ? "Pipeline arquivada" : "Pipeline restaurada",
        description: arquivado
          ? "A aba saiu da navegação; negócios, etapas e histórico continuam guardados."
          : "A aba voltou a aparecer na navegação com as etapas e os negócios preservados.",
      });
    } catch (error) {
      reportError(error, arquivado ? "Não foi possível arquivar" : "Não foi possível restaurar");
    } finally {
      setSavingId(null);
    }
  }

  async function criar() {
    const entry = disponiveis.find((item) => item.key === novaKey);
    if (!entry) {
      toast({ title: "Escolha uma pipeline disponível", variant: "destructive" });
      return;
    }
    setCreating(true);
    try {
      await request(`/api/tenants/${encodeURIComponent(tenantId)}/crm/pipelines`, {
        method: "POST",
        body: JSON.stringify({ key: entry.key, label: novaLabel.trim() || entry.label }),
      });
      setNovaKey("");
      setNovaLabel("");
      await onChanged();
      toast({ title: "Pipeline criada", description: `“${novaLabel.trim() || entry.label}” já pode receber etapas e negócios.` });
    } catch (error) {
      reportError(error, "Não foi possível criar a pipeline");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="crm-pipeline-manager">
      <p className="text-xs text-muted-foreground">
        A ordem e o nome valem só para este tenant. Negócios, filtros, relatórios e automações usam o identificador
        interno da pipeline, que nunca muda — renomear ou reordenar não quebra vínculos.
      </p>

      <div className="space-y-2">
        {pipelines.length === 0 && (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Nenhuma pipeline cadastrada.</p>
        )}
        {[...pipelines].sort((a, b) => a.ordem - b.ordem).map((pipeline, index) => (
          <div
            key={pipeline.id}
            className={`rounded-lg border p-3 ${pipeline.archivedAt ? "bg-muted/40" : "bg-background"}`}
            data-testid={`crm-pipeline-row-${pipeline.key}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-col gap-1">
                <Button type="button" size="icon" variant="ghost" className="h-6 w-6" disabled={index === 0 || savingId !== null} onClick={() => void mover(pipeline, -1)} aria-label={`Subir ${pipeline.label}`}>
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
                <Button type="button" size="icon" variant="ghost" className="h-6 w-6" disabled={index === pipelines.length - 1 || savingId !== null} onClick={() => void mover(pipeline, 1)} aria-label={`Descer ${pipeline.label}`}>
                  <ArrowDown className="h-3.5 w-3.5" />
                </Button>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={labels[pipeline.id] ?? pipeline.label}
                    onChange={(event) => setLabels((current) => ({ ...current, [pipeline.id]: event.target.value }))}
                    onKeyDown={(event) => { if (event.key === "Enter") void salvarLabel(pipeline); }}
                    maxLength={60}
                    className="h-8 max-w-[260px] font-medium"
                    aria-label={`Nome da pipeline ${pipeline.label}`}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8"
                    disabled={savingId !== null || (labels[pipeline.id] ?? "").trim() === pipeline.label}
                    onClick={() => void salvarLabel(pipeline)}
                  >
                    {savingId === pipeline.id ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />}
                    Renomear
                  </Button>
                  {pipeline.archivedAt && <Badge variant="outline">Arquivada</Badge>}
                  {!podeGerenciar && <Badge variant="outline">Somente leitura</Badge>}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {pipeline.negocios} negócio(s) · {pipeline.negociosAtivos} ativo(s) · {pipeline.etapas} etapa(s) · chave <code>{pipeline.key}</code>
                </p>
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8"
                disabled={!podeGerenciar || savingId !== null}
                onClick={() => void arquivar(pipeline, !pipeline.archivedAt)}
              >
                {pipeline.archivedAt ? <ArchiveRestore className="mr-1 h-3.5 w-3.5" /> : <Archive className="mr-1 h-3.5 w-3.5" />}
                {pipeline.archivedAt ? "Restaurar" : "Arquivar"}
              </Button>
            </div>
          </div>
        ))}
      </div>

      {podeGerenciar && disponiveis.length > 0 && (
        <div className="rounded-lg border border-dashed p-3">
          <p className="text-sm font-semibold flex items-center gap-2"><Plus className="h-4 w-4" />Criar pipeline</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Habilita um módulo do CRM ainda não cadastrado neste tenant. As etapas padrão aparecem na primeira abertura.
          </p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="text-xs">
              <span className="block text-muted-foreground">Módulo</span>
              <select
                className="mt-1 h-8 rounded-md border bg-background px-2 text-sm"
                value={novaKey}
                onChange={(event) => setNovaKey(event.target.value)}
              >
                <option value="">Escolha…</option>
                {disponiveis.map((entry) => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
              </select>
            </label>
            <label className="text-xs">
              <span className="block text-muted-foreground">Nome (opcional)</span>
              <Input
                className="mt-1 h-8 w-52"
                value={novaLabel}
                onChange={(event) => setNovaLabel(event.target.value)}
                placeholder="Ex.: Parceiros regionais"
                maxLength={60}
              />
            </label>
            <Button type="button" size="sm" className="h-8" disabled={creating || !novaKey} onClick={() => void criar()}>
              {creating ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1 h-3.5 w-3.5" />}
              Criar pipeline
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
