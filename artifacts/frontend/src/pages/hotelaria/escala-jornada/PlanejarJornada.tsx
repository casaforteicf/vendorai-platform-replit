import { useEffect, useMemo, useState } from "react";
import { chaveData, diasNoMes, rotuloDia, type EscalaState } from "@/lib/escala-ab";
import {
  otimizarJornadaDia,
  otimizarJornadaPeriodo,
  type AjusteJornada,
  type MetricasJornada,
  type PropostaJornada,
  type PropostaJornadaDia,
} from "@/lib/escala-jornada";

type Props = {
  estado: EscalaState;
  d: number;
  hoje: string;
  bloqueado: boolean;
  aplicar: (estado: EscalaState) => void;
  iniciarAutomatico?: boolean;
  onIniciado?: () => void;
};

type PropostaVista =
  | { escopo: "dia"; resultado: PropostaJornadaDia; base: EscalaState }
  | { escopo: "periodo"; resultado: PropostaJornada; base: EscalaState };

function minPessoa(valor: number) {
  return `${Math.round(valor).toLocaleString("pt-BR")} min-pessoa`;
}

function dataBR(data: string) {
  return data.split("-").reverse().join("/");
}

function ListaAjustes({ ajustes }: { ajustes: AjusteJornada[] }) {
  if (!ajustes.length) {
    return <p className="text-xs text-slate-600">Nenhuma alteração de horário foi necessária neste recorte.</p>;
  }
  return (
    <div className="space-y-2">
      {ajustes.map((a, i) => (
        <div key={`${a.staffIndex}-${i}`} className="rounded border p-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>{a.nome}</b>
            <span className="text-xs text-slate-600">{a.setor} · {a.turno}</span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Antes: {a.de.inicio}–{a.de.fim}{a.de.pausa ? ` · intervalo ${a.de.pausa}–${a.de.volta}` : ""}
          </p>
          <p className="text-xs text-slate-600">
            Depois: {a.para.inicio}–{a.para.fim}{a.para.pausa ? ` · intervalo ${a.para.pausa}–${a.para.volta}` : ""}
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {a.mudancas.map((m, j) => (
              <span key={j} className="rounded-full border px-2 py-0.5 text-xs">{m}</span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TabelaSetores({ antes, depois }: { antes: MetricasJornada; depois: MetricasJornada }) {
  return (
    <div className="overflow-auto">
      <table className="w-full min-w-[520px] text-left text-xs">
        <thead>
          <tr className="border-b text-slate-500">
            <th className="py-1 pr-2">Setor</th>
            <th className="py-1 pr-2 text-right">Sem cobertura</th>
            <th className="py-1 pr-2 text-right">Pico de falta</th>
            <th className="py-1 text-right">Cobertura</th>
          </tr>
        </thead>
        <tbody>
          {antes.porSetor.map((setor, i) => {
            const depoisSetor = depois.porSetor[i] ?? setor;
            const melhorou = depoisSetor.falta < setor.falta;
            return (
              <tr key={setor.setor} className="border-b last:border-0">
                <td className="py-1 pr-2 font-medium">{setor.setor}</td>
                <td className={`py-1 pr-2 text-right ${melhorou ? "text-emerald-700" : ""}`}>
                  {minPessoa(setor.falta)} → {minPessoa(depoisSetor.falta)}
                </td>
                <td className="py-1 pr-2 text-right">{setor.picoFalta} → {depoisSetor.picoFalta}</td>
                <td className="py-1 text-right">{setor.cobertura.toFixed(1)}% → {depoisSetor.cobertura.toFixed(1)}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function PlanejarJornada({
  estado, d, hoje, bloqueado, aplicar, iniciarAutomatico = false, onIniciado,
}: Props) {
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [proposta, setProposta] = useState<PropostaVista | null>(null);
  const totalDias = diasNoMes(estado.start);
  const dataAtual = chaveData(estado, d);
  const diaPassado = dataAtual < hoje;
  const diasFuturos = useMemo(() => {
    const lista: number[] = [];
    for (let i = 0; i < totalDias; i++) {
      if (chaveData(estado, i) >= hoje) lista.push(i);
    }
    return lista;
  }, [estado, totalDias, hoje]);
  const mesAtual = estado.start.slice(0, 7) === hoje.slice(0, 7);
  const labelPeriodo = mesAtual ? "Otimizar de hoje até o fim do mês" : "Otimizar o mês inteiro";

  useEffect(() => {
    setProposta((atual) => (atual && atual.base !== estado ? null : atual));
  }, [estado]);

  function pedir(escopo: "dia" | "periodo") {
    if (escopo === "dia" && diaPassado) {
      setErro("Selecione hoje ou uma data futura para ajustar horários.");
      return;
    }
    if (escopo === "periodo" && !diasFuturos.length) {
      setErro("Não há dias futuros neste período para otimizar.");
      return;
    }
    setErro(null);
    setCarregando(true);
    setProposta(null);
    window.setTimeout(() => {
      try {
        if (escopo === "dia") {
          const resultado = otimizarJornadaDia(estado, d);
          setProposta({ escopo, resultado, base: estado });
        } else {
          const resultado = otimizarJornadaPeriodo(estado, diasFuturos);
          setProposta({ escopo, resultado, base: estado });
        }
      } catch (falha) {
        setErro(falha instanceof Error ? falha.message : String(falha));
      } finally {
        setCarregando(false);
      }
    }, 20);
  }

  useEffect(() => {
    if (!iniciarAutomatico) return;
    onIniciado?.();
    pedir("periodo");
  }, [iniciarAutomatico]);

  function aplicarProposta() {
    if (!proposta || bloqueado) return;
    const quantidade = proposta.escopo === "dia" ? proposta.resultado.ajustes.length : proposta.resultado.ajustesTotal;
    const dias = proposta.escopo === "dia"
      ? (proposta.resultado.ajustes.length ? 1 : 0)
      : proposta.resultado.dias.filter((dia) => dia.ajustes.length > 0).length;
    if (!quantidade) return;
    if (!window.confirm(`Aplicar ${quantidade} ajuste(s) de horário em ${dias} dia(s) ao rascunho? A jornada líquida, os dias de folga e as metas não são alterados.`)) return;
    const novo = proposta.resultado.estado;
    setProposta(null);
    aplicar(novo);
  }

  const resultado = proposta?.resultado ?? null;
  const quantidadeDia = proposta?.escopo === "dia" ? proposta.resultado.ajustes.length : 0;
  const quantidadePeriodo = proposta?.escopo === "periodo" ? proposta.resultado.ajustesTotal : 0;
  const quantidade = proposta?.escopo === "dia" ? quantidadeDia : quantidadePeriodo;
  const diasComAjustes = proposta?.escopo === "periodo"
    ? proposta.resultado.dias.filter((dia) => dia.ajustes.length > 0).length
    : (quantidadeDia > 0 ? 1 : 0);
  const picoPeriodo = proposta?.escopo === "periodo"
    ? proposta.resultado.dias.reduce<{ data: string; hora: string; total: number } | null>((melhor, dia) => {
        if (!dia.pico) return melhor;
        if (!melhor || dia.pico.total > melhor.total) return { data: dia.data, ...dia.pico };
        return melhor;
      }, null)
    : null;

  return (
    <section id="pensar-escala" aria-labelledby="titulo-pensar-escala" className="my-3 space-y-3 rounded-xl border bg-white p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <strong id="titulo-pensar-escala">Pensar escala · horários e picos</strong>
          <p className="mt-1 text-xs text-slate-600">
            Usa as metas atuais de ocupação e matriz como número necessário por turno. Ajusta entrada, intervalo e saída de quem já trabalha no dia
            para aproximar a equipe da demanda a cada faixa, sem mudar folgas, metas, jornada líquida ou duração do intervalo.
            O turno nunca começa antes da abertura do setor nem termina depois do fechamento. Nada é aplicado sem sua confirmação.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="esc-btn esc-btn--primary" disabled={carregando || !diasFuturos.length || diaPassado} onClick={() => pedir("dia")}>
            {carregando ? "Analisando…" : `Otimizar horários de ${rotuloDia(estado, d)}`}
          </button>
          <button type="button" className="esc-btn" disabled={carregando || !diasFuturos.length} onClick={() => pedir("periodo")}>
            {labelPeriodo}
          </button>
        </div>
      </div>

      {diaPassado && <p className="rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">O dia selecionado já passou. Escolha hoje ou uma data futura para ajustar horários.</p>}
      {erro && <p role="alert" className="rounded border border-red-200 bg-red-50 p-2 text-red-800">{erro}</p>}
      {carregando && <p role="status" className="rounded border border-sky-200 bg-sky-50 p-2 text-xs text-sky-900">Cruzando demanda, picos e jornada disponível…</p>}

      {!proposta && !carregando && !erro && (
        <p className="text-xs text-slate-600">
          O motor avalia cada faixa de 10 minutos: primeiro reduz o tempo sem cobertura e a falta simultânea nos picos;
          depois reduz o excesso de equipe. Lacunas que ainda precisarem de mais gente podem ser tratadas na
          <b> Composição inteligente</b> abaixo, com folgas e extras.
        </p>
      )}

      {proposta && resultado && (
        <>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded border p-2">
              <p className="text-xs text-slate-500">Tempo sem cobertura</p>
              <strong>{minPessoa(resultado.antes.falta)} → {minPessoa(resultado.depois.falta)}</strong>
            </div>
            <div className="rounded border p-2">
              <p className="text-xs text-slate-500">Maior falta simultânea</p>
              <strong>{resultado.antes.picoFalta} → {resultado.depois.picoFalta}</strong>
            </div>
            <div className="rounded border p-2">
              <p className="text-xs text-slate-500">Cobertura da demanda</p>
              <strong>{resultado.antes.cobertura.toFixed(1)}% → {resultado.depois.cobertura.toFixed(1)}%</strong>
            </div>
            <div className="rounded border p-2">
              <p className="text-xs text-slate-500">Ajustes propostos</p>
              <strong>{quantidade} {quantidade === 1 ? "pessoa" : "pessoas"}{proposta.escopo === "periodo" ? ` em ${diasComAjustes} dia(s)` : ""}</strong>
            </div>
          </div>

          <p className="text-xs text-slate-600">
            {proposta.escopo === "dia"
              ? <>Dia analisado: <b>{rotuloDia(estado, d)}</b>. Pico de demanda: <b>{proposta.resultado.pico ? `${proposta.resultado.pico.total} às ${proposta.resultado.pico.hora}` : "sem demanda"}</b>.</>
              : <>Elaborado de hoje ({dataBR(hoje)}) até o fim do mês. Pico de demanda do recorte: <b>{picoPeriodo ? `${picoPeriodo.total} às ${picoPeriodo.hora} em ${picoPeriodo.data}` : "sem demanda"}</b>.</>}
          </p>

          <div className="rounded border p-2">
            <strong className="text-xs">Antes e depois por setor</strong>
            <div className="mt-1">
              <TabelaSetores antes={resultado.antes} depois={resultado.depois} />
            </div>
          </div>

          {quantidade === 0 ? (
            <p className="rounded border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-900">
              Nenhum ajuste necessário para este recorte com as regras atuais.
            </p>
          ) : (
            <div className="rounded border p-2">
              <strong className="text-xs">Ajustes sugeridos</strong>
              {proposta.escopo === "dia" && <div className="mt-2"><ListaAjustes ajustes={proposta.resultado.ajustes} /></div>}
              {proposta.escopo === "periodo" && (
                <div className="mt-2 space-y-2">
                  {proposta.resultado.dias.filter((dia) => dia.ajustes.length > 0).map((dia) => (
                    <details key={dia.d} className="rounded border p-2">
                      <summary className="cursor-pointer text-xs">
                        <b>{rotuloDia(estado, dia.d)}</b> · {dia.ajustes.length} ajuste(s) · sem cobertura {minPessoa(dia.antes.falta)} → {minPessoa(dia.depois.falta)}
                      </summary>
                      <div className="mt-2"><ListaAjustes ajustes={dia.ajustes} /></div>
                    </details>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="esc-btn esc-btn--primary" disabled={bloqueado || quantidade === 0} onClick={aplicarProposta}>
              Aplicar ajustes ao rascunho
            </button>
            <button type="button" className="esc-btn" onClick={() => setProposta(null)}>Descartar</button>
            {bloqueado && <span className="text-xs text-slate-600">A aplicação exige um rascunho editável e sem conflito de versão.</span>}
          </div>
        </>
      )}
    </section>
  );
}
