import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth, type CardapioServico } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { AbPage } from "@/components/ab/AbPage";
import { Button } from "@/components/ui/button";
import ServicoDialog from "@/pages/hotelaria/ab/ServicoDialog";

type Celula = { menu: string | null; pessoas: number | null; equivalentes: number | null };
type Dia = { data: string; servicos: Record<string, Celula> };
type Resposta = { inicio: string; dias: number; days: Dia[] };

const SERVICOS: Array<{ chave: CardapioServico; rotulo: string; hora: string }> = [
  { chave: "cafe_manha", rotulo: "Café da manhã", hora: "07:00" },
  { chave: "lanche_manha", rotulo: "Lanche temático", hora: "11:00" },
  { chave: "almoco", rotulo: "Almoço", hora: "11:30" },
  { chave: "lanche_tarde", rotulo: "Temática", hora: "17:00" },
  { chave: "jantar", rotulo: "Jantar", hora: "19:30" },
];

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
  const [inicio, setInicio] = useState(() => segundaISO(new Date()));
  const [dados, setDados] = useState<Resposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [aberto, setAberto] = useState<{ data: string; servico: CardapioServico; rotulo: string; pessoas: number | null; equivalentes: number | null } | null>(null);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await abFetch<Resposta>(auth, `/calendario?inicio=${encodeURIComponent(inicio)}&dias=7`));
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId, inicio]);

  return (
    <AbPage
      titulo="Calendário da operação"
      descricao="Café, lanche, almoço, temática e jantar. Abra a refeição para editar pessoas, cardápio, briefing e custo."
      erro={erro}
      carregando={carregando && !dados}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Semana de {formatarDia(inicio)} a {formatarDia(somarDias(inicio, 6))}.</p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setInicio(somarDias(inicio, -7))}><ChevronLeft className="h-4 w-4" />Anterior</Button>
          <Button variant="outline" size="sm" onClick={() => setInicio(segundaISO(new Date()))}>Hoje</Button>
          <Button variant="outline" size="sm" onClick={() => setInicio(somarDias(inicio, 7))}>Próxima<ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b bg-muted/40">
              <th className="p-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">Refeição</th>
              {(dados?.days ?? []).map((dia) => (
                <th key={dia.data} className="p-2 text-center text-xs font-medium capitalize">{formatarDia(dia.data)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SERVICOS.map((servico) => (
              <tr key={servico.chave} className="border-t">
                <th className="p-2 text-left">
                  <span className="block font-medium">{servico.rotulo}</span>
                  <span className="text-xs text-muted-foreground">{servico.hora}</span>
                </th>
                {(dados?.days ?? []).map((dia) => {
                  const celula = dia.servicos[servico.chave];
                  return (
                    <td key={`${dia.data}-${servico.chave}`} className="p-1 align-top">
                      <button
                        type="button"
                        onClick={() => setAberto({ data: dia.data, servico: servico.chave, rotulo: servico.rotulo, pessoas: celula?.pessoas ?? null, equivalentes: celula?.equivalentes ?? null })}
                        className="h-full w-full rounded-lg border border-transparent p-2 text-left transition hover:border-primary hover:bg-muted/40"
                      >
                        <span className={`block truncate text-xs font-medium ${celula?.menu ? "text-foreground" : "text-muted-foreground"}`}>
                          {celula?.menu ?? "Sem cardápio"}
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {celula?.pessoas == null ? "Sem previsão" : `${celula.pessoas} pessoas`}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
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
        />
      ) : null}
    </AbPage>
  );
}
