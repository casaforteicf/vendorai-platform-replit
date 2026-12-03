import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetLeadQueryKey, getListActivitiesQueryKey } from "@workspace/api-client-react";
import { AlertTriangle, ArrowRight, CalendarClock, Loader2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";

type Briefing = {
  crm: { activeLeads: number; overdueActivities: number; upcomingActivities: number };
  overdue: Array<{ id: string; titulo: string; vencimento: string | null; leadId: string; leadNome: string | null }>;
};

function defaultDue() {
  const d = new Date(Date.now() + 86400000);
  d.setHours(9, 0, 0, 0);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function formatDue(value?: string | null) {
  if (!value) return "sem prazo";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "sem prazo";
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date);
}

export function VendiLeadPanel({
  open,
  onOpenChange,
  leadId,
  dealId,
  onAdvance,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leadId: string;
  dealId?: string | null;
  onAdvance: () => void;
}) {
  const { user, token } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [briefingError, setBriefingError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [tipo, setTipo] = useState("tarefa");
  const [due, setDue] = useState(defaultDue);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !token) return;
    let active = true;
    setLoading(true);
    setBriefingError(null);
    fetch("/api/crm/briefing", { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => {
        if (!response.ok) throw new Error("Não foi possível carregar o briefing.");
        return response.json() as Promise<Briefing>;
      })
      .then((data) => { if (active) setBriefing(data); })
      .catch((error) => { if (active) setBriefingError(error instanceof Error ? error.message : "Falha no briefing."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, token]);

  async function createActivity() {
    if (!user?.tenantId || !token || titulo.trim().length < 3) return;
    setSaving(true);
    try {
      const response = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          tenantId: user.tenantId,
          leadId,
          ...(dealId ? { dealId } : {}),
          tipo,
          titulo: titulo.trim(),
          dataVencimento: new Date(due).toISOString(),
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error ?? "Não foi possível criar a atividade.");
      }
      toast({ title: "Atividade criada pelo Vendi", description: titulo.trim() });
      setTitulo("");
      setDue(defaultDue());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getListActivitiesQueryKey(leadId) }),
        queryClient.invalidateQueries({ queryKey: getGetLeadQueryKey(leadId) }),
      ]);
    } catch (error) {
      toast({ title: "Erro ao criar atividade", description: error instanceof Error ? error.message : "Tente novamente.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            Vendi
          </DialogTitle>
          <DialogDescription>Briefing do CRM e ações deste lead, sem sair do sistema.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <section className="rounded-xl border bg-muted/20 p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Briefing</p>
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
            </div>
            {briefingError ? (
              <p className="flex items-start gap-2 text-xs text-destructive"><AlertTriangle className="mt-0.5 h-3.5 w-3.5" />{briefingError}</p>
            ) : (
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-background p-2">
                  <p className="text-lg font-semibold">{briefing?.crm.activeLeads ?? "—"}</p>
                  <p className="text-[11px] text-muted-foreground">Leads ativos</p>
                </div>
                <div className="rounded-lg bg-background p-2">
                  <p className="text-lg font-semibold text-destructive">{briefing?.crm.overdueActivities ?? "—"}</p>
                  <p className="text-[11px] text-muted-foreground">Vencidas</p>
                </div>
                <div className="rounded-lg bg-background p-2">
                  <p className="text-lg font-semibold">{briefing?.crm.upcomingActivities ?? "—"}</p>
                  <p className="text-[11px] text-muted-foreground">Próximas</p>
                </div>
              </div>
            )}
            {briefing?.overdue?.length ? (
              <ul className="mt-2 space-y-1.5">
                {briefing.overdue.slice(0, 3).map((activity) => (
                  <li key={activity.id} className="flex items-start gap-2 text-xs">
                    <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0">
                      <span className="font-medium">{activity.leadNome ?? "Lead"}</span>
                      <span className="text-muted-foreground"> · {activity.titulo} · {formatDue(activity.vencimento)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Criar atividade</p>
            <div className="grid gap-2">
              <Input value={titulo} onChange={(event) => setTitulo(event.target.value)} placeholder="Ex.: ligar para confirmar a medida" />
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[11px]">Prazo</Label>
                  <Input type="datetime-local" value={due} onChange={(event) => setDue(event.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Tipo</Label>
                  <Select value={tipo} onValueChange={setTipo}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="tarefa">Tarefa</SelectItem>
                      <SelectItem value="ligacao">Ligação</SelectItem>
                      <SelectItem value="whatsapp">WhatsApp</SelectItem>
                      <SelectItem value="reuniao">Reunião</SelectItem>
                      <SelectItem value="visita">Visita</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <Button type="button" onClick={() => void createActivity()} disabled={saving || titulo.trim().length < 3}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Criar atividade
              </Button>
            </div>
          </section>

          <section className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <div className="min-w-0">
              <p className="text-sm font-medium">Mover etapa</p>
              <p className="text-[11px] text-muted-foreground">Abre a confirmação de avanço deste lead.</p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => { onOpenChange(false); onAdvance(); }}
              disabled={!dealId}
            >
              Avançar etapa
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
