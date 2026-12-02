import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useUpdatePipelineStage, getListPipelineStagesQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { CheckCircle2, Circle, ClipboardList, Settings2, Plus, X, Loader2 } from "lucide-react";

type Pergunta = {
  id: string;
  texto: string;
  obrigatoria?: boolean;
  iaPodeResponder?: boolean;
  exigeConfirmacaoHumana?: boolean;
  geraAtividade?: boolean;
  campoDestino?: string | null;
  objetivo?: string | null;
  tipo?: "texto" | "sim_nao" | "numero" | "data" | "opcoes";
  ordem?: number;
};
type FollowupConfig = {
  ativo?: boolean;
  objetivo?: string;
  modo?: "automatico" | "gerar_aprovar" | "somente_sugestao";
  atrasoInicialMinutos?: number;
  intervaloMinimoMinutos?: number;
  maxTentativas?: number;
  pararAoResponder?: boolean;
  priorizarLacunasDaEtapa?: boolean;
  priorizarRiscoAtual?: boolean;
};

type Stage = {
  id: string;
  key: string;
  label: string;
  perguntas?: Pergunta[] | null;
  acompanhamentoConfig?: FollowupConfig | null;
};

function slug(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").slice(0, 30) || "pergunta";
}

export function StageQuestionsPanel({
  tenantId,
  stage,
  answers,
  onSaveAnswers,
  saving,
}: {
  tenantId: string;
  stage: Stage | undefined;
  answers: Record<string, string>;
  onSaveAnswers: (next: Record<string, string>) => void;
  saving?: boolean;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { isEffectiveAdmin } = useAuth();
  const updateStage = useUpdatePipelineStage();

  const [draft, setDraft] = useState<Record<string, string>>(answers);
  useEffect(() => { setDraft(answers); }, [stage?.id, answers]);

  const [editing, setEditing] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [editList, setEditList] = useState<Pergunta[]>(stage?.perguntas ?? []);
  const [newQuestion, setNewQuestion] = useState("");
  const [followupConfig, setFollowupConfig] = useState<FollowupConfig>(stage?.acompanhamentoConfig ?? {});
  useEffect(() => {
    setEditing(false);
    setShowAll(false);
    setNewQuestion("");
  }, [tenantId, stage?.id]);

  function beginEditing() {
    setEditList(stage?.perguntas ?? []);
    setFollowupConfig(stage?.acompanhamentoConfig ?? {});
    setNewQuestion("");
    setEditing(true);
  }

  useEffect(() => {
    if (!isEffectiveAdmin && editing) setEditing(false);
  }, [isEffectiveAdmin, editing]);

  if (!stage) return null;
  const perguntas = stage.perguntas ?? [];
  const answeredCount = perguntas.filter((p) => draft[p.id]?.trim()).length;
  const pendentes = perguntas.filter((p) => !draft[p.id]?.trim());
  // Guiado: mostra só as duas próximas lacunas; "Ver todas" libera a lista completa.
  const visiblePerguntas = showAll ? perguntas : (pendentes.length > 0 ? pendentes : perguntas).slice(0, 2);

  function commitAnswer(id: string, value: string) {
    const next = { ...draft, [id]: value };
    setDraft(next);
    onSaveAnswers(next);
  }

  function renderAnswer(p: Pergunta) {
    const value = draft[p.id] ?? "";
    const describedBy = p.objetivo ? `q-obj-${p.id}` : undefined;
    switch (p.tipo) {
      case "sim_nao":
        return (
          <div role="group" aria-label={p.texto} className="flex gap-1.5">
            {([["sim", "Sim"], ["nao", "Não"]] as const).map(([option, label]) => (
              <button
                key={option}
                type="button"
                aria-pressed={value === option}
                onClick={() => commitAnswer(p.id, value === option ? "" : option)}
                className={`h-8 min-w-[64px] rounded-md border px-3 text-xs font-medium transition-colors ${value === option ? "border-primary bg-primary/10 text-primary" : "border-border/70 bg-background text-muted-foreground hover:bg-muted"}`}
              >
                {label}
              </button>
            ))}
          </div>
        );
      case "numero":
        return (
          <Input
            id={`q-${p.id}`}
            aria-describedby={describedBy}
            type="number"
            inputMode="decimal"
            value={value}
            onChange={(e) => setDraft((prev) => ({ ...prev, [p.id]: e.target.value }))}
            onBlur={(e) => commitAnswer(p.id, e.target.value)}
            placeholder="Adicionar resposta…"
            className="h-8 text-sm"
          />
        );
      case "data":
        return (
          <Input
            id={`q-${p.id}`}
            aria-describedby={describedBy}
            type="date"
            value={value}
            onChange={(e) => setDraft((prev) => ({ ...prev, [p.id]: e.target.value }))}
            onBlur={(e) => commitAnswer(p.id, e.target.value)}
            className="h-8 text-sm"
          />
        );
      default:
        return (
          <Textarea
            id={`q-${p.id}`}
            aria-describedby={describedBy}
            value={value}
            onChange={(e) => setDraft((prev) => ({ ...prev, [p.id]: e.target.value }))}
            onBlur={(e) => commitAnswer(p.id, e.target.value)}
            rows={1}
            className="h-8 min-h-8 resize-none py-1.5 text-sm transition-[height] focus:h-14 focus:min-h-14"
            placeholder="Adicionar resposta…"
          />
        );
    }
  }

  function saveQuestionSet() {
    if (!stage || !isEffectiveAdmin || updateStage.isPending) return;
    updateStage.mutate(
      { tenantId, id: stage.id, data: { perguntas: editList, acompanhamentoConfig: followupConfig } as any },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListPipelineStagesQueryKey(tenantId) });
          qc.invalidateQueries({ queryKey: ["pipeline-stages", tenantId] });
          toast({ title: "Padrão de perguntas da etapa salvo." });
          setEditing(false);
        },
        onError: () => toast({ title: "Erro ao salvar perguntas", variant: "destructive" }),
      },
    );
  }

  if (!editing && perguntas.length === 0) {
    return (
      <Card data-testid="card-stage-questions" className="border-border/70 shadow-sm">
        <CardContent className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="rounded-md bg-muted p-1.5"><ClipboardList className="h-4 w-4 text-muted-foreground" /></div>
            <div className="min-w-0">
              <p className="text-sm font-medium">{stage.label}</p>
              <p className="truncate text-xs text-muted-foreground">Sem perguntas obrigatórias nesta etapa.</p>
            </div>
          </div>
          {isEffectiveAdmin && (
            <Button size="sm" variant="ghost" className="h-7 w-fit shrink-0 gap-1 px-2 text-xs text-muted-foreground" onClick={beginEditing}>
              <Settings2 className="h-3.5 w-3.5" />
              Configurar perguntas
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card data-testid="card-stage-questions" className="border-border/70 shadow-sm">
      <CardHeader className="px-4 pb-2 pt-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              <ClipboardList className="h-4 w-4 text-primary" />
              <span>Perguntas da etapa</span>
              {perguntas.length > 0 && (
                <Badge variant={answeredCount === perguntas.length ? "outline" : "secondary"} className="h-5 px-1.5 text-[11px]">
                  {answeredCount}/{perguntas.length}
                </Badge>
              )}
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              {stage.label} · registre somente o que ajuda a conduzir o próximo passo.
            </p>
          </div>
          {isEffectiveAdmin && (
            <Button size="sm" variant="ghost" className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground" onClick={() => editing ? setEditing(false) : beginEditing()}>
              <Settings2 className="h-3.5 w-3.5" />
              Editar perguntas
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-3 pt-1">
        {editing ? (
          <div className="space-y-2">
            <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
              Esta configuração é o padrão desta etapa para o tenant. Somente administradores podem alterá-la.
              Respostas já registradas nos negócios são preservadas quando o modelo é atualizado.
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
              Esta configuração é o padrão desta etapa para o tenant. Somente administradores podem alterá-la.
              Respostas já registradas nos negócios são preservadas quando o modelo é atualizado.
            </div>
            {editList.map((p, i) => (
              <div key={p.id} className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] font-semibold text-muted-foreground">{i + 1}</span>
                <Input
                  value={p.texto}
                  onChange={(e) => setEditList((prev) => prev.map((q, idx) => idx === i ? { ...q, texto: e.target.value } : q))}
                  className="h-8 text-sm"
                />
                <button type="button" onClick={() => setEditList((prev) => prev.filter((_, idx) => idx !== i))} className="shrink-0 text-muted-foreground hover:text-destructive">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-dashed text-[11px] text-muted-foreground">+</span>
              <Input
                value={newQuestion}
                onChange={(e) => setNewQuestion(e.target.value)}
                placeholder="Nova pergunta desta etapa"
                className="h-8 text-sm"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newQuestion.trim()) {
                    setEditList((prev) => [...prev, { id: slug(newQuestion) + "_" + Date.now().toString(36), texto: newQuestion.trim() }]);
                    setNewQuestion("");
                  }
                }}
              />
              <Button
                type="button" size="sm" variant="outline" className="h-8 shrink-0 gap-1"
                disabled={!newQuestion.trim()}
                onClick={() => { setEditList((prev) => [...prev, { id: slug(newQuestion) + "_" + Date.now().toString(36), texto: newQuestion.trim() }]); setNewQuestion(""); }}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="mt-4 rounded-lg border border-border/70 bg-muted/20 p-3">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold">Acompanhamento inteligente da etapa</p>
                  <p className="text-[11px] text-muted-foreground">O Vendi usa lacunas, risco e próxima melhor ação para definir o objetivo do follow-up.</p>
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <Checkbox
                    checked={followupConfig.ativo === true}
                    onCheckedChange={(checked) => setFollowupConfig((prev) => ({ ...prev, ativo: checked === true }))}
                  />
                  Ativo
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label className="text-[11px]">Modo</Label>
                  <Select
                    value={followupConfig.modo ?? "gerar_aprovar"}
                    onValueChange={(value) => setFollowupConfig((prev) => ({ ...prev, modo: value as FollowupConfig["modo"] }))}
                  >
                    <SelectTrigger className="mt-1 h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gerar_aprovar">IA gera e humano aprova</SelectItem>
                      <SelectItem value="somente_sugestao">Somente sugestão</SelectItem>
                      <SelectItem value="automatico">Automático</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-[11px]">Objetivo padrão</Label>
                  <Input
                    className="mt-1 h-8 text-xs"
                    value={followupConfig.objetivo ?? ""}
                    placeholder="Ex.: confirmar decisor e próximo passo"
                    onChange={(e) => setFollowupConfig((prev) => ({ ...prev, objetivo: e.target.value }))}
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Atraso inicial (min.)</Label>
                  <Input
                    type="number"
                    min={0}
                    className="mt-1 h-8 text-xs"
                    value={followupConfig.atrasoInicialMinutos ?? 1440}
                    onChange={(e) => setFollowupConfig((prev) => ({ ...prev, atrasoInicialMinutos: Math.max(0, Number(e.target.value) || 0) }))}
                  />
                </div>
                <div>
                  <Label className="text-[11px]">Intervalo mínimo (min.)</Label>
                  <Input
                    type="number"
                    min={60}
                    className="mt-1 h-8 text-xs"
                    value={followupConfig.intervaloMinimoMinutos ?? 1440}
                    onChange={(e) => setFollowupConfig((prev) => ({ ...prev, intervaloMinimoMinutos: Math.max(60, Number(e.target.value) || 60) }))}
                  />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-4">
                <label className="flex items-center gap-2 text-[11px]">
                  <Checkbox
                    checked={followupConfig.priorizarLacunasDaEtapa !== false}
                    onCheckedChange={(checked) => setFollowupConfig((prev) => ({ ...prev, priorizarLacunasDaEtapa: checked === true }))}
                  />
                  Priorizar perguntas/lacunas
                </label>
                <label className="flex items-center gap-2 text-[11px]">
                  <Checkbox
                    checked={followupConfig.priorizarRiscoAtual !== false}
                    onCheckedChange={(checked) => setFollowupConfig((prev) => ({ ...prev, priorizarRiscoAtual: checked === true }))}
                  />
                  Considerar Saúde/Risco
                </label>
                <label className="flex items-center gap-2 text-[11px]">
                  <Checkbox
                    checked={followupConfig.pararAoResponder !== false}
                    onCheckedChange={(checked) => setFollowupConfig((prev) => ({ ...prev, pararAoResponder: checked === true }))}
                  />
                  Replanejar quando cliente responder
                </label>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" disabled={updateStage.isPending} onClick={saveQuestionSet}>
                {updateStage.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                Salvar perguntas
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancelar</Button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              {visiblePerguntas.map((p) => {
                const index = perguntas.indexOf(p);
                const answered = Boolean(draft[p.id]?.trim());
                const labelled = p.tipo === "numero" || p.tipo === "data" || !p.tipo || p.tipo === "texto" || p.tipo === "opcoes";
                return (
                  <div key={p.id} className="rounded-lg border border-border/60 bg-background px-2.5 py-2">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-primary/[0.08] text-[10px] font-semibold text-primary">
                        {index + 1}
                      </span>
                      <span className="mt-1 shrink-0">
                        {answered
                          ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" />
                          : <Circle className="h-3.5 w-3.5 text-muted-foreground/50" />}
                      </span>
                      <div className="min-w-0 flex-1 lg:grid lg:grid-cols-[minmax(220px,0.9fr)_minmax(260px,1.1fr)] lg:items-start lg:gap-3">
                        <div className="min-w-0">
                          <label htmlFor={labelled ? `q-${p.id}` : undefined} className="block text-xs font-medium leading-snug text-foreground">
                            {p.texto}
                            {p.obrigatoria && <span className="ml-1 text-primary" aria-hidden="true">*</span>}
                          </label>
                          {p.objetivo && <p id={`q-obj-${p.id}`} className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{p.objetivo}</p>}
                        </div>
                        <div className="mt-1.5 min-w-0 lg:mt-0">{renderAnswer(p)}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex min-h-4 flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>{answeredCount === perguntas.length ? "Etapa respondida." : `${perguntas.length - answeredCount} pendente(s).`}</span>
              <div className="flex items-center gap-3">
                {saving && <span className="flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />Salvando…</span>}
                {perguntas.length > 2 && (
                  <button type="button" onClick={() => setShowAll((value) => !value)} className="font-medium text-primary hover:underline">
                    {showAll ? "Mostrar menos" : `Ver todas (${perguntas.length})`}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
