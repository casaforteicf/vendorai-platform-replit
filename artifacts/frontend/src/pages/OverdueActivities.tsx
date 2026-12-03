import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  getListTenantLeadsQueryKey,
  getListTenantUsersQueryKey,
  useListTenantLeads,
  useListTenantUsers,
} from "@workspace/api-client-react";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataLoadError } from "@/components/DataLoadError";
import { readApiFailure } from "@/lib/apiFailure";
import { overdueBucket, overdueDays, summarizeOverdue, type OverdueBucket } from "@/lib/overdueActivities";
import { AlertTriangle, ChevronRight, Clock3, Search, UserRound } from "lucide-react";

type OverdueActivity = {
  id: string;
  leadId: string;
  dealId?: string | null;
  titulo: string;
  descricao?: string | null;
  status: string;
  dataVencimento: string;
  responsavelId?: string | null;
  origem?: string | null;
  origemEtapaKey?: string | null;
  prioridade?: string | null;
  createdAt: string;
  updatedAt: string;
};

const ORIGIN_LABELS: Record<string, string> = {
  pipeline_transition: "Transição de pipeline",
  journey_next_best_action: "Próxima melhor ação",
  activity_next_action: "Próxima ação da atividade",
  manual: "Manual",
  stage_template: "Template da etapa",
};

const BUCKET_LABELS: Record<OverdueBucket, string> = {
  ate30: "Até 30 dias",
  "31a90": "31 a 90 dias",
  acima90: "Acima de 90 dias",
};

function originLabel(origin?: string | null) {
  if (!origin) return "Origem não informada";
  return ORIGIN_LABELS[origin] ?? origin;
}

function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Data inválida";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default function OverdueActivities() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const [, navigate] = useLocation();
  const enabled = Boolean(tenantId && token);
  const request = { headers: { Authorization: "Bearer " + (token ?? "") } };

  const [search, setSearch] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("todos");
  const [bucketFilter, setBucketFilter] = useState<"todos" | OverdueBucket>("todos");

  const {
    data: activities = [],
    isLoading,
    isError,
    error,
    isFetching,
    refetch,
  } = useQuery<OverdueActivity[]>({
    queryKey: ["activities-overdue", tenantId],
    enabled,
    staleTime: 15_000,
    retry: 1,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const endpoint = `/api/tenants/${encodeURIComponent(tenantId)}/activities/overdue`;
      const response = await fetch(endpoint, { headers: request.headers });
      if (!response.ok) throw await readApiFailure(response, "Não foi possível carregar as atividades vencidas", endpoint);
      const body = await response.json();
      return Array.isArray(body) ? (body as OverdueActivity[]) : [];
    },
  });

  // Lista ativa: leads soft-excluídos não vêm na resposta. A fila sinaliza
  // "arquivado/indisponível" em vez de esconder a atividade órfã.
  const { data: leads = [] } = useListTenantLeads(tenantId, undefined, {
    request,
    query: {
      enabled,
      queryKey: getListTenantLeadsQueryKey(tenantId),
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  });

  const { data: users = [] } = useListTenantUsers(tenantId, {
    request,
    query: {
      enabled,
      queryKey: getListTenantUsersQueryKey(tenantId),
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  });

  const leadById = useMemo(() => new Map(leads.map((lead) => [lead.id, lead])), [leads]);
  const userById = useMemo(
    () => new Map(users.map((person) => [person.id, person.name || person.email || person.id])),
    [users],
  );

  const now = Date.now();
  const summary = useMemo(() => summarizeOverdue(activities, now), [activities, now]);

  const visible = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase("pt-BR");
    return activities
      .filter((activity) => {
        const days = overdueDays(activity.dataVencimento, now);
        if (days <= 0) return false;
        if (ownerFilter === "meus" && activity.responsavelId !== user?.id) return false;
        if (ownerFilter === "sem_responsavel" && activity.responsavelId) return false;
        if (ownerFilter !== "todos" && ownerFilter !== "meus" && ownerFilter !== "sem_responsavel" && activity.responsavelId !== ownerFilter) return false;
        if (bucketFilter !== "todos" && overdueBucket(days) !== bucketFilter) return false;

        const lead = leadById.get(activity.leadId);
        return !needle || [activity.titulo, lead?.nome, lead?.empresa]
          .some((value) => value?.toLocaleLowerCase("pt-BR").includes(needle));
      })
      .sort((a, b) => new Date(a.dataVencimento).getTime() - new Date(b.dataVencimento).getTime());
  }, [activities, bucketFilter, leadById, now, ownerFilter, search, user?.id]);

  function openActivity(activity: OverdueActivity) {
    const lead = leadById.get(activity.leadId);
    if (!lead) {
      navigate(`/deals?dealId=${encodeURIComponent(activity.dealId ?? "")}`);
      return;
    }
    const query = activity.dealId
      ? `?dealId=${encodeURIComponent(activity.dealId)}&from=overdue`
      : "?from=overdue";
    navigate(`/trabalho/${lead.id}${query}`);
  }

  return (
    <div className="vendor-product-page space-y-5">
      <div className="vendor-product-hero flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Badge variant="outline" className="vendor-product-kicker">Acompanhamento</Badge>
          <h1 className="vendor-product-title">Atividades vencidas</h1>
          <p className="vendor-product-subtitle">
            Fila priorizada por tempo de atraso. Conclua ou reagende na Central do Lead para manter o histórico auditável.
          </p>
        </div>
        <Button variant="outline" onClick={() => navigate("/trabalho")}>
          Voltar à Central de Trabalho
        </Button>
      </div>

      <div className="vendor-kpi-grid sm:grid-cols-2 xl:grid-cols-4">
        <div className="vendor-kpi-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Total vencido</p>
          <p className="vendor-kpi-value">{isLoading || isError ? "—" : summary.total}</p>
        </div>
        <div className="vendor-kpi-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Acima de 90 dias</p>
          <p className="vendor-kpi-value text-destructive">{isLoading || isError ? "—" : summary.acima90}</p>
        </div>
        <div className="vendor-kpi-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">31 a 90 dias</p>
          <p className="vendor-kpi-value text-amber-700 dark:text-amber-300">{isLoading || isError ? "—" : summary.de31a90}</p>
        </div>
        <div className="vendor-kpi-card p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Sem responsável</p>
          <p className="vendor-kpi-value">{isLoading || isError ? "—" : summary.semResponsavel}</p>
        </div>
      </div>

      <Card>
        <CardHeader className="gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <CardTitle>Fila de atrasos</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              {visible.length} {visible.length === 1 ? "atividade" : "atividades"} na visão atual
            </p>
          </div>
          <div className="vendor-filter-strip sm:grid-cols-2 xl:w-[760px] xl:grid-cols-[1.4fr_1fr_1fr]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label="Buscar atividade vencida"
                className="pl-9"
                placeholder="Buscar atividade, lead ou empresa"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <Select value={ownerFilter} onValueChange={setOwnerFilter}>
              <SelectTrigger aria-label="Filtrar por responsável"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os responsáveis</SelectItem>
                <SelectItem value="meus">Minhas atividades</SelectItem>
                <SelectItem value="sem_responsavel">Sem responsável</SelectItem>
                {users.map((person) => (
                  <SelectItem key={person.id} value={person.id}>{person.name || person.email || person.id}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={bucketFilter} onValueChange={(value) => setBucketFilter(value as "todos" | OverdueBucket)}>
              <SelectTrigger aria-label="Filtrar por tempo de atraso"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todas as faixas</SelectItem>
                <SelectItem value="ate30">{BUCKET_LABELS.ate30}</SelectItem>
                <SelectItem value="31a90">{BUCKET_LABELS["31a90"]}</SelectItem>
                <SelectItem value="acima90">{BUCKET_LABELS.acima90}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {isError ? (
            <DataLoadError
              testId="overdue-activities-error"
              title="Não foi possível carregar as atividades vencidas"
              error={error}
              fallbackMessage="A fila de atrasos não foi carregada."
              onRetry={() => refetch()}
              retrying={isFetching}
            />
          ) : isLoading ? (
            <div className="flex min-h-56 items-center justify-center text-sm text-muted-foreground">Carregando atividades vencidas…</div>
          ) : visible.length === 0 ? (
            <div className="vendor-empty-state min-h-56 p-10 text-center text-muted-foreground">
              {activities.length === 0
                ? "Nenhuma atividade vencida em aberto. A fila está limpa."
                : "Nenhuma atividade corresponde aos filtros atuais."}
            </div>
          ) : (
            <div className="divide-y">
              {visible.map((activity) => {
                const lead = leadById.get(activity.leadId);
                const days = overdueDays(activity.dataVencimento, now);
                const bucket = overdueBucket(days);
                const owner = activity.responsavelId ? userById.get(activity.responsavelId) : null;
                const archived = Boolean(lead?.excluidoEm) || !lead;

                return (
                  <div key={activity.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-center">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">{activity.titulo}</p>
                        <Badge variant={bucket === "acima90" ? "destructive" : "outline"}>
                          {days} {days === 1 ? "dia" : "dias"} de atraso
                        </Badge>
                        {archived && <Badge variant="outline" className="text-amber-700 dark:text-amber-300">Lead arquivado/indisponível</Badge>}
                        {!activity.responsavelId && <Badge variant="outline" className="text-destructive">Sem responsável</Badge>}
                      </div>
                      <p className="truncate text-sm text-muted-foreground">
                        {lead ? (
                          <>
                            {lead.nome}
                            {lead.empresa ? ` · ${lead.empresa}` : ""}
                          </>
                        ) : (
                          "Lead arquivado ou indisponível"
                        )}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Clock3 className="h-3.5 w-3.5" />
                          Venceu em {formatDateTime(activity.dataVencimento)}
                        </span>
                        <span className="flex items-center gap-1">
                          <UserRound className="h-3.5 w-3.5" />
                          {owner ?? (activity.responsavelId ? "Responsável não encontrado" : "Responsável não definido")}
                        </span>
                        <span>{originLabel(activity.origem)}{activity.origemEtapaKey ? ` · etapa ${activity.origemEtapaKey}` : ""}</span>
                      </div>
                    </div>
                    <Button variant="outline" size="sm" className="shrink-0" onClick={() => openActivity(activity)}>
                      {lead ? "Abrir lead" : "Abrir negócio"}
                      <ChevronRight className="ml-1 h-4 w-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        A conclusão exige resultado quando a atividade bloqueia avanço; o reagendamento preserva a atividade original no histórico do lead.
      </p>
    </div>
  );
}
