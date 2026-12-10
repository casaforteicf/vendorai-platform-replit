import { useEffect, useState } from "react";
import { Link } from "wouter";
import { BedDouble, CalendarDays, ChevronRight, ClipboardList, ReceiptText, Upload, UtensilsCrossed, Wrench } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  carregarFonte,
  descreverFonteIndisponivel,
  estadasEmCheckIn,
  FONTES,
  NOMES_FONTE,
  reservasPrevistas,
  type EstadoFonte,
  type Fonte,
} from "./hotel-dashboard-dados";

type Room = { id: string; status: string; housekeeping_status: string };
type Booking = { id: string; status: string; arrival_date: string; departure_date: string };
type Folio = { folio_id: string; balance: string; reservation_status: string };
type Ficha = { id: string; ativo: boolean };
type Cardapio = { id: string };

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/** Texto do indicador: valor real, "carregando" ou o motivo da indisponibilidade. */
function textoIndicador(fonte: Fonte, estado: EstadoFonte<unknown>, texto: string): string {
  if (estado.estado === "ok") return texto;
  if (estado.estado === "carregando") return `${NOMES_FONTE[fonte]}: carregando…`;
  return descreverFonteIndisponivel(fonte, estado.erro);
}

export default function HotelDashboard() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const [quartos, setQuartos] = useState<EstadoFonte<Room[]>>({ estado: "carregando" });
  const [reservas, setReservas] = useState<EstadoFonte<Booking[]>>({ estado: "carregando" });
  const [contas, setContas] = useState<EstadoFonte<Folio[]>>({ estado: "carregando" });
  const [fichas, setFichas] = useState<EstadoFonte<Ficha[]>>({ estado: "carregando" });
  const [cardapios, setCardapios] = useState<EstadoFonte<Cardapio[]>>({ estado: "carregando" });
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    if (!tenantId || !token) return;
    let cancelado = false;
    const base = `/api/tenants/${encodeURIComponent(tenantId)}`;
    const headers = { Authorization: `Bearer ${token}` };
    // Cada consulta resolve (ou falha) sozinha: uma fonte indisponível não
    // zera nem descarta o resultado das demais.
    void carregarFonte<Room[]>(`${base}/hotelaria/hospedagem/quartos`, headers)
      .then((resultado) => { if (!cancelado) setQuartos(resultado); });
    void carregarFonte<Booking[]>(`${base}/hotelaria/hospedagem/reservas`, headers)
      .then((resultado) => { if (!cancelado) setReservas(resultado); });
    void carregarFonte<Folio[]>(`${base}/hotelaria/hospedagem/contas`, headers)
      .then((resultado) => { if (!cancelado) setContas(resultado); });
    void carregarFonte<{ fichas: Ficha[] }>(`${base}/ab/fichas-tecnicas`, headers)
      .then((resultado) => {
        if (cancelado) return;
        setFichas(resultado.estado === "ok"
          ? { estado: "ok", dados: resultado.dados.fichas ?? [] }
          : resultado);
      });
    void carregarFonte<{ cardapios: Cardapio[] }>(`${base}/ab/cardapios?data=${today()}`, headers)
      .then((resultado) => {
        if (cancelado) return;
        setCardapios(resultado.estado === "ok"
          ? { estado: "ok", dados: resultado.dados.cardapios ?? [] }
          : resultado);
      });
    return () => { cancelado = true; };
  }, [tenantId, token, tentativa]);

  const estados: Record<Fonte, EstadoFonte<unknown>> = { quartos, reservas, contas, fichas, cardapios };
  const indisponiveis = FONTES.filter((fonte) => estados[fonte].estado === "indisponivel");
  const carregandoTudo = FONTES.every((fonte) => estados[fonte].estado === "carregando");

  const listaQuartos = quartos.estado === "ok" ? quartos.dados : null;
  const listaReservas = reservas.estado === "ok" ? reservas.dados : null;
  const listaContas = contas.estado === "ok" ? contas.dados : null;
  const listaFichas = fichas.estado === "ok" ? fichas.dados : null;
  const listaCardapios = cardapios.estado === "ok" ? cardapios.dados : null;

  const hoje = today();
  const activeRooms = listaQuartos?.filter((room) => room.status === "active").length;
  const maintenanceRooms = listaQuartos?.filter((room) => room.status === "maintenance").length;
  const dirtyRooms = listaQuartos?.filter((room) => room.housekeeping_status !== "clean").length;
  const emCheckIn = listaReservas ? estadasEmCheckIn(listaReservas, hoje) : null;
  const previstas = listaReservas ? reservasPrevistas(listaReservas, hoje) : null;
  const openFolios = listaContas?.filter((folio) => ["reserved", "checked_in"].includes(folio.reservation_status)) ?? null;
  const openBalance = openFolios?.reduce((sum, folio) => sum + Number(folio.balance ?? 0), 0) ?? null;
  const activeFichas = listaFichas?.filter((ficha) => ficha.ativo).length;

  const cards = [
    {
      href: "/hotelaria/hospedagem",
      icon: BedDouble,
      title: "Hospedagem",
      description: "Reservas, quartos, hóspedes, conta e check-in/check-out.",
      stats: [
        textoIndicador("reservas", reservas, `${emCheckIn ?? 0} estada(s) em check-in`),
        textoIndicador("reservas", reservas, `${previstas ?? 0} reserva(s) prevista(s)`),
        textoIndicador("quartos", quartos, `${activeRooms ?? 0} quarto(s) ativo(s)`),
      ],
      nota: "Estada = reserva ocupando um quarto. Prevista = reserva sem check-in, ainda não ocupando.",
    },
    {
      href: "/hotelaria/diarias",
      icon: ReceiptText,
      title: "Diárias",
      description: "Planos tarifários, períodos especiais e cotações por noite.",
      stats: ["Tarifas por categoria", "Cálculo por período", "Sem cobrança automática"],
    },
    {
      href: "/hotelaria/restaurante",
      icon: UtensilsCrossed,
      title: "Restaurante",
      description: "Receitas, ingredientes, cardápios, briffing, compras e CMV.",
      stats: [
        textoIndicador("fichas", fichas, `${activeFichas ?? 0} ficha(s) ativa(s)`),
        textoIndicador("cardapios", cardapios, `${listaCardapios?.length ?? 0} cardápio(s) hoje`),
        "A&B completo",
      ],
    },
    {
      href: "/hotelaria/escalas",
      icon: CalendarDays,
      title: "Escalas",
      description: "Equipe, folgas, ocupação, metas por turno, extras e cobertura.",
      stats: ["5x2, 12x36 e parcial", "Metas por Pax", "Histórico versionado"],
    },
    {
      href: "/hotelaria/manutencao",
      icon: Wrench,
      title: "Manutenção",
      description: "Quartos em manutenção, governança e histórico de operações.",
      stats: [
        textoIndicador("quartos", quartos, `${maintenanceRooms ?? 0} em manutenção`),
        textoIndicador("quartos", quartos, `${dirtyRooms ?? 0} pendente(s) de limpeza`),
        "Histórico auditável",
      ],
    },
  ];

  return (
    <main className="mx-auto w-full max-w-6xl min-w-0 space-y-6 p-3 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border bg-card px-5 py-4 shadow-sm">
        <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[.12em] text-primary">Hotelaria</p>
        <h1 className="text-3xl font-semibold tracking-tight">Painel da Hotelaria</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Escolha o setor. Hospedagem e diárias cuidam da estadia; o Restaurante concentra receitas,
          ingredientes, cardápios e A&amp;B; a Manutenção cuida da disponibilidade dos quartos.
        </p>
        </div>
        <span className="rounded-full bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary">Central de operações</span>
      </header>

      {carregandoTudo && (
        <p role="status" className="rounded-lg border p-3 text-sm text-muted-foreground">Carregando indicadores do painel…</p>
      )}

      {indisponiveis.length > 0 && (
        <div role="alert" className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
          <p className="font-medium">
            {indisponiveis.length === 1
              ? `Não foi possível consultar ${NOMES_FONTE[indisponiveis[0]!].toLowerCase()}.`
              : `Não foi possível consultar ${indisponiveis.length} fontes do painel.`}
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {indisponiveis.map((fonte) => {
              const estado = estados[fonte];
              const motivo = estado.estado === "indisponivel" ? estado.erro.mensagem : "";
              return <li key={fonte}>{NOMES_FONTE[fonte]}: {motivo}</li>;
            })}
          </ul>
          <p>Os demais indicadores continuam válidos, mas podem estar desatualizados.</p>
          <button
            type="button"
            className="rounded-md border border-amber-600/40 bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted"
            onClick={() => setTentativa((atual) => atual + 1)}
          >
            Tentar novamente
          </button>
        </div>
      )}

      <section className="grid gap-4 md:grid-cols-2">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link key={card.href} href={card.href} className="group rounded-2xl border bg-card p-5 shadow-sm transition hover:border-primary/40 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-5 w-5" />
                </div>
                <ChevronRight className="h-5 w-5 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" />
              </div>
              <h2 className="mt-4 text-lg font-semibold">{card.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{card.description}</p>
              <ul className="mt-4 space-y-1 text-xs text-muted-foreground">
                {card.stats.map((stat) => <li key={stat}>• {stat}</li>)}
              </ul>
              {"nota" in card && card.nota ? <p className="mt-2 text-xs text-muted-foreground">{card.nota}</p> : null}
            </Link>
          );
        })}
      </section>

      <section className="rounded-2xl border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Resumo financeiro da estadia</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border p-4">
            <p className="text-xs text-muted-foreground">Contas abertas</p>
            <p className="mt-1 text-2xl font-semibold">{openFolios === null ? "—" : openFolios.length}</p>
            {openFolios === null && <p className="text-xs text-muted-foreground">Contas indisponíveis</p>}
          </div>
          <div className="rounded-xl border p-4">
            <p className="text-xs text-muted-foreground">Saldo em aberto</p>
            <p className="mt-1 text-2xl font-semibold">{openBalance === null ? "—" : `R$ ${openBalance.toFixed(2)}`}</p>
            {openBalance === null && <p className="text-xs text-muted-foreground">Contas indisponíveis</p>}
          </div>
          <div className="rounded-xl border p-4">
            <p className="text-xs text-muted-foreground">Quartos para limpar/inspecionar</p>
            <p className="mt-1 text-2xl font-semibold">{dirtyRooms ?? "—"}</p>
            {dirtyRooms === null && <p className="text-xs text-muted-foreground">Quartos indisponíveis</p>}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border bg-card p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Ações rápidas</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/hotelaria/hospedagem#nova-reserva" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted">
            <CalendarDays className="h-4 w-4" /> Nova reserva / check-in
          </Link>
          <Link href="/hotelaria/restaurante/cardapios" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted">
            <ClipboardList className="h-4 w-4" /> Novo cardápio
          </Link>
          <Link href="/hotelaria/restaurante/receitas/importar" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted">
            <Upload className="h-4 w-4" /> Importar receitas
          </Link>
          <Link href="/hotelaria/manutencao" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted">
            <Wrench className="h-4 w-4" /> Abrir manutenção
          </Link>
        </div>
      </section>
    </main>
  );
}
