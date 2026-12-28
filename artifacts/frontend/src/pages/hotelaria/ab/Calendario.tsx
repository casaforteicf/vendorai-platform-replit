import { urlRevisao } from "./datas-revisao";
import AgendaCardapios from "./AgendaCardapios";
import { totalHospedes } from "./resumoRestaurante";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  type AbAuth,
  type CardapioServico,
} from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarNumero, mensagemApi } from "@/lib/ab/http";
import { hojeISO } from "@/lib/ab/datas";
import { useServicosRefeicao } from "@/lib/ab/servicos";
import { useGetTenant, getGetTenantQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import ServicoDialog from "@/pages/hotelaria/ab/ServicoDialog";

type Celula = { menu: string | null; pessoas: number | null; equivalentes: number | null };
type Dia = { data: string; servicos: Record<string, Celula>; ocupacao?: { adultos: number | null; criancas: number | null } | null };
type Resposta = { inicio: string; dias: number; days: Dia[] };

const HORARIOS_PADRAO: Record<string, string> = {
  cafe_manha: "07:00",
  lanche_manha: "11:00",
  almoco: "11:30",
  lanche_tarde: "17:00",
  jantar: "19:30",
  refeitorio: "11:00",
  refeitorio_noite: "20:00",
  evento: "Conforme programação",
};

function segundaISO(base: Date) {
  const d = new Date(base);
  const diff = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

function formatarDia(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", weekday: "short", timeZone: "UTC" }).format(d);
}

function somarDias(iso: string, dias: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export default function Calendario() {
  const { user, token } = useAuth();
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId: user?.tenantId ?? "" }), [token, user?.tenantId]);
  const {data: hotel} = useGetTenant(auth.tenantId, {query:{
    enabled: Boolean(auth.tenantId && auth.token), queryKey: getGetTenantQueryKey(auth.tenantId), staleTime: 300000
  }});
  const [selectedDay, setSelectedDay] = useState(() => {
    const d=new URLSearchParams(window.location.search).get("data");
    return d&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))?d:hojeISO();
  });
  const [inicio, setInicio] = useState(() => segundaISO(new Date(`${selectedDay}T12:00:00`)));
  const { servicos: servicosConfigurados } = useServicosRefeicao(auth);
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [aberto, setAberto] = useState<{ data: string; servico: CardapioServico; rotulo: string; pessoas: number | null; equivalentes: number | null } | null>(null);
  const [selecionados, setSelecionados] = useState<string[]>([]);

  const versao = useRef(0);
  async function carregar() {
    const atual = ++versao.current;
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await abFetch<Resposta>(auth, `/calendario?inicio=${encodeURIComponent(inicio)}&dias=7`);
      if (atual === versao.current) setDados(resposta);
    } catch (falha) {
      if (atual === versao.current) setErro(mensagemApi(falha));
    } finally {
      if (atual === versao.current) setCarregando(false);
    }
  }

  useEffect(() => {
    setDados(null);
    void carregar();
    return () => { versao.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId, inicio]);

  function alternarDia(data: string) {
    setSelecionados((atual) => atual.includes(data) ? atual.filter((item) => item !== data) : [...atual, data].sort());
  }

  function revisarSelecao() {
    if (selecionados.length) window.location.href = urlRevisao(selecionados);
  }

  const diaAtivo = dados?.days.find((dia) => dia.data === selectedDay) ?? null;
  const diasDaSemana = dados?.days ?? [];
  const servicosAtivos = servicosConfigurados.filter((servico) => servico.ativo);
  const pessoasPrevistas = totalHospedes(diaAtivo?.ocupacao);
  const servicosComCardapio = servicosAtivos.filter((servico) => Boolean(diaAtivo?.servicos[servico.chave]?.menu)).length;
  const servicosPendentes = Math.max(0, servicosAtivos.length - servicosComCardapio);

  function resumoDia(dia: Dia) {
    const total = totalHospedes(dia.ocupacao);
    return total === null ? "Ocupação pendente" : `${formatarNumero(total)} hóspedes`;
  }

  function selecionarDia(data: string) {
    const url = new URL(window.location.href);
    url.searchParams.delete("evento");
    url.searchParams.set("data", data);
    window.history.replaceState(window.history.state, "", url);
    setSelectedDay(data);
    const segunda = segundaISO(new Date(`${data}T12:00:00`));
    if (segunda !== inicio) setInicio(segunda);
  }

  return (
    <main className="min-w-0 space-y-4" aria-label="Operação do dia">
      {erro && <p role="alert">{erro}</p>}
      {carregando && !dados && <p role="status">Carregando dados do hotel…</p>}
      <AgendaCardapios key={JSON.stringify([auth.tenantId,user?.id,selectedDay])} usuarioId={user?.id} auth={auth} hotel={hotel && "name" in hotel && typeof hotel.name==="string"?hotel.name:"Hotelaria"}
        abrirOriginal={s=>setAberto({data:selectedDay,servico:s.chave as CardapioServico,rotulo:s.rotulo,
          pessoas:diaAtivo?.servicos[s.chave]?.pessoas??null,equivalentes:diaAtivo?.servicos[s.chave]?.equivalentes??null})} data={selectedDay}
        selecionar={selecionarDia} recarregar={()=>void carregar()}
        servicos={servicosAtivos.map(s=>({chave:s.chave,rotulo:s.rotulo,horario:s.horario||HORARIOS_PADRAO[s.chave],nome:diaAtivo?.servicos[s.chave]?.menu,
          base:Number(diaAtivo?.servicos[s.chave]?.equivalentes??diaAtivo?.servicos[s.chave]?.pessoas??0)}))}/>
      <nav aria-label="Ações da agenda" className="mx-auto flex max-w-[540px] flex-wrap justify-center gap-2">
            <a
              href={`/hotelaria/restaurante/briffing/imprimir?data=${encodeURIComponent(selectedDay)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90"
            >
              Imprimir briefings do dia
            </a>
            <a className="inline-flex min-h-10 items-center rounded-md border px-3 text-sm font-medium" href={urlRevisao([selectedDay])}>
              Revisar compras deste dia
            </a>
      </nav>
      <details className="rounded-xl border bg-card p-3">
        <summary className="cursor-pointer font-semibold">Ocupação e dias da semana</summary>
      <section className="rounded-xl border bg-card p-4 shadow-sm sm:p-5" aria-label="Selecionar dia da operação">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Restaurante · operação diária</p>
            <h2 className="mt-1 text-xl font-semibold capitalize">{formatarDataBR(selectedDay)}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {diaAtivo?.ocupacao
                ? `${diaAtivo.ocupacao.adultos == null ? "Adultos não lançados" : `${diaAtivo.ocupacao.adultos} adultos`} · ${diaAtivo.ocupacao.criancas == null ? "crianças não lançadas" : `${diaAtivo.ocupacao.criancas} crianças`}`
                : "Ocupação do dia ainda não lançada"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => selecionarDia(hojeISO())}>Hoje</Button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-t pt-3" aria-label="Dias desta semana">
          {diasDaSemana.map((dia) => (
            <button
              key={dia.data}
              type="button"
              onClick={() => selecionarDia(dia.data)}
              aria-pressed={dia.data === selectedDay}
              className={`rounded-lg border px-3 py-2 text-xs font-medium capitalize transition ${dia.data === selectedDay
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "bg-background text-foreground hover:border-primary/50 hover:bg-muted"}`}
            >
              {formatarDia(dia.data)}
            </button>
          ))}

        </div>
      </section>
      </details>

      <details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">Modelos semanais, serviços configurados e previsões</summary>
      <section aria-label="Resumo da operação do dia" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs text-muted-foreground">Pessoas previstas</p>
          <strong className="mt-1 block text-2xl">{pessoasPrevistas ?? "—"}</strong>
          <span className="text-xs text-muted-foreground">{pessoasPrevistas == null ? "Ocupação pendente" : "hóspedes da data selecionada"}</span>
        </article>
        <article className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs text-muted-foreground">Serviços ativos</p>
          <strong className="mt-1 block text-2xl">{servicosAtivos.length}</strong>
          <span className="text-xs text-muted-foreground">inclui as refeições dos colaboradores</span>
        </article>
        <article className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs text-muted-foreground">Cardápios definidos</p>
          <strong className="mt-1 block text-2xl">{servicosComCardapio} <span className="text-base font-normal text-muted-foreground">/ {servicosAtivos.length}</span></strong>
          <span className="text-xs text-muted-foreground">{servicosPendentes} serviço(s) precisam de definição</span>
        </article>
        <article className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs text-muted-foreground">CMV do dia</p>
          <strong className="mt-1 block text-xl">A apurar</strong>
          <span className="text-xs text-muted-foreground">conforme fichas e custos cadastrados</span>
        </article>
      </section>

      {diaAtivo && !diaAtivo.ocupacao ? (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
          <p className="font-medium">Ocupação não lançada para este dia.</p>
          <p className="mt-1">Sem ocupação, as previsões de hóspedes e o briefing podem ficar incompletos. Lance os dados em <a className="underline" href="/hotelaria/restaurante/ocupacao">Ocupação</a>.</p>
        </div>
      ) : null}

      <section aria-label="Serviços do dia">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Serviços de {formatarDataBR(selectedDay)}</h2>
            <p className="text-sm text-muted-foreground">Abra um serviço para conferir pessoas, cardápio, briefing, produção e custo.</p>
          </div>
          <span className="text-xs text-muted-foreground">{servicosAtivos.length} serviço(s) ativo(s)</span>
        </div>
        {servicosAtivos.length === 0 ? (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Nenhum serviço ativo. Configure os serviços do restaurante.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {servicosAtivos.map((servico) => {
              const celula = diaAtivo?.servicos[servico.chave];
              const possuiCardapio = Boolean(celula?.menu);
              return (
                <article key={servico.chave} className="rounded-xl border bg-card p-4 shadow-sm transition hover:border-primary/40">
                  <button
                    type="button"
                    onClick={() => setAberto({
                      data: selectedDay,
                      servico: servico.chave as CardapioServico,
                      rotulo: servico.rotulo,
                      pessoas: celula?.pessoas ?? null,
                      equivalentes: celula?.equivalentes ?? null,
                    })}
                    className="w-full text-left"
                    aria-label={`Abrir ${servico.rotulo} de ${formatarDataBR(selectedDay)}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-primary">{servico.horario || HORARIOS_PADRAO[servico.chave] || "Horário a definir"}</p>
                        <h3 className="mt-1 text-base font-semibold">{servico.rotulo}</h3>
                      </div>
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${possuiCardapio
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"}`}>
                        {possuiCardapio ? "Cardápio definido" : "A planejar"}
                      </span>
                    </div>
                    <p className={`mt-4 min-h-10 text-sm ${possuiCardapio ? "text-foreground" : "text-muted-foreground"}`}>
                      {celula?.menu ?? "Sem cardápio definido para este serviço."}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
                      <span><b className="text-foreground">{celula?.pessoas ?? "—"}</b> pessoas previstas</span>
                      {celula?.equivalentes != null ? <span><b className="text-foreground">{celula.equivalentes}</b> adultos equivalentes</span> : null}
                    </div>
                  </button>
                  <div className="mt-3 flex items-center justify-between border-t pt-3">
                    <button
                      type="button"
                      onClick={() => setAberto({
                        data: selectedDay,
                        servico: servico.chave as CardapioServico,
                        rotulo: servico.rotulo,
                        pessoas: celula?.pessoas ?? null,
                        equivalentes: celula?.equivalentes ?? null,
                      })}
                      className="text-sm font-semibold text-primary hover:underline"
                    >
                      Abrir serviço e briefing
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      </details>
      <details className="rounded-xl border bg-card">
        <summary className="cursor-pointer list-none p-4 font-semibold">
          <span>Selecionar datas para briefings e compras</span>
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {selecionados.length ? `${selecionados.length} data(s) selecionada(s)` : "A seleção não altera a operação diária acima."}
          </span>
        </summary>
        <div className="space-y-4 border-t p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Datas de {formatarDia(inicio)} a {formatarDia(somarDias(inicio, 6))}</p>
              <p className="mt-1 text-xs text-muted-foreground">A seleção permanece ao navegar entre semanas, para montar períodos maiores.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => selecionarDia(somarDias(selectedDay, -7))}><ChevronLeft className="h-4 w-4" /> Semana anterior</Button>
              <Button variant="outline" size="sm" onClick={() => selecionarDia(hojeISO())}>Semana atual</Button>
              <Button variant="outline" size="sm" onClick={() => selecionarDia(somarDias(selectedDay, 7))}>Próxima semana <ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {diasDaSemana.map((dia) => (
              <label key={dia.data} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${selecionados.includes(dia.data) ? "border-primary bg-primary/5" : "hover:bg-muted/40"}`}>
                <input type="checkbox" checked={selecionados.includes(dia.data)} onChange={() => alternarDia(dia.data)} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium capitalize">{formatarDia(dia.data)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {resumoDia(dia)} · {" "}
                    {servicosAtivos.filter((servico) => Boolean(dia.servicos?.[servico.chave]?.menu)).length} serviço(s) com cardápio
                  </span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <Button variant="outline" size="sm" disabled={selecionados.length === 0} onClick={revisarSelecao}>
              Revisar compras selecionadas{selecionados.length ? ` (${selecionados.length})` : ""}
            </Button>
            {selecionados.length > 0 ? <Button variant="ghost" size="sm" onClick={() => setSelecionados([])}>Limpar seleção</Button> : null}
          </div>
        </div>
      </details>

      <div className="mb-3">
        <a href="/hotelaria" aria-label="Voltar ao dashboard da Hotelaria" className="inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-primary hover:bg-primary/5">
          <ArrowLeft className="h-4 w-4" /> Voltar ao dashboard
        </a>
      </div>
      {aberto ? (
        <ServicoDialog
          key={`${aberto.data}:${aberto.servico}`}
          auth={auth}
          data={aberto.data}
          servico={aberto.servico}
          rotulo={aberto.rotulo}
          previsto={aberto.pessoas}
          equivalentesPrevistos={aberto.equivalentes}
          fechar={() => setAberto(null)}
          aoSalvar={() => void carregar()}
          telaCheia
        />
      ) : null}

    </main>
  );
}
