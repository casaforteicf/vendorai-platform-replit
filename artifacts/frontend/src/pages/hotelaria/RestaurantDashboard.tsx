import { useEffect, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, BookOpen, CalendarDays, ClipboardList, ShoppingCart, UtensilsCrossed } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import RestaurantModulesNav from "./RestaurantModulesNav";

type Counts = { fichas: number; cardapios: number; insumos: number; ordens: number };
type Key = keyof Counts;
type State = Partial<Record<Key, { value: number } | { error: true }>>;
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const openStatuses = ["sugerida", "aprovada", "pendente_entrega", "parcialmente_recebida"];

export default function RestaurantDashboard() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const [snapshot, setSnapshot] = useState<{ scope: string; data: State }>({ scope: "", data: {} });
  const [retry, setRetry] = useState(0);
  const date = today();
  const scope = tenantId + ":" + date + ":" + retry;
  const data = snapshot.scope === scope && token ? snapshot.data : {};
  useEffect(() => {
    if (!tenantId || !token) return;
    const controller = new AbortController();
    const base = "/api/tenants/" + encodeURIComponent(tenantId);
    const endpoints: Record<Key, string> = {
      fichas: "/ab/fichas-tecnicas",
      cardapios: "/ab/cardapios?data=" + date,
      insumos: "/ab/insumos",
      ordens: "/ab/ordens-compra",
    };
    setSnapshot({ scope, data: {} });
    for (const key of Object.keys(endpoints) as Key[]) {
      void (async () => {
        let result: NonNullable<State[Key]>;
        try {
          const response = await fetch(base + endpoints[key], { headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: controller.signal });
          if (!response.ok) throw new Error("HTTP " + response.status);
          const body = await response.json();
          const rows = body[key];
          if (!Array.isArray(rows)) throw new Error("Formato inválido");
          const value = key === "fichas" ? rows.filter(row => row.ativo === true).length : key === "ordens" ? rows.filter(row => openStatuses.includes(row.status)).length : rows.length;
          result = { value };
        } catch {
          result = { error: true };
        }
        if (!controller.signal.aborted) setSnapshot(previous => previous.scope === scope ? { scope, data: { ...previous.data, [key]: result } } : previous);
      })();
    }
    return () => controller.abort();
  }, [tenantId, token, date, scope]);

  const metrics = [
    { key: "fichas", title: "Fichas técnicas ativas", icon: BookOpen, href: "/hotelaria/restaurante/receitas" },
    { key: "cardapios", title: "Cardápios de hoje", icon: CalendarDays, href: "/hotelaria/restaurante/cardapios" },
    { key: "insumos", title: "Insumos cadastrados", icon: UtensilsCrossed, href: "/hotelaria/restaurante/ingredientes" },
    { key: "ordens", title: "Ordens de compra abertas", icon: ShoppingCart, href: "/hotelaria/restaurante/compras" },
  ] as const;
  const errors = metrics.filter(metric => data[metric.key] && "error" in data[metric.key]!);
  const priorities = metrics.filter(metric => {
    const item = data[metric.key];
    return item && "value" in item && (metric.key === "ordens" ? item.value > 0 : item.value === 0);
  });
  return (
    <main className="w-full min-w-0 space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hotelaria · Alimentos e bebidas</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Visão gerencial do restaurante</h1>
          <p className="text-sm text-muted-foreground">Acompanhe o planejamento, os suprimentos e as prioridades da operação.</p>
        </div>
        <button type="button" onClick={() => setRetry(value => value + 1)} className="rounded-lg border px-3 py-2 text-sm hover:bg-muted">Atualizar dados</button>
      </header>
      <RestaurantModulesNav />
      {!tenantId || !token ? <p role="status" className="text-sm text-muted-foreground">Aguardando contexto de acesso ao hotel.</p> : null}
      {errors.length > 0 && <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/40 p-3 text-sm"><AlertTriangle className="h-5 w-5 shrink-0" /><span>Não foi possível consultar: {errors.map(metric => metric.title).join(", ")}. Atualize os dados para tentar novamente.</span></div>}
      <section aria-label="Indicadores operacionais" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map(metric => {
          const item = data[metric.key];
          const Icon = metric.icon;
          return <Link key={metric.key} href={metric.href} className="rounded-xl border bg-card p-4 transition hover:border-primary/50">
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground"><span>{metric.title}</span><Icon className="h-5 w-5 text-primary" /></div>
            <p className="mt-3 text-3xl font-semibold tabular-nums">{item && "value" in item ? item.value : "—"}</p>
            <p className="mt-1 text-xs text-muted-foreground">{!item ? "Aguardando consulta" : "error" in item ? "Indisponível" : "Dados consultados"}</p>
          </Link>;
        })}
      </section>
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Prioridades operacionais</h2>
          <p className="mt-1 text-sm text-muted-foreground">Alertas baseados exclusivamente nas consultas disponíveis.</p>
          <div className="mt-4 space-y-2">
            {priorities.map(metric => <Link key={metric.key} href={metric.href} className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm hover:bg-muted"><span>{metric.key === "ordens" ? "Revisar ordens de compra abertas" : "Conferir " + metric.title.toLowerCase()}</span><ClipboardList className="h-4 w-4 shrink-0" /></Link>)}
            {priorities.length === 0 && <p className="text-sm text-muted-foreground">{metrics.every(metric => data[metric.key] && "value" in data[metric.key]!) ? "Nenhuma pendência detectada nestes quatro indicadores." : "Consultas incompletas; não é possível concluir a análise."}</p>}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Planejamento e resultado</h2>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {[
              ["Ocupação e demanda", "/hotelaria/restaurante/ocupacao"],
              ["Produção do dia", "/hotelaria/restaurante/briffing"],
              ["Recebimentos", "/hotelaria/restaurante/recebimento"],
              ["CMV e custos", "/hotelaria/restaurante/cmv"],
            ].map(([label, href]) => <Link key={href} href={href} className="rounded-lg border p-3 text-sm hover:bg-muted">{label}<span className="mt-1 block text-xs text-muted-foreground">Consultar módulo</span></Link>)}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Os indicadores consolidados de ocupação, estoque, CMV e produção ainda não estão integrados neste painel.</p>
        </div>
      </section>
    </main>
  );
}
