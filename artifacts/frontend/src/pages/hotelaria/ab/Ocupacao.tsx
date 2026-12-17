import { useRef, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import ImportarOcupacaoImagem from "./ImportarOcupacaoImagem";
import Importar from "./Importar";
import { CalendarDays, Printer, Save } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { formatarDataBR, hojeISO } from "@/lib/ab/datas";
import { abFetch } from "@/lib/ab/http";
import {
  excluirPrevisaoBriffing,
  CAMPOS_OCUPACAO_DIARIA,
  listarOcupacaoDiaria,
  salvarOcupacaoDiaria,
  type CampoOcupacaoDiaria,
  type OcupacaoDiariaInput,
  listarPrevisoesBriffing,
  mensagemDoErro,
  salvarPrevisaoBriffing,
  type AbAuth,
  type BriffingPrevisao,
  type CardapioServico,
} from "@/lib/ab/client";
import RestaurantModulesNav from "../RestaurantModulesNav";

type Linha = { data: string } & Record<Exclude<CardapioServico, "outro">, string>;

function somarDias(iso: string, dias: number): string {
  const data = new Date(`${iso}T12:00:00`);
  data.setDate(data.getDate() + dias);
  return data.toISOString().slice(0, 10);
}

function gerarLinhas(inicio: string): Linha[] {
  return Array.from({ length: 7 }, (_, indice) => ({
    data: somarDias(inicio, indice),
    cafe_manha: "",
    almoco: "",
    jantar: "",
    lanche_manha: "",
    lanche_tarde: "",
    refeitorio: "",
    evento: "",
  }));
}

const SERVICOS_DIA: Array<{ chave: Exclude<CardapioServico, "outro">; label: string }> = [
  { chave: "cafe_manha", label: "Café da manhã" },
  { chave: "lanche_manha", label: "Lanche da manhã" },
  { chave: "almoco", label: "Almoço" },
  { chave: "lanche_tarde", label: "Lanche da tarde" },
  { chave: "jantar", label: "Jantar" },
  { chave: "evento", label: "Eventos" },
  { chave: "refeitorio", label: "Refeitório" },
];

const ROTULOS_DIARIOS: Record<CampoOcupacaoDiaria, string> = { adultos: "Adultos (13+)", criancas: "Crianças (total)", criancas06: "Crianças 0–6 anos", criancas712: "Crianças 7–12 anos", uh: "UH ocupadas", chegadas: "Chegadas (pessoas)", saidas: "Saídas (pessoas)", funcionarios: "Funcionários", refeicoesRefeitorio: "Refeições refeitório", eventos: "Participantes de eventos", visitantes: "Visitantes", dayUse: "Day use (almoço)", passantes: "Passantes", jantarExtra: "Jantar extra" };
type LinhaDiaria = { data: string } & Record<CampoOcupacaoDiaria, string>;
function totalCriancas(linha: LinhaDiaria): string {
  return linha.criancas06 !== "" && linha.criancas712 !== "" ? String(Number(linha.criancas06) + Number(linha.criancas712)) : linha.criancas;
}
function linhasDiarias(inicio: string, registros: OcupacaoDiariaInput[]): LinhaDiaria[] {
  return gerarLinhas(inicio).map(({ data }) => {
    const registro = registros.find(item => item.data === data);
    return { data, ...Object.fromEntries(CAMPOS_OCUPACAO_DIARIA.map(campo => [campo, registro?.[campo] == null ? "" : String(registro[campo])])) } as LinhaDiaria;
  });
}
type ServicoDiario = Exclude<CardapioServico, "outro">;
function chave(data: string, servico: string): string {
  return `${data}|${servico}`;
}

export default function Ocupacao() {
  const { user } = useAuth();
  return <PeriodoOcupacao key={user?.tenantId ?? ""} />;
}

function PeriodoOcupacao() {
  const { user, token } = useAuth();
  const [versaoPrevisao, setVersaoPrevisao] = useState(0);
  const [erroDemanda, setErroDemanda] = useState(false);
  const pendentes = useRef(new Set<string>());
  useEffect(() => {
    const protegerRascunho = (event: BeforeUnloadEvent) => {
      if (!pendentes.current.size) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protegerRascunho);
    return () => window.removeEventListener("beforeunload", protegerRascunho);
  }, []);

  function confirmarDescarte() {
    return !pendentes.current.size || window.confirm("Há alterações não salvas. Deseja descartá-las e continuar?");
  }
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [location] = useLocation();
  const [modo, setModo] = useState<"manual" | "imagem" | "arquivo">(() => location.endsWith("/importar-imagem") ? "imagem" : "manual");
  const [versaoDiaria, setVersaoDiaria] = useState(0);
  const [inicio, setInicio] = useState(hojeISO());
  const [linhas, setLinhas] = useState<Linha[]>(() => gerarLinhas(hojeISO()));
  const [equivalencias, setEquivalencias] = useState<Record<string, number | null>>({});
  const [ids, setIds] = useState<Record<string, string>>({});
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [sugestoes, setSugestoes] = useState<Array<{ data: string; servico: ServicoDiario; label: string; pessoas: number; equivalentes: number | null }>>([]);
  const [escopoPrevisao, setEscopoPrevisao] = useState("");
  const [diarias, setDiarias] = useState<LinhaDiaria[]>([]);
  const [escopoDiario, setEscopoDiario] = useState("");
  const [erroDiario, setErroDiario] = useState<string | null>(null);
  const [avisoDiario, setAvisoDiario] = useState<string | null>(null);
  const [salvandoDiario, setSalvandoDiario] = useState(false);
  const escopo = tenantId + ":" + inicio;
  const fim = useMemo(() => somarDias(inicio, 6), [inicio]);

  useEffect(() => {
    let ativo = true;
    setEscopoDiario("");
    setErroDiario(null);
    if (tenantId && token) {
      void listarOcupacaoDiaria(auth, inicio, fim).then(registros => {
        if (ativo) { setDiarias(linhasDiarias(inicio, registros)); setEscopoDiario(escopo); }
      }).catch(falha => { if (ativo) setErroDiario(mensagemDoErro(falha)); });
    }
    return () => { ativo = false; };
  }, [auth, inicio, fim, escopo, tenantId, token, versaoDiaria]);

  async function salvarDiarias() {
    if (escopoDiario !== escopo || salvandoDiario || !token || !tenantId) return;
    setErroDiario(null);
    setAvisoDiario(null);
    setSalvandoDiario(true);
    try {
      const entradas = diarias.map(linha => {
        const campos = Object.fromEntries(CAMPOS_OCUPACAO_DIARIA.map(campo => {
          const bruto = linha[campo].trim();
          const valor = bruto === "" ? null : Number(bruto);
          if (valor !== null && (!Number.isInteger(valor) || valor < 0 || valor > 100000)) throw new Error("Valor inválido: " + ROTULOS_DIARIOS[campo] + " em " + linha.data);
          return [campo, valor];
        }));
        const faixa06 = campos.criancas06 as number | null;
        const faixa712 = campos.criancas712 as number | null;
        if ((faixa06 === null) !== (faixa712 === null)) throw new Error("Preencha as duas faixas de crianças ou deixe ambas vazias em " + linha.data);
        const criancas = faixa06 === null ? campos.criancas as number | null : faixa06 + faixa712!;
        return { data: linha.data, ...campos, criancas } as OcupacaoDiariaInput;
      });
      const resposta = await salvarOcupacaoDiaria(auth, entradas);
      setVersaoDiaria(atual => atual + 1);
      pendentes.current.delete("diarias");
      const avisoServidor = (resposta as { aviso?: string | null } | null)?.aviso;
      setAvisoDiario(avisoServidor
        ? String(avisoServidor)
        : "Ocupação diária salva. Café, lanche da manhã e almoço do dia seguinte usam estes hóspedes.");
    } catch (falha) { setErroDiario(mensagemDoErro(falha)); }
    finally { setSalvandoDiario(false); }
  }

  useEffect(() => {
    let ativo = true;
    setSugestoes([]);
    setErroDemanda(false);
    if (!tenantId || !token) return;
    void abFetch<{ dias: Array<{ data: string; servicos: Record<string, { sugestaoPessoas: number | null; sugestaoEquivalentes: number | null }> }> }>(auth, `/demanda?dataInicio=${inicio}&dataFim=${fim}`).then(demanda => {
      if (!ativo) return;
      setSugestoes((demanda?.dias ?? []).flatMap(dia => SERVICOS_DIA.flatMap(servico => {
        const item = dia.servicos[servico.chave];
        return item?.sugestaoPessoas == null ? [] : [{ data: dia.data, servico: servico.chave, label: servico.label, pessoas: item.sugestaoPessoas, equivalentes: item.sugestaoEquivalentes }];
      })));
    }).catch(() => { if (ativo) setErroDemanda(true); });
    return () => { ativo = false; };
  }, [auth, inicio, fim, tenantId, token, versaoDiaria]);

  useEffect(() => {
    let ativo = true;
    setEscopoPrevisao("");
    setErro(null);
    setAviso(null);
    if (!tenantId || !token) return;
    setCarregando(true);
    void listarPrevisoesBriffing(auth, { de: inicio, ate: fim }).then(previsoes => {
      if (!ativo) return;
      const mapa = new Map<string, BriffingPrevisao>(previsoes.map((item) => [chave(item.data, item.servico), item]));
      const novosIds: Record<string, string> = {};
      const novasEquivalencias: Record<string, number | null> = {};
      const novasLinhas = gerarLinhas(inicio).map((linha) => {
        const atualizada = { ...linha };
        for (const servico of SERVICOS_DIA) {
          const previsao = mapa.get(chave(linha.data, servico.chave));
          if (previsao) {
            atualizada[servico.chave] = String(previsao.ocupacao);
            novosIds[chave(linha.data, servico.chave)] = previsao.id;
            novasEquivalencias[chave(linha.data, servico.chave)] = previsao.adultosEquivalentes == null ? null : Number(previsao.adultosEquivalentes);
          }
        }
        return atualizada;
      });
      setLinhas(novasLinhas);
      setIds(novosIds);
      setEquivalencias(novasEquivalencias);
      setEscopoPrevisao(tenantId + ":" + inicio);
    }).catch(falha => {
      if (ativo) setErro(mensagemDoErro(falha));
    }).finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [auth, fim, inicio, tenantId, token, versaoPrevisao]);

  function aplicarSugestoes() {
    if (escopoDiario !== escopo || escopoPrevisao !== escopo || carregando || salvando !== null) return;
    const mapa = new Map(sugestoes.map(item => [chave(item.data, item.servico), item]));
    const novas = { ...equivalencias };
    for (const item of sugestoes) {
      const k = chave(item.data, item.servico);
      if (!ids[k] && linhas.find(l => l.data === item.data)?.[item.servico]?.trim() === "") {
        pendentes.current.add(item.data);
        novas[k] = item.equivalentes == null ? null : Math.min(item.pessoas, Number(item.equivalentes.toFixed(3)));
      }
    }
    setEquivalencias(novas);
    setLinhas(prev => prev.map(linha => {
      const nova = { ...linha };
      for (const servico of SERVICOS_DIA) {
        const valor = mapa.get(chave(linha.data, servico.chave));
        if (valor !== undefined && nova[servico.chave].trim() === "" && !ids[chave(linha.data, servico.chave)]) nova[servico.chave] = String(valor.pessoas);
      }
      return nova;
    }));
    setAviso("Sugestões inseridas apenas em campos sem previsão anterior. Revise e salve para confirmar. A equivalência infantil será salva separadamente para o planejamento de ingredientes.");
  }

  function atualizar(data: string, servico: Exclude<CardapioServico, "outro">, valor: string) {
    pendentes.current.add(data);
    setAviso(null);
    setEquivalencias(prev => ({ ...prev, [chave(data, servico)]: null }));
    setLinhas((lista) => lista.map((linha) => linha.data === data ? { ...linha, [servico]: valor } : linha));
  }

  async function salvarPrevisoes(selecao: Linha[], alvo: string) {
    if (salvando !== null || salvandoDiario || carregando || escopoPrevisao !== escopo || !token || !tenantId) return;
    setErro(null);
    setAviso(null);
    setSalvando(alvo);
    const proximosIds = { ...ids };
    let confirmados = 0;
    try {
      for (const linha of selecao) {
        for (const servico of SERVICOS_DIA) {
          const bruto = linha[servico.chave].trim();
          if (bruto !== "" && (!Number.isInteger(Number(bruto)) || Number(bruto) < 0 || Number(bruto) > 100000)) throw new Error(`Ocupação inválida em ${formatarDataBR(linha.data)} · ${servico.label}.`);
        }
      }
      for (const linha of selecao) {
        for (const servico of SERVICOS_DIA) {
          const bruto = linha[servico.chave].trim();
          const valor = bruto === "" ? null : Number(bruto);
          const chaveServico = chave(linha.data, servico.chave);
          const existente = proximosIds[chaveServico];
          if (valor !== null) {
            const salva = await salvarPrevisaoBriffing(auth, { data: linha.data, servico: servico.chave, ocupacao: valor, adultosEquivalentes: equivalencias[chaveServico] ?? null });
            proximosIds[chaveServico] = salva.id;
            confirmados++;
          } else if (existente) {
            await excluirPrevisaoBriffing(auth, existente);
            delete proximosIds[chaveServico];
            confirmados++;
          }
        }
      }
      for (const linha of selecao) pendentes.current.delete(linha.data);
      setAviso(alvo === "todos" ? "Ocupação do período salva." : "Ocupação de " + formatarDataBR(alvo) + " salva.");
    } catch (falha) {
      setErro((confirmados ? "Gravação parcial. Operações confirmadas: " + confirmados + ". Revise e tente novamente. " : "") + mensagemDoErro(falha));
    } finally {
      setIds(proximosIds);
      setSalvando(null);
    }
  }
  function atualizaImportacao(data?: string) {
    setVersaoDiaria(atual => atual + 1);
    if (data && (data < inicio || data > fim)) setInicio(data);
    setVersaoPrevisao(atual => atual + 1);
    pendentes.current.clear();
    setAvisoDiario(null);
  }

  return (
    <main className="w-full min-w-0 space-y-5 p-4 sm:p-8">
      <RestaurantModulesNav />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Restaurante</p>
          <h1 className="mt-1 text-2xl font-semibold">Ocupação do hotel</h1>
          <p className="text-sm text-muted-foreground">
            Lance ou importe a ocupação neste local. Confira as previsões por refeição quando necessário.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/hotelaria/restaurante/briffing/imprimir?data=${inicio}`} className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted">
            <Printer className="h-4 w-4" /> Imprimir briefing
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap gap-2" aria-label="Forma de lançar ocupação">
        {([["manual", "Preencher ocupação"], ["imagem", "Importar imagem ou PDF"], ["arquivo", "Importar planilha de previsões"]] as const).map(([id, rotulo]) => (
          <button key={id} type="button" aria-pressed={modo === id} disabled={salvandoDiario || salvando !== null} onClick={() => { if (id === "manual" || confirmarDescarte()) setModo(id); }}
            className={`rounded-md border px-4 py-2 text-sm font-medium ${modo === id ? "bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}>{rotulo}</button>
        ))}
      </div>
      {modo === "imagem" && <ImportarOcupacaoImagem embutido aoImportar={atualizaImportacao} />}
      {modo === "arquivo" && <Importar apenasOcupacao aoImportar={atualizaImportacao} />}
      <div hidden={modo !== "manual"} className="space-y-5">
      {erro && <div role="alert" className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300">{erro}</div>}
      {aviso && <div role="status" className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-300">{aviso}</div>}

      <section className="flex flex-wrap items-end gap-3 rounded-xl border p-4">
        <label className="text-sm">Início do período
          <input type="date" className="mt-1 block rounded-md border p-2" value={inicio} disabled={salvandoDiario || salvando !== null} onChange={(event) => {
            if ((event.target.value || hojeISO()) === inicio || !confirmarDescarte()) return;
            pendentes.current.clear();
            setAvisoDiario(null);
            setInicio(event.target.value || hojeISO());
          }} />
        </label>
        <p className="pb-2 text-sm text-muted-foreground">Até {formatarDataBR(fim)} (7 dias)</p>
        <button type="button" className="rounded-md border px-3 py-2 text-sm hover:bg-muted" disabled={salvandoDiario || salvando !== null || carregando} onClick={() => { if (confirmarDescarte()) atualizaImportacao(); }}><CalendarDays className="mr-1 inline h-4 w-4" />Atualizar</button>
      </section>

      <section className="space-y-3 rounded-xl border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold">Ocupação geral do hotel</h2>
            <p className="text-sm text-muted-foreground">Informe adultos (13 anos ou mais) e crianças em duas faixas: 0–6 e 7–12 anos. O total de crianças é calculado; deixe as duas faixas vazias apenas para manter um registro legado sem detalhamento. Campo vazio = desconhecido; zero = confirmado.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              A diária vale a partir das 15h: o número lançado em uma data é de quem <strong>dorme aquela noite</strong>. Ele alimenta o lanche da tarde e o jantar do mesmo dia e o café da manhã, o lanche da manhã e o almoço do dia seguinte.
            </p>
          </div>
          <button type="button" disabled={salvando !== null || escopoDiario !== escopo || salvandoDiario || !token} onClick={() => void salvarDiarias()} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">{salvandoDiario ? "Salvando..." : "Salvar ocupação diária"}</button>
        </div>
        {erroDiario && <p role="alert" className="text-sm text-destructive">{erroDiario}</p>}
        {avisoDiario && <p role="status" className="text-sm">{avisoDiario}</p>}
        {escopoDiario !== escopo ? <p className="text-sm text-muted-foreground">{erroDiario ? "Use Atualizar para tentar carregar os dados diários novamente." : "Carregando ocupação diária…"}</p> : <div className="overflow-x-auto">
          <table className="w-full min-w-[950px] text-sm">
            <thead><tr><th className="p-2 text-left">Data</th>{CAMPOS_OCUPACAO_DIARIA.map(campo => <th key={campo} className="p-2 text-left">{ROTULOS_DIARIOS[campo]}</th>)}<th>Total hóspedes presentes</th></tr></thead>
            <tbody>{diarias.map(linha => <tr key={linha.data} className="border-t"><td className="p-2">{formatarDataBR(linha.data)}</td>
              {CAMPOS_OCUPACAO_DIARIA.map(campo => <td key={campo} className="p-2"><input type="number" min={0} max={100000} step={1} disabled={salvandoDiario || (campo === "criancas" && linha.criancas06 !== "" && linha.criancas712 !== "")} aria-label={ROTULOS_DIARIOS[campo] + " " + linha.data} className="w-24 rounded-md border bg-background p-2" placeholder="—" value={campo === "criancas" ? totalCriancas(linha) : linha[campo]} onChange={event => { pendentes.current.add("diarias"); setAvisoDiario(null); const valor = event.target.value; setDiarias(prev => prev.map(item => item.data === linha.data ? { ...item, [campo]: valor } : item)); }} /></td>)}
              <td>{linha.adultos !== "" || totalCriancas(linha) !== "" ? (Number(linha.adultos) || 0) + (Number(totalCriancas(linha)) || 0) : "—"}</td></tr>)}</tbody>
          </table>
        </div>}
      </section>
      <details className="space-y-3 rounded-xl border p-4">
        <summary className="cursor-pointer font-semibold">Revisar demanda e previsões por refeição</summary>
        <section className="space-y-3">
        <h2 className="font-semibold">Sugestões de demanda por refeição</h2>
        <p className="text-sm text-muted-foreground">As sugestões usam a ocupação gravada e os parâmetros do hotel. As alterações manuais devem ser salvas antes de recalcular.</p>
        <Link href="/hotelaria/restaurante/configuracoes" className="text-sm text-primary underline">Configurar adesão e consumo infantil</Link>
        {erroDemanda && <p role="alert">Não foi possível carregar as sugestões. Use Atualizar para tentar novamente.</p>}
        {escopoDiario === escopo && escopoPrevisao === escopo && sugestoes.length > 0 && <div className="max-h-64 overflow-auto"><table className="w-full text-sm"><thead><tr><th className="text-left">Data</th><th className="text-left">Serviço</th><th>Pessoas</th><th>Adultos equivalentes</th><th>Situação</th></tr></thead><tbody>{sugestoes.map(item => <tr key={chave(item.data,item.servico)} className="border-t"><td>{formatarDataBR(item.data)}</td><td>{item.label}</td><td className="text-center">{item.pessoas}</td><td className="text-center">{item.equivalentes === null ? "—" : item.equivalentes.toFixed(1)}</td><td>{ids[chave(item.data,item.servico)] || linhas.find(l => l.data === item.data)?.[item.servico]?.trim() ? "Preservar previsão" : "Disponível"}</td></tr>)}</tbody></table></div>}
        <button type="button" disabled={escopoDiario !== escopo || escopoPrevisao !== escopo || carregando || salvando !== null || salvandoDiario || sugestoes.length === 0} onClick={aplicarSugestoes} className="rounded bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">Preencher previsões vazias para revisão</button>
      </section>
      <div className="flex justify-between items-center gap-2">
        <h2 className="font-semibold">Previsão por refeição · ajustes excepcionais</h2>
        <button type="button" disabled={salvando !== null || carregando || !tenantId || !token || salvandoDiario || escopoPrevisao !== escopo} className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60" onClick={() => void salvarPrevisoes(linhas, "todos")}>
          <Save className="h-4 w-4" /> {salvando === "todos" ? "Salvando..." : "Salvar previsões"}
        </button>
      </div>
      <section className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-muted/40 text-left">
            <tr>
              <th className="p-3">Data</th>
              {SERVICOS_DIA.map((servico) => <th key={servico.chave} className="p-3">{servico.label} (pessoas)</th>)}
              <th className="p-3">Atendimentos informados</th>
              <th className="p-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {escopoPrevisao === escopo && linhas.map((linha) => {
              const total = SERVICOS_DIA.reduce((soma, servico) => soma + (Number(linha[servico.chave]) || 0), 0);
              return (
                <tr key={linha.data} className="border-t">
                  <td className="p-3 font-medium">{formatarDataBR(linha.data)}</td>
                  {SERVICOS_DIA.map((servico) => (
                    <td key={servico.chave} className="p-3">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        disabled={salvando !== null || salvandoDiario || carregando}
                        inputMode="numeric"
                        className="w-28 rounded-md border p-2"
                        value={linha[servico.chave]}
                        placeholder="—"
                        aria-label={`${servico.label} de ${formatarDataBR(linha.data)}`}
                        onChange={(event) => atualizar(linha.data, servico.chave, event.target.value)}
                      />
                      {equivalencias[chave(linha.data, servico.chave)] != null && <p className="text-xs text-muted-foreground">{equivalencias[chave(linha.data, servico.chave)]} equivalentes</p>}
                    </td>
                  ))}
                  <td className="p-3 font-semibold">{SERVICOS_DIA.some(servico => linha[servico.chave].trim() !== "") ? total : "—"}</td>
                  <td className="p-3 text-right">
                    <div className="flex justify-end gap-2">
                      <Link href={`/hotelaria/restaurante/briffing/imprimir?data=${linha.data}`} className="rounded border px-2 py-1 text-xs hover:bg-muted">Relatório</Link>
                      <button type="button" disabled={salvando !== null || carregando || !tenantId || !token || salvandoDiario || escopoPrevisao !== escopo} className="rounded border px-2 py-1 text-xs hover:bg-muted" onClick={() => void salvarPrevisoes([linha], linha.data)}>
                        {salvando === linha.data ? "Salvando..." : "Salvar dia"}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      </details>
      {carregando && <p className="text-sm text-muted-foreground">Carregando ocupação...</p>}
      </div>
    </main>
  );
}
