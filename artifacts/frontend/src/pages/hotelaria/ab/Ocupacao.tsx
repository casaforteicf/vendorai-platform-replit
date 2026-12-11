import { useCallback, useEffect, useMemo, useState } from "react";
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

const ROTULOS_DIARIOS: Record<CampoOcupacaoDiaria, string> = { adultos: "Adultos (13+)", criancas: "Crianças (total)", criancas06: "Crianças 0–6 anos", criancas712: "Crianças 7–12 anos", uh: "UH ocupadas", chegadas: "Chegadas (pessoas)", saidas: "Saídas (pessoas)", funcionarios: "Funcionários", eventos: "Participantes de eventos", visitantes: "Visitantes", dayUse: "Day use (almoço)", passantes: "Passantes", jantarExtra: "Jantar extra" };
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
  const { user, token } = useAuth();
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

  const [adesao, setAdesao] = useState<Partial<Record<ServicoDiario, string>>>({});
  const [fatorInfantil06, setFatorInfantil06] = useState("30");
  const [fatorInfantil712, setFatorInfantil712] = useState("50");
  const [escopoPrevisao, setEscopoPrevisao] = useState("");
  const [diarias, setDiarias] = useState<LinhaDiaria[]>([]);
  const [escopoDiario, setEscopoDiario] = useState("");
  const [erroDiario, setErroDiario] = useState<string | null>(null);
  const [avisoDiario, setAvisoDiario] = useState<string | null>(null);
  const [salvandoDiario, setSalvandoDiario] = useState(false);
  const escopo = tenantId + ":" + inicio;
  const fim = useMemo(() => somarDias(inicio, 6), [inicio]);

  useEffect(() => {
    if (!auth.token || !auth.tenantId) return;
    let ativo = true;
    void abFetch<{ parametros: { valores: Record<string, unknown> } }>(auth, "/configuracoes")
      .then(({ parametros }) => {
        if (!ativo) return;
        const percentual06 = Number(parametros.valores?.["demanda.equivalencia_infantil_0_6"] ?? 30);
        const percentual712 = Number(parametros.valores?.["demanda.equivalencia_infantil_7_12"] ?? 50);
        if (Number.isFinite(percentual06)) setFatorInfantil06(String(percentual06));
        if (Number.isFinite(percentual712)) setFatorInfantil712(String(percentual712));
      }).catch(() => undefined);
    return () => { ativo = false; };
  }, [auth]);

  useEffect(() => {
    let ativo = true;
    setEscopoDiario("");
    setErroDiario(null);
    setAvisoDiario(null);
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
      await carregar();
      const avisoServidor = (resposta as { aviso?: string | null } | null)?.aviso;
      setAvisoDiario(avisoServidor
        ? String(avisoServidor)
        : "Ocupação diária salva e recarregada do servidor. Café, lanche da manhã e almoço do dia seguinte usam estes hóspedes.");
    } catch (falha) { setErroDiario(mensagemDoErro(falha)); }
    finally { setSalvandoDiario(false); }
  }

  const carregar = useCallback(async () => {
    if (!tenantId || !token) return;
    setCarregando(true);
    setEscopoPrevisao("");
    setErro(null);
    try {
      const previsoes = await listarPrevisoesBriffing(auth, { de: inicio, ate: fim });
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
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setCarregando(false);
    }
  }, [auth, fim, inicio, tenantId, token]);

  useEffect(() => { void carregar(); }, [carregar]);

  const sugestoes = useMemo(() => diarias.flatMap(dia => {
    const contagem = (valor: string) => valor.trim() !== "" && Number.isInteger(Number(valor)) && Number(valor) >= 0 && Number(valor) <= 100000 ? Number(valor) : null;
    const adultos = contagem(dia.adultos);
    const faixa06 = contagem(dia.criancas06);
    const faixa712 = contagem(dia.criancas712);
    const criancas = faixa06 !== null && faixa712 !== null ? faixa06 + faixa712 : contagem(dia.criancas);
    return SERVICOS_DIA.flatMap(servico => {
      const bruto = adesao[servico.chave] ?? "";
      const percentual = bruto.trim() === "" ? null : Number(bruto);
      if (percentual === null || !Number.isFinite(percentual) || percentual < 0 || percentual > 100) return [];
      const visitantes = contagem(dia.visitantes);
      const base = servico.chave === "evento" ? contagem(dia.eventos) : servico.chave === "refeitorio" ? contagem(dia.funcionarios) : adultos === null || criancas === null ? null : adultos + criancas + (visitantes ?? 0);
      if (base === null) return [];
      const pessoas = Math.round(base * percentual / 100);
      if (pessoas > 100000) return [];
      const fator06 = fatorInfantil06.trim() === "" ? null : Number(fatorInfantil06);
      const fator712 = fatorInfantil712.trim() === "" ? null : Number(fatorInfantil712);
      const faixasInfantisInformadas = faixa06 !== null && faixa712 !== null;
      const equivalentes = servico.chave === "evento" || servico.chave === "refeitorio" || adultos === null || criancas === null || (criancas > 0 && !faixasInfantisInformadas) || fator06 === null || fator712 === null || !Number.isFinite(fator06) || !Number.isFinite(fator712) || fator06 < 0 || fator06 > 100 || fator712 < 0 || fator712 > 100 ? null : (adultos + (faixa06 ?? 0) * fator06 / 100 + (faixa712 ?? 0) * fator712 / 100) * percentual / 100;
      return [{ data: dia.data, servico: servico.chave, label: servico.label, pessoas, equivalentes }];
    });
  }), [diarias, adesao, fatorInfantil06, fatorInfantil712]);

  function aplicarSugestoes() {
    if (escopoDiario !== escopo || escopoPrevisao !== escopo || carregando || salvando !== null) return;
    const mapa = new Map(sugestoes.map(item => [chave(item.data, item.servico), item]));
    const novas = { ...equivalencias };
    for (const item of sugestoes) {
      const k = chave(item.data, item.servico);
      if (!ids[k] && linhas.find(l => l.data === item.data)?.[item.servico]?.trim() === "") novas[k] = item.equivalentes == null ? null : Math.min(item.pessoas, Number(item.equivalentes.toFixed(3)));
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
    setEquivalencias(prev => ({ ...prev, [chave(data, servico)]: null }));
    setLinhas((lista) => lista.map((linha) => linha.data === data ? { ...linha, [servico]: valor } : linha));
  }

  async function salvarLinha(linha: Linha) {
    setErro(null);
    setAviso(null);
    setSalvando(linha.data);
    try {
      for (const servico of SERVICOS_DIA) {
        const bruto = linha[servico.chave].trim();
        if (bruto !== "" && (!Number.isInteger(Number(bruto)) || Number(bruto) < 0 || Number(bruto) > 100000)) throw new Error(`Ocupação inválida em ${servico.label}.`);
      }
      const proximosIds = { ...ids };
      for (const servico of SERVICOS_DIA) {
        const bruto = linha[servico.chave].trim();
        const valor = bruto === "" ? null : Number(bruto);
        if (valor !== null && (!Number.isInteger(valor) || valor < 0 || valor > 100000)) throw new Error(`Ocupação inválida em ${servico.label}.`);
        const chaveServico = chave(linha.data, servico.chave);
        const existente = proximosIds[chaveServico];
        if (valor !== null) {
          const salva = await salvarPrevisaoBriffing(auth, { data: linha.data, servico: servico.chave, ocupacao: valor, adultosEquivalentes: equivalencias[chaveServico] ?? null });
          proximosIds[chaveServico] = salva.id;
        } else if (existente) {
          await excluirPrevisaoBriffing(auth, existente);
          delete proximosIds[chaveServico];
        }
      }
      setIds(proximosIds);
      setAviso(`Ocupação de ${formatarDataBR(linha.data)} salva.`);
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setSalvando(null);
    }
  }

  async function salvarTudo() {
    setErro(null);
    setAviso(null);
    setSalvando("todos");
    try {
      for (const linha of linhas) {
        for (const servico of SERVICOS_DIA) {
          const bruto = linha[servico.chave].trim();
          if (bruto !== "" && (!Number.isInteger(Number(bruto)) || Number(bruto) < 0 || Number(bruto) > 100000)) throw new Error(`Ocupação inválida em ${formatarDataBR(linha.data)} · ${servico.label}.`);
        }
      }
      const proximosIds = { ...ids };
      for (const linha of linhas) {
        for (const servico of SERVICOS_DIA) {
          const bruto = linha[servico.chave].trim();
          const valor = bruto === "" ? null : Number(bruto);
          if (valor !== null && (!Number.isInteger(valor) || valor < 0 || valor > 100000)) throw new Error(`Ocupação inválida em ${formatarDataBR(linha.data)} · ${servico.label}.`);
          const chaveServico = chave(linha.data, servico.chave);
          const existente = proximosIds[chaveServico];
          if (valor !== null) {
            const salva = await salvarPrevisaoBriffing(auth, { data: linha.data, servico: servico.chave, ocupacao: valor, adultosEquivalentes: equivalencias[chaveServico] ?? null });
            proximosIds[chaveServico] = salva.id;
          } else if (existente) {
            await excluirPrevisaoBriffing(auth, existente);
            delete proximosIds[chaveServico];
          }
        }
      }
      setIds(proximosIds);
      setAviso("Ocupação do período salva.");
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setSalvando(null);
    }
  }

  function atualizaImportacao(data?: string) {
    setVersaoDiaria(atual => atual + 1);
    if (data && (data < inicio || data > fim)) setInicio(data);
    else void carregar();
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
            <Printer className="h-4 w-4" /> Imprimir briffing
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap gap-2" aria-label="Forma de lançar ocupação">
        {([["manual", "Preencher ocupação"], ["imagem", "Importar imagem ou PDF"], ["arquivo", "Importar planilha de previsões"]] as const).map(([id, rotulo]) => (
          <button key={id} type="button" aria-pressed={modo === id} disabled={salvandoDiario || salvando !== null} onClick={() => setModo(id)}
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
          <input type="date" className="mt-1 block rounded-md border p-2" value={inicio} disabled={salvandoDiario || salvando !== null} onChange={(event) => setInicio(event.target.value || hojeISO())} />
        </label>
        <p className="pb-2 text-sm text-muted-foreground">Até {formatarDataBR(fim)} (7 dias)</p>
        <button type="button" className="rounded-md border px-3 py-2 text-sm hover:bg-muted" onClick={() => void carregar()}><CalendarDays className="mr-1 inline h-4 w-4" />Atualizar</button>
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
          <button type="button" disabled={escopoDiario !== escopo || salvandoDiario || !token} onClick={() => void salvarDiarias()} className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">{salvandoDiario ? "Salvando..." : "Salvar ocupação diária"}</button>
        </div>
        {erroDiario && <p role="alert" className="text-sm text-destructive">{erroDiario}</p>}
        {avisoDiario && <p role="status" className="text-sm">{avisoDiario}</p>}
        {escopoDiario !== escopo ? <p className="text-sm text-muted-foreground">Ocupação diária indisponível ou em carregamento.</p> : <div className="overflow-x-auto">
          <table className="w-full min-w-[950px] text-sm">
            <thead><tr><th className="p-2 text-left">Data</th>{CAMPOS_OCUPACAO_DIARIA.map(campo => <th key={campo} className="p-2 text-left">{ROTULOS_DIARIOS[campo]}</th>)}<th>Total hóspedes presentes</th></tr></thead>
            <tbody>{diarias.map(linha => <tr key={linha.data} className="border-t"><td className="p-2">{formatarDataBR(linha.data)}</td>
              {CAMPOS_OCUPACAO_DIARIA.map(campo => <td key={campo} className="p-2"><input type="number" min={0} max={100000} step={1} disabled={salvandoDiario || (campo === "criancas" && linha.criancas06 !== "" && linha.criancas712 !== "")} aria-label={ROTULOS_DIARIOS[campo] + " " + linha.data} className="w-24 rounded-md border bg-background p-2" placeholder="—" value={campo === "criancas" ? totalCriancas(linha) : linha[campo]} onChange={event => { const valor = event.target.value; setDiarias(prev => prev.map(item => item.data === linha.data ? { ...item, [campo]: valor } : item)); }} /></td>)}
              <td>{linha.adultos !== "" || totalCriancas(linha) !== "" ? (Number(linha.adultos) || 0) + (Number(totalCriancas(linha)) || 0) : "—"}</td></tr>)}</tbody>
          </table>
        </div>}
      </section>
      <details className="space-y-3 rounded-xl border p-4">
        <summary className="cursor-pointer font-semibold">Revisar demanda e previsões por refeição</summary>
        <section className="space-y-3">
        <h2 className="font-semibold">Sugestões de demanda por refeição</h2>
        <p className="text-sm text-muted-foreground">Defina a adesão estimada de cada serviço. Considere pensão, horários de chegada e saída e eventos antes de confirmar. Nenhum percentual é presumido.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SERVICOS_DIA.map(servico => <label key={servico.chave} className="text-sm">{servico.label} (%)<input type="number" min={0} max={100} step="any" value={adesao[servico.chave] ?? ""} onChange={event => { const valor = event.target.value; setAdesao(prev => ({ ...prev, [servico.chave]: valor })); }} className="mt-1 block w-full rounded border bg-background p-2" placeholder="Não informado" /></label>)}
          <label className="text-sm">Consumo infantil de 0–6 anos (%)<input type="number" min={0} max={100} step="any" value={fatorInfantil06} onChange={event => setFatorInfantil06(event.target.value)} className="mt-1 block w-full rounded border bg-background p-2" /></label>
          <label className="text-sm">Consumo infantil de 7–12 anos (%)<input type="number" min={0} max={100} step="any" value={fatorInfantil712} onChange={event => setFatorInfantil712(event.target.value)} className="mt-1 block w-full rounded border bg-background p-2" /></label>
        </div>
        <p className="text-xs text-muted-foreground">Os percentuais de consumo infantil são parâmetros editáveis e afetam a base de produção; não reduzem o número de pessoas atendidas.</p>
        {escopoDiario === escopo && escopoPrevisao === escopo && sugestoes.length > 0 && <div className="max-h-64 overflow-auto"><table className="w-full text-sm"><thead><tr><th className="text-left">Data</th><th className="text-left">Serviço</th><th>Pessoas</th><th>Adultos equivalentes</th><th>Situação</th></tr></thead><tbody>{sugestoes.map(item => <tr key={chave(item.data,item.servico)} className="border-t"><td>{formatarDataBR(item.data)}</td><td>{item.label}</td><td className="text-center">{item.pessoas}</td><td className="text-center">{item.equivalentes === null ? "—" : item.equivalentes.toFixed(1)}</td><td>{ids[chave(item.data,item.servico)] || linhas.find(l => l.data === item.data)?.[item.servico]?.trim() ? "Preservar previsão" : "Disponível"}</td></tr>)}</tbody></table></div>}
        <button type="button" disabled={escopoDiario !== escopo || escopoPrevisao !== escopo || carregando || salvando !== null || sugestoes.length === 0} onClick={aplicarSugestoes} className="rounded bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50">Preencher previsões vazias para revisão</button>
      </section>
      <div className="flex justify-between items-center gap-2">
        <h2 className="font-semibold">Previsão por refeição · ajustes excepcionais</h2>
        <button type="button" disabled={salvando !== null || carregando || !tenantId || !token || !!erro || escopoPrevisao !== escopo} className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60" onClick={() => void salvarTudo()}>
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
            {linhas.map((linha) => {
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
                      <button type="button" disabled={salvando !== null || carregando || !tenantId || !token || !!erro || escopoPrevisao !== escopo} className="rounded border px-2 py-1 text-xs hover:bg-muted" onClick={() => void salvarLinha(linha)}>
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
