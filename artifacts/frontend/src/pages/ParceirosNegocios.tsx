import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Building2, Clock3, Loader2, UserRound, Undo2, ArrowRight } from "lucide-react";
import { describeDealError } from "@/lib/dealErrorCatalog";
import { countOverdue, groupByStage, slaStateOf, type StageDefinition } from "@/lib/representationWork";

type Participation = {
  id: string;
  dealId: string;
  ownerTenantId: string;
  partnerTenantId: string;
  partnershipId?: string | null;
  pipeline?: string | null;
  stage?: string | null;
  stageDueAt?: string | null;
  operationalUserId?: string | null;
  permissions?: string[] | null;
  status?: string | null;
};

type Deal = {
  id: string;
  titulo: string;
  etapa: string;
  valor?: string | number | null;
  leadId?: string | null;
};

type Lead = { id: string; nome?: string | null; empresa?: string | null; telefone?: string | null; email?: string | null };

type WorkRow = {
  participation: Participation;
  deal: Deal;
  lead?: Lead | null;
  functionName?: string | null;
  stageLabel?: string | null;
  stageSlaMinutes?: number | null;
  originTenantName?: string | null;
  commission?: { commissionPercent?: string | number | null; status?: string | null } | null;
};

const money = (value: string | number | null | undefined) => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return number.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
};

export default function ParceirosNegocios() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showEnded, setShowEnded] = useState(false);
  const [stageDraft, setStageDraft] = useState<Record<string, string>>({});
  const [returnTarget, setReturnTarget] = useState<WorkRow | null>(null);
  const [returnNote, setReturnNote] = useState("");

  const headers = useMemo(() => ({ Authorization: `Bearer ${token ?? ""}` }), [token]);
  const jsonHeaders = useMemo(() => ({ ...headers, "Content-Type": "application/json" }), [headers]);

  const workQuery = useQuery<WorkRow[]>({
    queryKey: ["representation-work", tenantId, showEnded],
    enabled: Boolean(tenantId && token),
    staleTime: 15_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const response = await fetch(`/api/tenants/${tenantId}/representation-work${showEnded ? "?status=all" : ""}`, { headers });
      if (!response.ok) throw new Error("Não foi possível carregar os negócios de parceiros.");
      return response.json();
    },
  });

  const usersQuery = useQuery<Array<{ id: string; name?: string | null; email?: string | null }>>({
    queryKey: ["relationship-users", tenantId],
    enabled: Boolean(tenantId && token),
    queryFn: async () => {
      const response = await fetch(`/api/tenants/${tenantId}/users`, { headers });
      if (!response.ok) return [];
      return response.json();
    },
  });

  const allRows = workQuery.data ?? [];
  const rows = allRows.filter((row) => (row.participation.status ?? "active") !== "ended");
  const endedRows = allRows.filter((row) => row.participation.status === "ended");
  const userMap = useMemo(() => new Map((usersQuery.data ?? []).map((item) => [item.id, item.name || item.email || item.id])), [usersQuery.data]);

  const pipelines = useMemo(() => [...new Set(rows.map((row) => row.participation.pipeline || "comercial"))], [rows]);

  const stagesQuery = useQuery<Record<string, StageDefinition[]>>({
    queryKey: ["representation-work-stages", tenantId, pipelines.join(",")],
    enabled: Boolean(tenantId && token && pipelines.length > 0),
    queryFn: async () => {
      const entries = await Promise.all(
        pipelines.map(async (pipeline) => {
          const response = await fetch(`/api/tenants/${tenantId}/pipeline-stages?pipeline=${encodeURIComponent(pipeline)}`, { headers });
          if (!response.ok) return [pipeline, []] as const;
          const data = (await response.json()) as Array<{ key: string; label: string; ordem?: number }>;
          return [pipeline, data.map((stage) => ({ key: stage.key, label: stage.label, ordem: stage.ordem }))] as const;
        }),
      );
      return Object.fromEntries(entries);
    },
  });

  const overdue = countOverdue(rows);

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["representation-work", tenantId] });
  };

  async function moveStage(row: WorkRow, targetStage: string) {
    if (!targetStage) return;
    setBusyId(row.participation.id);
    try {
      const response = await fetch(`/api/representation-work/${row.participation.id}/stage`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ etapa: targetStage, pipeline: row.participation.pipeline || "comercial" }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || payload.error || "Não foi possível mover a etapa.");
      await invalidate();
      setStageDraft((current) => ({ ...current, [row.participation.id]: "" }));
      toast({ title: "Etapa atualizada", description: "A posição da sua empresa foi movimentada." });
    } catch (error) {
      toast({ ...describeDealError(error, "Não foi possível mover a etapa"), variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  async function assignToMe(row: WorkRow) {
    if (!user?.id) return;
    setBusyId(row.participation.id);
    try {
      const response = await fetch(`/api/representation-work/${row.participation.id}/assign`, {
        method: "PATCH",
        headers: jsonHeaders,
        body: JSON.stringify({ operationalUserId: user.id }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || payload.error || "Não foi possível assumir o negócio.");
      await invalidate();
      toast({ title: "Negócio assumido", description: "Você é o responsável por esta etapa." });
    } catch (error) {
      toast({ ...describeDealError(error, "Não foi possível assumir o negócio"), variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  async function returnToOrigin() {
    if (!returnTarget) return;
    setBusyId(returnTarget.participation.id);
    try {
      const response = await fetch(`/api/deals/${returnTarget.participation.dealId}/handoff-company`, {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify({
          partnershipId: returnTarget.participation.partnershipId,
          targetPipeline: "comercial",
          note: returnNote.trim() || null,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || payload.error || "Não foi possível devolver o negócio.");
      await invalidate();
      setReturnTarget(null);
      setReturnNote("");
      toast({ title: "Negócio devolvido", description: "A empresa de origem voltou a conduzir a etapa." });
    } catch (error) {
      toast({ ...describeDealError(error, "Não foi possível devolver o negócio"), variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="vendor-product-page vendor-page-canvas flex h-full min-h-0 flex-col gap-4">
      <div className="vendor-product-hero">
        <div>
          <h1 className="vendor-product-title">Negócios de parceiros</h1>
          <p className="vendor-product-subtitle">
            Negócios compartilhados com a sua empresa. Cada etapa tem um responsável pela função configurada — você move apenas a posição da sua empresa.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary" className="gap-1">
          <Building2 className="h-3 w-3" /> {rows.length} em andamento
        </Badge>
        <Badge variant={overdue > 0 ? "destructive" : "outline"} className="gap-1">
          <Clock3 className="h-3 w-3" /> {overdue} com prazo vencido
        </Badge>
        <Button
          type="button"
          variant={showEnded ? "default" : "outline"}
          size="sm"
          className="ml-auto"
          onClick={() => setShowEnded((current) => !current)}
        >
          {showEnded ? "Ocultar encerrados" : "Mostrar encerrados"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void workQuery.refetch()}
          disabled={workQuery.isFetching}
        >
          {workQuery.isFetching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Atualizar
        </Button>
      </div>

      {workQuery.isLoading ? (
        <div className="flex min-h-[30vh] items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin" aria-label="Carregando" />
        </div>
      ) : workQuery.isError ? (
        <Card>
          <CardContent className="p-6 text-sm text-destructive">
            Não foi possível carregar os negócios de parceiros. Atualize a página; se persistir, fale com o administrador.
          </CardContent>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-10 text-center">
            <Building2 className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-semibold">Nenhum negócio compartilhado com a sua empresa</p>
            <p className="max-w-md text-xs text-muted-foreground">
              Quando uma empresa parceira encaminhar um negócio, ele aparece aqui na etapa definida para a sua pipeline.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-4">
          {pipelines.map((pipeline) => {
            const stages = stagesQuery.data?.[pipeline] ?? [];
            const groups = groupByStage(rows.filter((row) => (row.participation.pipeline || "comercial") === pipeline), stages);
            const canMove = rows.some((row) => (row.participation.permissions ?? []).includes("move_pipeline"));
            return (
              <section key={pipeline} className="space-y-2">
                {pipelines.length > 1 && (
                  <h2 className="text-sm font-semibold capitalize">{pipeline}</h2>
                )}
                {groups.map((group) => (
                  <div key={`${pipeline}-${group.key}`} className="rounded-xl border bg-card">
                    <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
                      <h3 className="text-sm font-semibold">{group.label}</h3>
                      <Badge variant="outline">{group.rows.length}</Badge>
                    </div>
                    <div className="grid gap-2 p-3 md:grid-cols-2 xl:grid-cols-3">
                      {group.rows.map((row) => {
                        const sla = slaStateOf(row.participation.stageDueAt);
                        const responsible = row.participation.operationalUserId ? userMap.get(row.participation.operationalUserId) : null;
                        const value = money(row.deal.valor);
                        const stageOptions = stages.filter((stage) => stage.key !== row.participation.stage);
                        const canAssign = (row.participation.permissions ?? []).includes("assign_partner_user");
                        return (
                          <article key={row.participation.id} className="rounded-lg border p-3 text-sm">
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-semibold">{row.deal.titulo}</p>
                              <Badge variant={sla.state === "atrasado" ? "destructive" : sla.state === "hoje" ? "secondary" : "outline"}>
                                {sla.label}
                              </Badge>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {row.lead?.nome || row.lead?.empresa || "Sem contato vinculado"}
                              {row.lead?.telefone ? ` · ${row.lead.telefone}` : ""}
                            </p>
                            {row.originTenantName && (
                              <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                                <Building2 className="h-3 w-3" /> Origem: {row.originTenantName}
                              </p>
                            )}
                            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                              <UserRound className="h-3 w-3" />
                              {responsible ? `Responsável: ${responsible}` : "Sem responsável definido"}
                              {row.functionName ? ` · ${row.functionName}` : ""}
                            </p>
                            {value && <p className="mt-1 text-xs font-medium">{value}</p>}

                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              <Select
                                value={stageDraft[row.participation.id] ?? ""}
                                onValueChange={(value) => setStageDraft((current) => ({ ...current, [row.participation.id]: value }))}
                                disabled={!canMove || busyId === row.participation.id}
                              >
                                <SelectTrigger className="h-8 w-[160px]" aria-label="Mover para etapa">
                                  <SelectValue placeholder="Mover para..." />
                                </SelectTrigger>
                                <SelectContent>
                                  {stageOptions.map((stage) => (
                                    <SelectItem key={stage.key} value={stage.key}>{stage.label}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-8 gap-1"
                                disabled={!stageDraft[row.participation.id] || busyId === row.participation.id || !canMove}
                                onClick={() => void moveStage(row, stageDraft[row.participation.id] ?? "")}
                              >
                                <ArrowRight className="h-3.5 w-3.5" /> Mover
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-8"
                                disabled={!canAssign || busyId === row.participation.id || row.participation.operationalUserId === user?.id}
                                onClick={() => void assignToMe(row)}
                              >
                                Assumir
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-8 gap-1"
                                disabled={busyId === row.participation.id || !row.participation.partnershipId}
                                onClick={() => {
                                  setReturnTarget(row);
                                  setReturnNote("");
                                }}
                              >
                                <Undo2 className="h-3.5 w-3.5" /> Devolver
                              </Button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}

      {showEnded && endedRows.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground">Encerrados</h2>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {endedRows.map((row) => (
              <article key={row.participation.id} className="rounded-lg border border-dashed p-3 text-sm opacity-80">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{row.deal.titulo}</p>
                  <Badge variant="outline">Encerrado</Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {row.lead?.nome || row.lead?.empresa || "Sem contato vinculado"}
                  {row.originTenantName ? ` · Origem: ${row.originTenantName}` : ""}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{row.stageLabel || row.participation.stage || "Sem etapa"}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      <Dialog open={Boolean(returnTarget)} onOpenChange={(open) => { if (!open) setReturnTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Devolver para a empresa de origem</DialogTitle>
            <DialogDescription>
              O negócio volta a ser conduzido por quem cadastrou. A sua participação continua registrada para consulta.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={returnNote}
            onChange={(event) => setReturnNote(event.target.value)}
            placeholder="O que foi feito e o que a origem precisa saber? (opcional)"
            rows={4}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setReturnTarget(null)}>Cancelar</Button>
            <Button type="button" onClick={() => void returnToOrigin()} disabled={busyId === returnTarget?.participation.id}>
              {busyId === returnTarget?.participation.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Devolver
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
