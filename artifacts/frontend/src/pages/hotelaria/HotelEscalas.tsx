import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import HotelSectorNav from "./HotelSectorNav";
import PlanejarEquipeIA from "./escala-ia/PlanejarEquipeIA";
import PlanejarJornada from "./escala-jornada/PlanejarJornada";
import {
  catalogoEscala, configurarGrupo, regimesBase, comporEquipe, horaCobertura,
  MATRIZ_METAS,
  NIVEIS,
  ROTULOS_APROVACAO,
  alertasCobertura,
  avisosEscala,
  chaveData,
  contar,
  cobertura,
  balancoExtras,
  diaSemana, semanasCalendario,
  diasNoMes,
  estadoInicial,
  fmtHoras,
  gerarEscala, planejarFolgas, impedimento, conflitosFolga, propostasFolga,
  gerarMetas,
  horarioStaffNoDia,
  minutos,
  minutosTrabalho,
  matrizPadrao,
  minimosPadrao,
  normalizarEstado,
  paraCsv,
  problemasEscala,
  rotuloDia,
  semanaDoMes,
  tipoTarifa,
  trocarPeriodo,
  validar,
  valorTarifa, gruposExtra, funcoesExtra, vagasExtras, servicoExtra, substituirExtra,
  type EscalaState,
  type PessoaCobertura,
} from "@/lib/escala-ab";
import { integrarGrade } from "@/lib/escala-import-pdf";
import { lerPlanilhaEscala } from "@/lib/escala-xlsx";
import { criterios, ordenarEquipe, htmlCompleta, htmlEscala, htmlFolgas, imprimirHtml } from "@/lib/escala-print";
import "./escala-theme.css";

const ABAS = ["Escala", "Setores e campos", "Ocupação e metas", "Colaboradores", "Extras", "Cobertura", "Parâmetros", "Validação"] as const;
type Aba = (typeof ABAS)[number];

function inicioDoMes(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function rotuloPeriodo(inicio: string): string {
  return new Date(`${inicio}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

/* O rótulo do dia da semana vem em pt-BR ("sáb.", "dom."), então o fim de semana
 * é detectado pelo próprio rótulo para não depender de fuso ou de indexação. */
function ehFimDeSemana(estado: EscalaState, dia: number): boolean {
  return /^(s[áa]b|dom)/i.test(diaSemana(estado, dia));
}

export default function HotelEscalas() {
  const { user } = useAuth();
  return <EditorEscalas key={JSON.stringify([user?.tenantId, user?.id])} />;
}

function EditorEscalas() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const [estado, setEstado] = useState<EscalaState>(() => estadoInicial(inicioDoMes()));
  const [aba, setAba] = useState<Aba>("Escala");
  const [iniciarJornada, setIniciarJornada] = useState(false);
  const [diaCobertura, setDiaCobertura] = useState(0);
  const [semana, setSemana] = useState(0);
  const [dupla, setDupla] = useState(["",""]);
  const [editando, setEditando] = useState<number|null>(null);
  const [detalhe, setDetalhe] = useState<number | null>(null);
  const [filtrosEquipe,setFiltrosEquipe] = useState<{setor:string;turnos:string[]}[]>([]);
  const [ordem1,setOrdem1] = useState("Setor");
  const [ordem2,setOrdem2] = useState("Turno");
  const [separar,setSeparar] = useState(false);
  const [marcados,setMarcados] = useState<string[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [versao, setVersao] = useState<number | null>(null);
  const [baseSalva, setBaseSalva] = useState("");
  const serial = JSON.stringify(estado);
  const alterado = !!baseSalva && serial !== baseSalva;
  const chaveLocal = "escala:edicao:" + JSON.stringify([tenantId, user?.id]);
  const [falhaLocal, setFalhaLocal] = useState(false);
  const [conflito, setConflito] = useState(false);
  useEffect(() => {
    if (!baseSalva || !user?.id || !tenantId || carregando) return;
    try {
      if (alterado) sessionStorage.setItem(chaveLocal, JSON.stringify({ versao: conflito ? -1 : versao, estado }));
      else if (!conflito) sessionStorage.removeItem(chaveLocal);
      setFalhaLocal(false);
    } catch { setFalhaLocal(true); }
    if (!alterado) return;
    function proteger(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = ""; }
    window.addEventListener("beforeunload", proteger);
    return () => window.removeEventListener("beforeunload", proteger);
  }, [alterado, baseSalva, chaveLocal, carregando, estado, tenantId, user?.id, versao, conflito]);
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [historico, setHistorico] = useState<Array<{ id: string; version: number; createdAt: string; colaboradores?: number; inicio?: string | null }>>([]);
  const inputImport = useRef<HTMLInputElement>(null);
  const base = tenantId ? `/api/tenants/${encodeURIComponent(tenantId)}/hotelaria/escalas` : "";

  const headers = useMemo(() => ({ Authorization: `Bearer ${token ?? ""}`, "Content-Type": "application/json" }), [token]);

  const carregar = useCallback(async (signal?: AbortSignal) => {
    if (!tenantId || !token) return;
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await fetch(base, { headers, cache: "no-store", signal });
      const body = await resposta.json();
      if (!resposta.ok) throw new Error(body?.error ?? "Falha ao carregar a escala");
      if (signal?.aborted) return;
      const salvo = body.config?.state ? normalizarEstado(body.config.state, inicioDoMes()) : estadoInicial(inicioDoMes());
      const atual = body.config?.version ?? null;
      setBaseSalva(JSON.stringify(salvo));
      setVersao(atual);
      let visivel = salvo;
      try {
        const local = JSON.parse(sessionStorage.getItem(chaveLocal) ?? "null");
        if (local?.estado && Array.isArray(local.estado.staff)) {
          visivel = normalizarEstado(local.estado, salvo.start);
          setConflito(local.versao !== atual && JSON.stringify(visivel) !== JSON.stringify(salvo));
          setMensagem("Edição recuperada desta aba. Confira os colaboradores antes de salvar.");
        }
      } catch { setFalhaLocal(true); }
      setEstado(visivel);
      setSemana(semanaDoMes(visivel.start));
      setDiaCobertura(0);
    } catch (falha) {
      if (signal?.aborted) return;
      setErro(falha instanceof Error ? falha.message : String(falha));
    } finally {
      if (!signal?.aborted) setCarregando(false);
    }
  }, [base, headers, tenantId, token, chaveLocal]);

  useEffect(() => {
    const controller = new AbortController();
    void carregar(controller.signal);
    return () => controller.abort();
  }, [carregar]);

  const abrirFicha = useCallback((el: HTMLDialogElement | null) => {
    if (el && !el.open) el.showModal();
  }, []);

  function mudarPeriodo(valor: string) {
    if (!/^\d{4}-\d{2}$/.test(valor)) return;
    const novoInicio = `${valor}-01`;
    if (novoInicio === estado.start) return;
    const rotulo = rotuloPeriodo(novoInicio);
    if (!window.confirm(`Mudar o período para ${rotulo}? A ocupação e as metas serão zeradas; equipe, horários, tarifas e pares são mantidos, e as folgas serão geradas para o novo mês. Salve para gravar como nova versão.`)) return;
    setEstado((atual) => {
      const novo = trocarPeriodo(atual, novoInicio);
      gerarEscala(novo);
      return novo;
    });
    setSemana(semanaDoMes(novoInicio));
    setDiaCobertura(0);
    setMensagem(`Período alterado para ${rotulo}. Folgas geradas; revise e salve.`);
    setErro(null);
  }

  function atualizar(alteracao: (copia: EscalaState) => void) {
    setEstado((atual) => {
      const copia = JSON.parse(JSON.stringify(atual)) as EscalaState;
      alteracao(copia);
      return copia;
    });
  }

  function renomear(c:EscalaState, i:number, nome:string) {
    const antes = c.staff[i]!.name;
    if (c.staff.filter(s=>s.name===antes).length===1)
      c.offPairs = c.offPairs?.map(p=>p.map(n=>n===antes ? nome : n));
    c.staff[i]!.name = nome;
  }

  function alternar(i:number, dia:number) {
    const s = estado.staff[i]!;
    const v = s.schedule[dia];
    if (s.regime === "12x36" || v === "—") return;
    const outro = v === "T" && impedimento(estado,s.name,dia);
    if (outro && chaveData(estado,dia)<hojeBR) {setMensagem("A alteração criaria uma folga simultânea em data passada. A escala foi mantida.");return;}
    if (outro) {setPedido({i,dia});return;}
    atualizar(c=>{ c.staff[i]!.schedule[dia] = v === "T" ? "F" : "T"; });
  }

  function gerar() {
    if (estado.staff.some(p=>p.schedule.slice(0,diasNoMes(estado.start)).includes("—")) && !window.confirm("As linhas com dias não aplicáveis serão preservadas. Recalcular os demais colaboradores?")) return;
    gerarMetas(estado);
    gerarEscala(estado);
    setEstado({ ...estado, days: [...estado.days], staff: [...estado.staff] });
    const total = diasNoMes(estado.start);
    const restantes = problemasEscala({ ...estado, days: estado.days.slice(0, total), staff: estado.staff.map((s) => ({ ...s, schedule: s.schedule.slice(0, total) })) });
    setErro(null);
    setMensagem(restantes.length > 0
      ? `Escala gerada com ${restantes.length} pendência(s): ${restantes.slice(0, 3).join(" · ")}`
      : "Escala gerada. Confira as folgas de domingo a sábado e as semanas parciais antes de salvar.");
  }

  function abrirPensarJornada() {
    const total = diasNoMes(estado.start);
    const primeiroFuturo = estado.days.slice(0, total).findIndex((_, i) => chaveData(estado, i) >= hojeBR);
    if (primeiroFuturo >= 0) setDiaCobertura(primeiroFuturo);
    setAba("Cobertura");
    window.setTimeout(() => {
      setIniciarJornada(true);
      document.getElementById("pensar-escala")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  async function aprovar(acao: "aprovar" | "publicar" | "reabrir") {
    if (!tenantId || !token) return;
    if (alterado || salvando) return;
    const observacao = window.prompt(acao === "reabrir" ? "Motivo da reabertura (opcional):" : "Observação (opcional):");
    if (observacao === null) return;
    setSalvando(true);
    setErro(null);
    try {
      const resposta = await fetch(`${base}/aprovacao`, { method: "POST", headers, body: JSON.stringify({ acao, observacao, versaoBase: versao ?? 0 }) });
      const body = await resposta.json();
      if (!resposta.ok) throw new Error(body?.error ?? "Falha na aprovação");
      if (!body.config?.state || !body.config.version) throw new Error("O servidor não confirmou a versão.");
      const confirmado = normalizarEstado(body.config.state, estado.start);
      setBaseSalva(JSON.stringify(confirmado));
      setEstado(confirmado);
      setVersao(body.config?.version ?? null);
      setMensagem(acao === "aprovar" ? "Escala aprovada." : acao === "publicar" ? "Escala publicada." : "Escala reaberta como rascunho.");
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
    } finally { setSalvando(false); }
  }

  async function salvar() {
    if (!tenantId || !token) return;
    if (!baseSalva || salvando || conflito) return;
    if (estado.approval?.status && estado.approval.status !== "rascunho" &&
        !window.confirm("Salvar cria uma nova versão em rascunho e remove a aprovação atual. A versão anterior fica no histórico. Continuar?")) return;
    setSalvando(true);
    setErro(null);
    setMensagem(null);
    try {
      const resposta = await fetch(base, { method: "PUT", headers, body: JSON.stringify({ nome: "Escala A&B", state: estado, salvarRascunho: true, versaoBase: versao ?? 0 }) });
      const body = await resposta.json();
      if (resposta.status === 409) setConflito(true);
      if (!resposta.ok) throw new Error(body?.error ?? "Falha ao salvar");
      if (body.config?.state?.staff?.length !== estado.staff.length) throw new Error("O total de colaboradores retornado não confere. Preserve o backup.");
      if (!body.config?.state || !body.config.version) throw new Error("O servidor não confirmou a versão.");
      const confirmado = normalizarEstado(body.config.state, estado.start);
      setBaseSalva(JSON.stringify(confirmado));
      setEstado(confirmado);
      setVersao(body.config?.version ?? null);
      setHistorico([]);
      setMensagem(`Rascunho salvo no servidor • versão ${body.config.version} • ${confirmado.staff.length} colaboradores. ${body.pendencias?.length ? "Veja as pendências em Validação antes de aprovar." : ""}`);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setSalvando(false);
    }
  }

  async function carregarHistorico() {
    if (!base) return;
    if (historico.length) { setHistorico([]); return; }
    try {
      const resposta = await fetch(`${base}/historico`, { headers, cache: "no-store" });
      const body = await resposta.json();
      if (!resposta.ok) throw new Error(body?.error ?? "Não foi possível carregar o histórico.");
      setHistorico(body.versoes ?? []);
      if (!body.versoes?.length) setMensagem("Nenhuma versão anterior encontrada.");
    } catch (e) { setErro(String(e)); }
  }

  async function restaurar(id: string) {
    if (alterado || salvando) return;
    if (!window.confirm("Restaurar esta versão como uma nova versão da escala?")) return;
    setSalvando(true);
    try {
    const resposta = await fetch(`${base}/historico/${encodeURIComponent(id)}/restaurar`, { method: "POST", headers });
    const body = await resposta.json();
    if (!resposta.ok) { setErro(body?.error ?? "Falha ao restaurar"); return; }
    if (!body.config?.state || !body.config.version) throw new Error("O servidor não confirmou a versão.");
      const confirmado = normalizarEstado(body.config.state, estado.start);
      setBaseSalva(JSON.stringify(confirmado));
      setEstado(confirmado);
    const inicioRestaurado = typeof body.config?.state?.start === "string" ? body.config.state.start : estado.start;
    setSemana(semanaDoMes(inicioRestaurado));
    setDiaCobertura(0);
    setVersao(body.config?.version ?? null);
    setMensagem("Versão restaurada.");
    } catch (e) { setErro(String(e)); } finally { setSalvando(false); }
  }

  function exportarJson() {
    const blob = new Blob([JSON.stringify(estado, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "escala-ab-backup.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportarCsv() {
    const blob = new Blob([paraCsv(estado)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "escala-ab.csv"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  type Ponto = {period:string; first:number; sector:string; horarios:{name:string;opcoes:[string,string,string,string][]}[]};
  const [ponto,setPonto] = useState<Ponto|null>(null);
  const abrirPonto = useCallback((el:HTMLDialogElement|null)=>{if(el&&!el.open) el.showModal();},[]);
  function aplicarPonto(form: HTMLFormElement) {
    if (!ponto || ponto.period!==estado.start.slice(0,7)) return;
    const dados = new FormData(form);
    const nomes = new Set<string>();
    const staff = [...estado.staff];
    for (const [i,h] of ponto.horarios.entries()) {
      const alvo = String(dados.get("p"+i));
      if (alvo==="ignorar") continue;
      const destino = alvo==="novo" ? undefined : estado.staff[Number(alvo)];
      const nome = (destino?.name || h.name).trim().toUpperCase();
      if (nomes.has(nome) || (!destino && staff.some(p=>p.name.trim().toUpperCase()===nome))) {
        window.alert("Confira o cadastro repetido de "+nome); return;
      }
      nomes.add(nome);
      const horas=h.opcoes[Number(dados.get("h"+i))];
      if (!horas) { window.alert("Escolha um turno para "+nome); return; }
      const [start,breakStart,breakEnd,end]=horas;
      const turno = {start,breakStart,breakEnd,end,shift:start<"12:00"?"M" as const:"N" as const,regime:"5x2 integral" as const};
      if (destino) staff[Number(alvo)]={...destino,...turno};
      else staff.push({...turno,name:nome,role:h.opcoes.length>1?"Folguista":"",sector:ponto.sector,sunday:1,schedule:Array(35).fill("—")});
    }
    if (!nomes.size || staff.length>500) { window.alert("Selecione colaboradores e confira o limite de 500 pessoas.");return; }
    setEstado({...estado,staff});
    setPonto(null);
    setAba("Colaboradores");
    setMensagem(nomes.size+" horários aplicados ao rascunho. Confira cargos e marque os dias dos novos colaboradores na ficha antes de salvar.");
  }

  async function abrirArquivo(arquivo: File) {
    setMensagem(null);
    setErro(null);
    setSalvando(true);
    try {
      const assinatura = await arquivo.slice(0,5).text();
      if (assinatura === "%PDF-") {
        if (arquivo.size>2000000) throw Error("O PDF deve ter no máximo 2 MB.");
        const base64 = await new Promise<string>((resolve,reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
          reader.onerror = () => reject(Error("Falha ao ler o PDF."));
          reader.readAsDataURL(arquivo);
        });
        const resposta = await fetch(base+"/ler-pdf",{method:"POST",headers,body:JSON.stringify({base64})});
        const grade = await resposta.json().catch(()=>null);
        if (resposta.ok && Array.isArray(grade?.horarios)) {
          if (grade.period!==estado.start.slice(0,7)) throw Error("Selecione o mês do PDF antes de importar.");
          setPonto(grade);
          return;
        }
        if (!resposta.ok || !grade?.staff) throw Error(grade?.error || "Leitura de PDF indisponível no servidor. Preserve o arquivo e tente novamente.");
        const resultado = integrarGrade(estado,grade);
        const resumo = [
          grade.sector+" • "+grade.first+" a "+grade.last+" • "+grade.count+" folgas",
          "Novos: "+(resultado.novos.join(", ") || "nenhum"),
          "Atualizar: "+(resultado.atualizados.join(", ") || "nenhum"),
          "Os horários são mensais. A grade de dias já cadastrados fora do período será preservada. Para novos nomes, — indica dia não aplicável. Confira cargos e intervalos antes de aprovar.",
          "Aplicar à edição sem salvar no servidor?"
        ].join("\n");
        if (!window.confirm(resumo)) return;
        resultado.estado.offPairs = estado.offPairs;
        resultado.estado.extraPeople = estado.extraPeople;
        setEstado(resultado.estado);
        setAba("Colaboradores");
        setMensagem("PDF lido. Novos: "+resultado.novos.length+". Atualizados: "+resultado.atualizados.length+". Confira horários, cargos e intervalos e salve a equipe.");
      } else if (/\.xlsx?$/i.test(arquivo.name)) await importarPlanilha(arquivo);
      else if (/\.json$/i.test(arquivo.name)) await importar(arquivo);
      else throw Error("Selecione uma escala PDF, uma planilha Excel ou um backup JSON.");
    } catch (e) { setErro(e instanceof Error ? e.message : "Não foi possível ler o arquivo."); }
    finally { setSalvando(false); }
  }

  async function importar(arquivo: File) {
    try {
      const bruto = JSON.parse(await arquivo.text());
      if (!Array.isArray(bruto?.staff) || !Array.isArray(bruto?.days) || bruto.days.length !== 35) throw new Error("Selecione um backup de Escalas.");
      if (!window.confirm("Substituir a edição atual pelo backup com " + bruto.staff.length + " colaboradores?")) return;
      const normalizado = normalizarEstado(bruto, estado.start);
      if (normalizado.staff.length > 500) throw new Error("Backup grande demais");
      setEstado(normalizado);
      setSemana(semanaDoMes(normalizado.start));
      setDiaCobertura(0);
      setMensagem("Backup importado. Revise e salve.");
    } catch (falha) {
      setErro(`Backup inválido: ${falha instanceof Error ? falha.message : String(falha)}`);
    }
  }

  const janelaImpressao = useRef<HTMLDialogElement>(null);
  const [relatorio, setRelatorio] = useState<"escala" | "folgas" | "completa">("escala");
  function escolherDatas(tipo: typeof relatorio) {
    setRelatorio(tipo);
    janelaImpressao.current?.showModal();
  }

  function imprimir(inicio: number, fim: number) {
    const periodo = { inicio, fim };
    if (alertas.length > 0 && !window.confirm(`A escala tem ${alertas.length} alerta(s): ${alertas.slice(0, 3).join(" · ")}${alertas.length > 3 ? " · …" : ""}. Imprimir mesmo assim?`)) return;
    if (relatorio !== "completa" && !selecionados.length) return;
    const dados = { ...estado, staff: selecionados, approval: aprovacao };
    const agrupar = separar ? ordem1 : "";
    const html = relatorio === "completa" ? htmlCompleta(estado, versao, alterado, periodo)
      : relatorio === "folgas" ? htmlFolgas(dados, undefined, periodo, agrupar)
      : htmlEscala(dados, undefined, periodo, agrupar);
    janelaImpressao.current?.close();
    imprimirHtml(html);
  }

  async function importarPlanilha(arquivo: File) {
    setErro(null);
    setMensagem("Lendo planilha...");
    try {
      const { estado: novo, resumo } = await lerPlanilhaEscala(await arquivo.arrayBuffer(), estado.start, estado);
      novo.offPairs = estado.offPairs;
      novo.extraPeople = estado.extraPeople;
      if (resumo.colaboradores === 0) throw new Error(`nenhum colaborador encontrado para ${rotuloPeriodo(estado.start)}${resumo.abasIgnoradas.length > 0 ? ` — abas ignoradas: ${resumo.abasIgnoradas.join(", ")}` : ""}`);
      const ignoradas = resumo.abasIgnoradas.length > 0 ? ` Abas ignoradas: ${resumo.abasIgnoradas.join(", ")}.` : "";
      const setores = Object.entries(resumo.setores).map(([setor, n]) => `${setor} ${n}`).join(", ");
      if (resumo.geral) {
        const g = resumo.geral;
        const previa = [
          "Escala geral • "+rotuloPeriodo(estado.start)+" • "+g.dias+" dias",
          setores+" • "+g.faltas+" falta(s) • "+g.pendentes+" jornada(s) sem horário na planilha",
          "Adicionar ("+g.novos.length+"): "+(g.novos.join(", ") || "ninguém"),
          "Atualizar ("+g.revisados.length+"): "+(g.revisados.join(", ") || "ninguém"),
          "Confira nomes, regimes e intervalos. Horários são mensais. Pessoas ausentes da planilha e datas anteriores dos cadastrados serão preservadas.",
          "Aplicar na tela? Para gravar, use Salvar equipe e escala."
        ].join("\n");
        if (!window.confirm(previa)) { setMensagem(null); return; }
        setEstado(novo);
        setAba("Colaboradores");
        setMensagem("Escala geral lida. Novos: "+g.novos.length+" • Atualizados: "+g.revisados.length+" • Jornadas sem horário na planilha: "+g.pendentes+". Revise e salve.");
        return;
      }
      if (!window.confirm(`Importar ${resumo.colaboradores} colaborador(es) para ${rotuloPeriodo(estado.start)} (${setores})? A escala atual será substituída até você salvar.${ignoradas}`)) {
        setMensagem(null);
        return;
      }
      setEstado(novo);
      setSemana(semanaDoMes(novo.start));
      setDiaCobertura(0);
      setMensagem(`Planilha importada: ${resumo.colaboradores} colaborador(es), ${resumo.diasComOcupacao} dias de ocupação. Revise e salve.${ignoradas}`);
    } catch (falha) {
      setMensagem(null);
      setErro(`Planilha inválida: ${falha instanceof Error ? falha.message : String(falha)}`);
    }
  }

  const totalDiasMes = diasNoMes(estado.start);
  const faixas = semanasCalendario(estado.start);
  const semanasDoMes = faixas.length;
  const semanaEfetiva = Math.min(semana, semanasDoMes - 1);
  const semanaAtual = faixas[semanaEfetiva]!.inicio;
  const diasVisiveis = estado.days.slice(semanaAtual, faixas[semanaEfetiva]!.fim);
  const staffDetalhe = detalhe === null ? null : estado.staff[detalhe] ?? null;
  const {GRUPOS,JANELAS,setoresCobertura,lista}=catalogoEscala(estado);
  const opcoesSetor = Array.from(new Set([...setoresCobertura,...estado.staff.map(s=>s.sector)])).sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const staffVisivel = ordenarEquipe(estado.staff,[],ordem1,ordem2).filter(({s})=>
    !filtrosEquipe.length || filtrosEquipe.some(f=>f.setor===s.sector && (!f.turnos.length || f.turnos.includes(s.shift))));
  function filtrarEquipe(setor?:string,turno?:string){
    setMarcados([]);
    setFiltrosEquipe(atuais=>{
      if(setor===undefined)return [];
      if(turno===undefined)return atuais.some(f=>f.setor===setor)
        ? atuais.filter(f=>f.setor!==setor) : [...atuais,{setor,turnos:[]}];
      return atuais.map(f=>f.setor!==setor?f:{setor,turnos:f.turnos.includes(turno)
        ? f.turnos.filter(t=>t!==turno) : [...f.turnos,turno]});
    });
  }
  const chavePessoa = (i:number)=>JSON.stringify([i,estado.staff[i]?.name]);
  const selecionados = staffVisivel.filter(({i})=>!marcados.length || marcados.includes(chavePessoa(i))).map(({s})=>s);
  const diasFicha = staffDetalhe?.schedule.slice(0,totalDiasMes) ?? [];
  const trabalhos = diasFicha.filter(v=>v==="T").length;
  const folgasFicha = diasFicha.flatMap((v,d)=>v==="F"?[rotuloDia(estado,d)]:[]);

  const contagem = contar(estado);
  const contagemMes = contagem.slice(0, totalDiasMes);
  const estadoMes = { ...estado, days: estado.days.slice(0, totalDiasMes), staff: estado.staff.map((s) => ({ ...s, schedule: s.schedule.slice(0, totalDiasMes) })) };
  // validar lista a equipe na ordem da escala antes das regras coletivas.
  const validacoes = aba === "Validação" || detalhe !== null ? validar(estadoMes) : [];
  const alertaFicha = detalhe === null ? undefined : validacoes[detalhe]?.alertas;
  const pendencias = problemasEscala(estadoMes);
  const [pedido,setPedido]=useState<{i:number;dia:number}|null>(null);
  const [escolha,setEscolha]=useState(0);
  const [abrir,setAbrir]=useState(false);
  const caixa=useRef<HTMLDialogElement>(null);
  const [hojeBR,setHojeBR]=useState(()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()));
  useEffect(()=>{
    const atualizarData=()=>setHojeBR(new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()));
    const timer=window.setInterval(atualizarData,60000);
    window.addEventListener("focus",atualizarData);
    return ()=>{window.clearInterval(timer);window.removeEventListener("focus",atualizarData);};
  },[]);
  const previa=useMemo(()=>{
    if(!pedido)return estado;
    return {...estado,staff:estado.staff.map((p,i)=>{
      if(i!==pedido.i)return p;
      const schedule=p.schedule.slice();schedule[pedido.dia]="F";
      return {...p,schedule};
    })};
  },[estado,pedido]);
  const conflitos=useMemo(()=>conflitosFolga(previa).filter(c=>chaveData(previa,c.dia)>=hojeBR && (!pedido||
    (c.dia===pedido.dia&&(c.a===pedido.i||c.b===pedido.i)))),[previa,pedido,hojeBR]);
  const indiceInicial=0;
  const assinatura=JSON.stringify([estado.start,conflitos.map(c=>[c.a,c.b,c.dia])]);
  const foco=conflitos[escolha]??conflitos[indiceInicial];
  const pronto=!!baseSalva&&!carregando;
  const anterior=useRef("");
  useEffect(()=>{
    if(!pronto)return;
    if(assinatura!==anterior.current || pedido){
      anterior.current=assinatura;
      setEscolha(indiceInicial);
      setAbrir(conflitos.length>0);
    }
  },[assinatura,pronto,pedido,indiceInicial,conflitos.length]);
  useEffect(()=>{
    const el=caixa.current;
    if(!el)return;
    if(abrir&&foco&&pronto){if(!el.open)el.showModal();}
    else if(el.open)el.close();
  },[abrir,foco,pronto]);
  function fecharProposta(){
    anterior.current=JSON.stringify([estado.start,conflitosFolga(estado).filter(c=>chaveData(estado,c.dia)>=hojeBR).map(c=>[c.a,c.b,c.dia])]);
    setAbrir(false);setPedido(null);
  }
  const propostas=useMemo(()=>abrir&&foco?propostasFolga(estado,previa,foco,hojeBR,pedido?.i):[],[abrir,foco,estado,previa,hojeBR,pedido]);
  const pares = estado.offPairs ?? [];
  const limparPar = () => { setDupla(["",""]); setEditando(null); };
  const invalido = dupla[0] === dupla[1] || dupla.some(n=>!n.trim() || estado.staff.filter(s=>s.name===n).length!==1)
    || pares.some((p,i)=>i!==editando && dupla.every(n=>p.includes(n)));
  const feriadosMes = estado.days.slice(0, totalDiasMes).filter((_, d) => estado.holidays[chaveData(estado, d)]).length;
  const avisos = avisosEscala(estadoMes);
  const coberturaAlertas = alertasCobertura(estadoMes);
  const alertas = [...pendencias, ...avisos];
  const aprovacao: NonNullable<EscalaState["approval"]> = alterado ? { status: "rascunho" } : estado.approval ?? { status: "rascunho" as const };
  const podeAprovar = Boolean(user?.platformRole === "tenant_admin" || user?.role === "admin" || user?.userFunction === "administrador");
  const totalExtras = contagemMes.reduce((a, b) => a + b.totalExtras, 0);
  const custo = balancoExtras(estadoMes,hojeBR).mes.projecao/100;
  const diaCoberturaEfetivo = Math.min(diaCobertura, totalDiasMes - 1);
  const [limitar, setLimitar] = useState(false);
  const [reforco, setReforco] = useState(false);
  const [reverter, setReverter] = useState<{antes:EscalaState; depois:EscalaState}|null>(null);
  const plano = useMemo(() => aba === "Validação" && pendencias.length
    ? planejarFolgas(estado,hojeBR,reforco,limitar) : null, [aba,estado,hojeBR,reforco,limitar,pendencias.length]);
  const bloquearPlano = !podeAprovar || salvando || conflito || carregando || !baseSalva || estado.approval?.status === "publicado" || estado.approval?.status === "aprovado";
  function aplicarPlano() {
    if (!plano || bloquearPlano || !plano.mudancas.length) return;
    setReverter({antes:estado,depois:plano.estado});
    setEstado(plano.estado);
    setReforco(false);
    setLimitar(false);
    setMensagem("Prévia aplicada apenas nesta aba. Confira a cobertura antes de salvar o rascunho.");
  }
  const rotuloStatus = ROTULOS_APROVACAO[aprovacao.status];
  const classeStatus = aprovacao.status === "publicado" ? "esc-badge esc-badge--published" : aprovacao.status === "aprovado" ? "esc-badge esc-badge--approved" : "esc-badge esc-badge--draft";

  if (!baseSalva || carregando) return <main className="p-6"><p role="status">{erro || "Carregando escala…"}</p>{erro && <button type="button" onClick={() => void carregar()}>Tentar novamente</button>}</main>;
  const imprimirTudo = () => escolherDatas("completa");
  const mesImpressao = estado.start.slice(0, 7);
  const primeiro = mesImpressao + "-01";
  const ultimo = mesImpressao + "-" + totalDiasMes;
  return (
    <main className="escala-page min-h-screen p-4 sm:p-8">
      <dialog ref={caixa} onCancel={e=>{e.preventDefault();fecharProposta();}} aria-label="Soluções para conflito de folgas" className="m-auto max-h-[88vh] w-[min(94vw,720px)] overflow-auto rounded-xl p-5 shadow-xl backdrop:bg-black/40">
        {foco && <>
          <div className="flex items-center justify-between gap-2">
            <h2 className="esc-section-title">Conflito de folgas · {rotuloDia(estado,foco.dia)}</h2>
            <button type="button" className="esc-btn" onClick={fecharProposta}>Fechar</button>
          </div>
          <p className="my-3 font-semibold">{estado.staff[foco.a]?.name} e {estado.staff[foco.b]?.name} não podem folgar juntos.</p>
          {pedido && <p>Pedido de folga de {estado.staff[pedido.i]?.name} ainda não aplicado.</p>}
          {conflitos.length>1 && <label className="block text-sm">Revisar conflito ({conflitos.length})
            <select className="my-2 w-full rounded border p-2" value={conflitos.indexOf(foco)} onChange={e=>setEscolha(Number(e.target.value))}>
              {conflitos.map((c,j)=><option key={j} value={j}>{rotuloDia(estado,c.dia)} · {estado.staff[c.a]?.name} + {estado.staff[c.b]?.name}</option>)}
            </select>
          </label>}
          {!propostas.length && <p className="my-3 rounded-lg bg-amber-50 p-3 text-amber-900">{"Nenhuma troca simples disponível na mesma semana. Confira as folgas de domingo, os turnos protegidos e os demais pares."}</p>}
          {propostas.map(({i,destino,extras,custo,resolvidos},j)=>
            <div key={i+"-"+destino} className="my-2 rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{j===0?"Sugestão · ":""}{estado.staff[i]?.name}</strong>
                <button type="button" className={j===0?"esc-btn esc-btn--primary":"esc-btn"} onClick={()=>{
                  atualizar(c=>{
                    if(pedido)c.staff[pedido.i]!.schedule[foco.dia]="F";
                    c.staff[i]!.schedule[foco.dia]="T";
                    c.staff[i]!.schedule[destino]="F";
                  });
                  setPedido(null);
                  setMensagem("Proposta aplicada. Confira a escala e salve o rascunho.");
                }}>Aplicar proposta</button>
              </div>
              <p>Trabalha em {rotuloDia(estado,foco.dia)} e folga em {rotuloDia(estado,destino)} ({diaSemana(estado,destino)}).</p>
              {pedido&&pedido.i!==i&&<p>{estado.staff[pedido.i]?.name} recebe a folga solicitada em {rotuloDia(estado,foco.dia)}.</p>}
              <p className="esc-muted mt-1">Resolve {resolvidos} conflito(s) · Variação de vagas abertas {extras>0?"+":""}{extras} · Custo {custo>0?"+":""}{custo.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</p>
            </div>)}
          <p className="esc-muted mt-2 text-xs">Confira as datas antes de aplicar. Fechar mantém a escala como está.</p>
        </>}
      </dialog>
      <div className="mx-auto w-full max-w-[1600px] space-y-5">
        <HotelSectorNav />
        <dialog ref={janelaImpressao} key={mesImpressao} className="m-auto rounded-xl p-5 shadow-xl backdrop:bg-black/40" aria-label="Período de impressão">
          <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            const dados = new FormData(event.currentTarget);
            const inicio = Number(String(dados.get("inicio")).slice(-2));
            const fim = Number(String(dados.get("fim")).slice(-2));
            if (inicio > fim) return window.alert("A data final deve ser igual ou posterior à inicial.");
            imprimir(inicio, fim);
          }}>
            <h2 className="font-semibold">Imprimir {relatorio === "completa" ? "escala completa" : relatorio}</h2>
            {relatorio!=="completa" && <p>{selecionados.length} colaborador(es) · {separar ? "Separar por "+ordem1 : "Lista única"}</p>}
            <p className="text-sm">Para um único dia, escolha a mesma data nos dois campos.</p>
            <div className="flex flex-wrap gap-3">
              <label>De <input className="rounded border p-2" type="date" name="inicio" required min={primeiro} max={ultimo} defaultValue={primeiro} /></label>
              <label>Até <input className="rounded border p-2" type="date" name="fim" required min={primeiro} max={ultimo} defaultValue={ultimo} /></label>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button className="esc-btn" type="reset">Mês inteiro</button>
              <button className="esc-btn" type="button" onClick={() => janelaImpressao.current?.close()}>Cancelar</button>
              <button className="esc-btn esc-btn--primary" type="submit">Imprimir</button>
            </div>
          </form>
        </dialog>

        <fieldset className="m-0 min-w-0 space-y-5 border-0 p-0" disabled={salvando}>
        <header className="esc-card flex flex-wrap items-center gap-5 p-5">
          <img src="/logo-full-light.svg" alt="Vendor.ai" className="h-10 w-auto object-contain dark:hidden" />
          <img src="/logo-full-dark.svg" alt="" aria-hidden="true" className="hidden h-10 w-auto object-contain dark:block" />
          <div className="min-w-[260px] flex-1">
            <p className="esc-eyebrow">AJ Escala · A&amp;B</p>
            <h1 className="esc-title mt-1 text-2xl font-semibold">Planejamento de equipe e folgas</h1>
            <p className="esc-muted mt-1 text-sm">Escala 5x2, 12x36 e parcial, ocupação, metas, extras e cobertura.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="esc-card-flat flex items-center gap-2 px-3 py-1.5">
              <span className="esc-kpi-label">Período</span>
              <input
                type="month"
                aria-label="Período da escala"
                className="border-0 bg-transparent text-sm"
                value={estado.start.slice(0, 7)}
                onChange={(event) => mudarPeriodo(event.target.value)}
              />
            </label>
            <button type="button" className="esc-btn esc-btn--primary" onClick={gerar}>Gerar / melhorar escala</button>
            <button type="button" className="esc-btn" title="Analisar picos, cobertura e horários do mês" onClick={abrirPensarJornada}>Pensar escala</button>
            <button type="button" className="esc-btn" onClick={() => void salvar()} disabled={!podeAprovar || conflito}>{salvando ? "Salvando..." : "Salvar rascunho"}</button>
            <button type="button" className="esc-btn" onClick={imprimirTudo}>Imprimir escala completa</button>
            <button type="button" className="esc-btn" onClick={exportarCsv}>CSV</button>
            <button type="button" className="esc-btn" onClick={exportarJson}>Backup</button>
            <button type="button" className="esc-btn" title="Importar PDF de escala, Excel ou backup JSON" onClick={() => inputImport.current?.click()}>Importar PDF / Excel / JSON</button>
            <input ref={inputImport} type="file" accept=".pdf,application/pdf,.json,.xlsx,.xls,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; void abrirArquivo(file); event.target.value = ""; }} />
            <button type="button" className="esc-btn" onClick={() => void carregarHistorico()}>Histórico</button>
          </div>
        </header>

        <div className="esc-card-flat flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          <span className="esc-kpi-label">Status</span>
          <span className={classeStatus}>{rotuloStatus}</span>
          <span className="esc-muted text-xs">
            {versao ? `versão ${versao}` : "sem versão salva"}
            {aprovacao.status === "publicado" ? " · esta é a versão oficial do período" : ""}
            {aprovacao.status === "aprovado" ? " · aprovada, aguardando publicação" : ""}
            {aprovacao.status === "rascunho" ? " · rascunho: não vale para a operação" : ""}
          </span>
          {aprovacao.by && <span className="esc-muted text-xs">· por {aprovacao.by}</span>}
          {aprovacao.at && <span className="esc-muted text-xs">· {new Date(aprovacao.at).toLocaleString("pt-BR")}</span>}
          {aprovacao.note && <span className="esc-muted text-xs">· {aprovacao.note}</span>}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {!alterado && podeAprovar && aprovacao.status === "rascunho" && <button type="button" className="esc-btn esc-btn--primary" onClick={() => void aprovar("aprovar")}>Aprovar</button>}
            {!alterado && podeAprovar && aprovacao.status === "aprovado" && <button type="button" className="esc-btn esc-btn--primary" onClick={() => void aprovar("publicar")}>Publicar</button>}
            {!alterado && podeAprovar && aprovacao.status !== "rascunho" && <button type="button" className="esc-btn" onClick={() => void aprovar("reabrir")}>Reabrir</button>}
            {!podeAprovar && <span className="esc-muted text-xs">Aprovação restrita ao administrador.</span>}
          </div>
        </div>

        {alterado && <p role="status" className="esc-alert esc-alert--info">Alterações não salvas no servidor. {falhaLocal ? "Faça Backup antes de sair." : "Cópia temporária nesta aba. Salve antes de fechar."}</p>}
        {conflito && <div role="alert">O servidor tem outra versão. Faça Backup antes de descartar a cópia local. <button type="button" className="esc-btn" onClick={() => {
          if (window.confirm("Descartar a cópia local e abrir a versão do servidor?")) {
            sessionStorage.removeItem(chaveLocal);
            setConflito(false);
            void carregar();
            setMensagem(null);
          }
        }}>Abrir versão do servidor</button></div>}
            {historico.length > 0 && <div className="mt-4"><h3 className="esc-section-title text-sm">Histórico</h3><div className="mt-2 space-y-1 text-xs">{historico.map((v) => <div key={v.id} className="flex items-center justify-between gap-2 border-b py-1.5" style={{ borderColor: "var(--esc-line)" }}><span className="esc-muted">v{v.version} {v.colaboradores != null && " · " + v.colaboradores + " colaboradores"}{v.inicio ? ` · ${rotuloPeriodo(v.inicio)}` : ""} · {new Date(v.createdAt).toLocaleString("pt-BR")}</span><button type="button" className="esc-btn" disabled={alterado || !podeAprovar} onClick={() => void restaurar(v.id)}>Restaurar</button></div>)}</div></div>}
        {erro && (
          <p role="alert" className="esc-alert esc-alert--error">
            <span className="esc-alert__title">Não foi possível concluir</span>
            {erro}
          </p>
        )}
        {mensagem && (!alterado || !mensagem.startsWith("Rascunho salvo")) && <p role="status" className="esc-alert esc-alert--info">{mensagem}</p>}
        {carregando && <p className="esc-muted text-sm">Carregando escala...</p>}

        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            ["Colaboradores", estado.staff.length],
            ["Vagas necessárias no mês", totalExtras],
            ["Pico de extras/dia", Math.max(0, ...contagemMes.map((c) => c.totalExtras))],
            ["Projeção de extras", custo.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })],
            ["Menor equipe fixa", Math.min(...contagemMes.map((c) => c.total))],
          ].map(([label, valor]) => (
            <div key={String(label)} className="esc-card p-4">
              <p className="esc-kpi-label">{label}</p>
              <p className="esc-kpi-value mt-1">{valor}</p>
            </div>
          ))}
        </section>

        <nav aria-label="Seções da escala" className="flex flex-wrap gap-2">
          {ABAS.map((item) => (
            <button key={item} type="button" aria-pressed={aba === item} onClick={() => setAba(item)} className="esc-tab">{item}</button>
          ))}
        </nav>

        <datalist id="cargos-escala">{[...new Set([...(estado.cargosEscala??[]),...estado.staff.map(p=>p.role)])].filter(Boolean).map(c=><option key={c} value={c}/>)}</datalist>
        {aba==="Setores e campos" && <EditorCampos estado={estado} bloqueado={!podeAprovar||salvando||conflito} aplicar={c=>{setEstado(c);setFiltrosEquipe([]);setMarcados([]);setMensagem("Alteração local. Use Salvar rascunho para gravar a escala.");}}/>}
        {aba === "Escala" && (
          <section className="esc-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="esc-section-title">Escala nominal</h2>
                <p className="esc-section-hint mt-1">Clique em T/F para editar e no nome para abrir o cadastro completo. 12x36 fica protegido.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="esc-kpi-label">Semana</span>
                {Array.from({ length: semanasDoMes }, (_, s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={semanaEfetiva === s}
                    onClick={() => setSemana(s)}
                    className="esc-week"
                  >
                    {s + 1}
                    <span className="esc-week-range ml-1">{rotuloDia(estado, faixas[s]!.inicio)}–{rotuloDia(estado, faixas[s]!.fim-1)}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm">1. Setor</strong>
                <button type="button" aria-pressed={!filtrosEquipe.length} className={"esc-btn "+(!filtrosEquipe.length?"esc-btn--primary":"")} onClick={()=>filtrarEquipe()}>Todos</button>
                {opcoesSetor.map(setor=>{
                  const ativo=filtrosEquipe.some(f=>f.setor===setor);
                  return <button key={setor} type="button" aria-pressed={ativo} className={"esc-btn "+(ativo?"esc-btn--primary":"")} onClick={()=>filtrarEquipe(setor)}>{setor||"Sem setor"}</button>;
                })}
              </div>
              {filtrosEquipe.length>0 ? <div className="space-y-2 text-sm">
                <strong>2. Turno</strong>
                {filtrosEquipe.map(({setor,turnos})=><div key={setor} role="group" aria-label={"Turnos de "+setor} className="flex flex-wrap items-center gap-2">
                  <span className="w-28">{setor||"Sem setor"}</span>
                  <button type="button" className={"esc-btn "+(!turnos.length?"esc-btn--primary":"")} aria-pressed={!turnos.length}
                    onClick={()=>{setMarcados([]);setFiltrosEquipe(fs=>fs.map(f=>f.setor===setor?{setor,turnos:[]}:f));}}>Todos</button>
                  {Array.from(new Set(estado.staff.filter(s=>s.sector===setor).map(s=>s.shift))).sort().map(t=>
                    <button key={t} type="button" className={"esc-btn "+(turnos.includes(t)?"esc-btn--primary":"")} aria-pressed={turnos.includes(t)}
                      onClick={()=>filtrarEquipe(setor,t)}>{t==="M"?"Manhã":t==="N"?"Noite":t==="P"?"Parcial":t||"Sem turno"}</button>)}
                </div>)}
              </div> : <p className="esc-muted text-xs">Selecione um ou mais setores para escolher os turnos.</p>}
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <label>Ordenar por <select className="p-2" value={ordem1} onChange={e=>{setOrdem1(e.target.value);if(ordem2===e.target.value)setOrdem2("");}}>
                  {criterios.map(t=><option key={t}>{t}</option>)}</select></label>
                <label>Depois por <select className="p-2" value={ordem2} onChange={e=>setOrdem2(e.target.value)}>
                  <option value="">Sem segundo critério</option>{criterios.filter(t=>t!==ordem1).map(t=><option key={t}>{t}</option>)}</select></label>
                <label><input type="checkbox" checked={separar} onChange={e=>setSeparar(e.target.checked)}/> Separar por {ordem1.toLowerCase()} na impressão</label>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <strong>{selecionados.length} de {staffVisivel.length} para imprimir</strong>
                {marcados.length>0 && <button type="button" className="esc-btn" onClick={()=>setMarcados([])}>Limpar seleção</button>}
                <button type="button" disabled={!selecionados.length} className="esc-btn" onClick={()=>escolherDatas("escala")}>Imprimir escala</button>
                <button type="button" disabled={!selecionados.length} className="esc-btn" onClick={()=>escolherDatas("folgas")}>Imprimir folgas</button>
              </div>
              <p className="esc-muted text-xs">Marque nomes para imprimir só a seleção. Sem marcações, serão impressos todos os nomes filtrados. Alterar os filtros limpa as marcações. O resumo é geral.</p>
            </div>

            <div className="esc-legend mt-4 border-t pt-3" style={{ borderColor: "var(--esc-line)" }}>
              <span className="esc-legend__item"><span className="esc-chip esc-chip--work" aria-hidden="true">T</span> Trabalha</span>
              <span className="esc-legend__item"><span className="esc-chip esc-chip--off" aria-hidden="true">F</span> Folga</span>
              <span className="esc-legend__item ml-auto">12x36: dias travados, não clicáveis</span>
            </div>

            <div className="esc-card-flat mt-3 max-h-[70vh] overflow-auto">
              <table className="esc-table min-w-[1080px]">
                <thead>
                  <tr>
                    <th className="esc-th esc-th--name min-w-[230px]">Colaborador</th>
                    <th className="esc-th min-w-[120px]">Setor / turno</th>
                    <th className="esc-th min-w-[130px]">Regime</th>
                    <th className="esc-th min-w-[150px]">Horário</th>
                    {diasVisiveis.map((_, d) => {
                      const dia = semanaAtual + d;
                      return (
                        <th key={dia} className={`esc-th min-w-[64px]${ehFimDeSemana(estado, dia) ? " esc-th--weekend" : ""}`}>
                          <span>{rotuloDia(estado, dia)}</span>
                          <span className="esc-th-sub">{diaSemana(estado, dia)}</span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {staffVisivel.map(({ s, i }) => (
                    <tr key={i} className="esc-row">
                      <td className="esc-td esc-td--name">
                        <input type="checkbox" className="mr-2" aria-label={"Selecionar "+s.name} checked={marcados.includes(chavePessoa(i))}
                          onChange={()=>{const id=chavePessoa(i);setMarcados(m=>m.includes(id)?m.filter(x=>x!==id):[...m,id]);}}/>
                        <button type="button" onClick={() => setDetalhe(i)} className="esc-name">
                          {s.name || "Sem nome"}
                        </button>
                        <div className="esc-name-role">{s.role}</div>
                      </td>
                      <td className="esc-td">{s.sector} {s.shift}</td>
                      <td className="esc-td text-xs">{s.modeloRegime || s.regime}</td>
                      <td className="esc-td text-xs">
                        {s.start}–{s.end}
                        <br />
                        <span className="esc-sub">{s.breakStart && s.breakEnd ? `${s.breakStart}–${s.breakEnd}` : "sem intervalo"}</span>
                      </td>
                      {diasVisiveis.map((_, d) => {
                        const dia = semanaAtual + d;
                        const v = s.schedule[dia];
                        const travado = v === "—" || s.regime === "12x36";
                        const horarioAjustado = v === "T" && s.overrides?.[chaveData(estado, dia)]
                          ? horarioStaffNoDia(estado, s, dia)
                          : null;
                        return (
                          <td key={dia} className="esc-td">
                            <button
                              type="button"
                              title={`${s.name} · ${rotuloDia(estado, dia)}${v === "—" ? " (não aplicável)" : travado ? " (12x36)" : ""}${horarioAjustado ? ` · horário ajustado ${horarioAjustado.start}–${horarioAjustado.end}${horarioAjustado.breakStart && horarioAjustado.breakEnd ? ` · intervalo ${horarioAjustado.breakStart}–${horarioAjustado.breakEnd}` : ""}` : ""}`}
                              aria-label={`${s.name}, ${rotuloDia(estado, dia)}: ${v === "T" ? "trabalha" : v === "F" ? "folga" : v === "FT" ? "falta" : "não aplicável"}${horarioAjustado ? ", horário ajustado na data" : ""}`}
                              disabled={travado}
                              className={`esc-chip ${v === "T" ? "esc-chip--work" : "esc-chip--off"}${travado ? " esc-chip--locked" : ""}`}
                              onClick={() => alternar(i,dia)}
                            >
                              {v}{horarioAjustado ? "*" : ""}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {staffVisivel.length === 0 && (
                    <tr><td colSpan={4 + diasVisiveis.length} className="esc-td p-6">Nenhum colaborador para estes filtros.</td></tr>
                  )}
                </tbody>
                <tfoot>
                  {[
                    ["Pax noite", diasVisiveis.map((d) => d.pax)],
                    ["Pax manhã", diasVisiveis.map((d) => d.morning)],
                    ["Efetivos", contagem.slice(semanaAtual, semanaAtual + diasVisiveis.length).map((c) => c.total)],
                    ["Extras", contagem.slice(semanaAtual, semanaAtual + diasVisiveis.length).map((c) => c.totalExtras)],
                    ["Tarifa", diasVisiveis.map((_, d) => valorTarifa(estado, semanaAtual + d))],
                  ].map(([label, valores]) => (
                    <tr key={String(label)}>
                      <th colSpan={4} className="esc-foot__label">{label}</th>
                      {(valores as number[]).map((v, d) => (
                        <td key={d} className="esc-foot__value">{v}</td>
                      ))}
                    </tr>
                  ))}
                </tfoot>
              </table>
            </div>
            <p className="esc-muted mt-3 text-xs">T = trabalha · F = folga · FT = falta · — = não aplicável · T* = horário ajustado na data. Em telas menores a tabela rola na horizontal e a coluna de nomes fica fixa.</p>
          </section>
        )}

        {aba === "Ocupação e metas" && (
          <section className="esc-card p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="esc-section-title">Ocupação e metas por turno</h2>
                <p className="esc-section-hint mt-1">Pax do dia e meta de pessoal por grupo. A meta também pode ser recalculada pela matriz.</p>
              </div>
              <button type="button" className="esc-btn" onClick={() => { gerarMetas(estado); setEstado({ ...estado, days: [...estado.days] }); }}>Recalcular metas</button>
            </div>
            <div className="esc-card-flat overflow-auto">
              <table className="esc-table">
                <thead><tr><th className="esc-th">Data</th><th className="esc-th">Pax manhã</th><th className="esc-th">Pax noite</th>{GRUPOS.map((g) => <th key={g} className="esc-th">{g}</th>)}</tr></thead>
                <tbody>{estado.days.slice(0, totalDiasMes).map((day, d) => <tr key={day.date} className="esc-row"><td className="esc-td">{day.date}<span className="esc-th-sub">{diaSemana(estado, d)}</span></td>{(["morning", "pax"] as const).map((key) => <td key={key} className="esc-td"><input type="number" min={0} className="w-20 p-1 text-center text-sm" value={day[key]} onChange={(event) => atualizar((c) => { c.days[d]![key] = Number(event.target.value) || 0; })} /></td>)}{day.targets.map((v, g) => <td key={g} className="esc-td"><input type="number" min={0} className="w-16 p-1 text-center text-sm" value={v} onChange={(event) => atualizar((c) => { c.days[d]!.targets[g] = Number(event.target.value) || 0; })} /></td>)}</tr>)}</tbody>
              </table>
            </div>
          </section>
        )}

        {aba === "Colaboradores" && (
          <section className="esc-card p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="esc-section-title">Cadastro e horários</h2>
                <p className="esc-section-hint mt-1">Jornada calculada pelo regime e pelos horários informados.</p>
              </div>
              <button type="button" className="esc-btn" onClick={imprimirTudo}>Imprimir horários, intervalos e escala</button>
              <button type="button" className="esc-btn esc-btn--primary" disabled={!podeAprovar || conflito} onClick={() => void salvar()}>Salvar equipe e escala</button>
              <button type="button" className="esc-btn" onClick={() => atualizar((c) => c.staff.push({ name: "NOVO COLABORADOR", role: "Auxiliar", sector: lista[2]!.setor, shift: lista[2]!.turno, regime: "5x2 integral", start: "08:00", breakStart: "12:00", breakEnd: "13:00", end: "17:24", sunday: 1, schedule: c.days.map((_, d) => d % 7 < 5 ? "T" : "F") }))}>Adicionar</button>
            </div>
            <div className="esc-card-flat overflow-auto">
              <table className="esc-table"><thead><tr>{["Nome", "Cargo", "Setor", "Turno", "Regime", "Entrada", "Início int.", "Fim int.", "Saída", "Horas", "Ação"].map((h) => <th key={h} className="esc-th">{h}</th>)}</tr></thead>
                {/* EscalaStaff não tem ID. A posição permanece estável durante a digitação. */}
                <tbody>{estado.staff.map((s, i) => <tr key={i} className="esc-row">
                  <td className="esc-td"><button type="button" className="esc-link mr-2" onClick={()=>setDetalhe(i)}>Ficha</button><input className="w-40 p-1 text-sm" aria-label={`Nome do colaborador ${i + 1}`} value={s.name} onChange={(e) => {
                    const valor = e.currentTarget.value;
                    atualizar((c) => { renomear(c,i,valor); });
                  }} /></td>
                  <td className="esc-td"><input className="w-28 p-1 text-sm" list="cargos-escala" aria-label={`Cargo do colaborador ${i + 1}`} value={s.role} onChange={(e) => {
                    const valor = e.currentTarget.value;
                    atualizar((c) => { c.staff[i]!.role = valor; });
                  }} /></td>
                  <td className="esc-td"><EscolhaCampo estado={estado} pessoa={s} campo="sector" mudar={fn=>atualizar(c=>fn(c.staff[i]!))}/></td>
                  <td className="esc-td"><EscolhaCampo estado={estado} pessoa={s} campo="shift" mudar={fn=>atualizar(c=>fn(c.staff[i]!))}/></td>
                  <td className="esc-td"><EscolhaCampo estado={estado} pessoa={s} campo="regime" mudar={fn=>atualizar(c=>fn(c.staff[i]!))}/></td>
                  {(["start", "breakStart", "breakEnd", "end"] as const).map((key) => <td key={key} className="esc-td"><input type="time" className="p-1 text-sm" value={s[key]} onChange={(e) => atualizar((c) => { c.staff[i]![key] = e.target.value; })} /></td>)}
                  <td className="esc-td esc-num text-xs">{fmtHoras(minutosTrabalho(s))}</td>
                  <td className="esc-td"><button type="button" className="esc-btn esc-btn--danger" onClick={() => atualizar((c) => c.staff.splice(i, 1))}>Excluir</button></td>
                </tr>)}</tbody>
              </table>
            </div>
          </section>
        )}

        {aba === "Extras" && (
          <section className="esc-card p-4">
            <CalendarioExtras hoje={hojeBR} key={estado.start} estado={estado} atualizar={atualizar}/>
            <details className="mt-4"><summary>Ver tabela de reforços</summary>
            <div className="esc-card-flat mt-3 overflow-auto"><table className="esc-table"><thead><tr>{["Data", "Setor", "Meta", "Fixos", "Extras", "Janela"].map((h) => <th key={h} className="esc-th">{h}</th>)}</tr></thead><tbody>{contagem.slice(0, totalDiasMes).map((c, d) => c.extras.map((n, g) => n > 0 ? <tr key={`${d}-${g}`} className="esc-row"><td className="esc-td">{rotuloDia(estado, d)}</td><td className="esc-td">{GRUPOS[g]}</td><td className="esc-td esc-num">{estado.days[d]!.targets[g]}</td><td className="esc-td esc-num">{c.ativos[g]}</td><td className="esc-td esc-num font-semibold">{n}</td><td className="esc-td">{JANELAS[g]}</td></tr> : null))}</tbody></table></div></details>
          </section>
        )}

        {aba === "Cobertura" && (
          <section className="esc-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="esc-section-title">Cobertura horária</h2>
              <button type="button" className="esc-btn" onClick={()=>setAba("Setores e campos")}>Editar setores e turnos</button>
            </div>
            {!estado.days[diaCoberturaEfetivo]!.targets.some(v=>v>0) && <p className="esc-alert esc-alert--warn">Não há metas positivas neste dia. <button type="button" className="underline" onClick={()=>setAba("Ocupação e metas")}>Revisar ocupação e metas</button></p>}
            <p className="esc-section-hint mt-1">Equipe prevista a cada 30 minutos, das 04:00 às 23:30.</p>
            <div className="mt-3 flex flex-wrap gap-2">{estado.days.slice(0, totalDiasMes).map((_, d) => <button key={d} type="button" aria-pressed={diaCoberturaEfetivo === d} className="esc-daybtn min-w-[52px]" onClick={() => setDiaCobertura(d)}>{rotuloDia(estado, d)}</button>)}</div>
            <PlanejarJornada
              key={"jornada"+chaveData(estado,diaCoberturaEfetivo)}
              estado={estado}
              d={diaCoberturaEfetivo}
              hoje={hojeBR}
              bloqueado={!podeAprovar||salvando||conflito||carregando||aprovacao.status!=="rascunho"}
              iniciarAutomatico={iniciarJornada}
              onIniciado={() => setIniciarJornada(false)}
              aplicar={s=>{setEstado(s);setMensagem("Ajustes de horário aplicados localmente. Confira a cobertura e salve o rascunho.");}}
            />
            <PlanejarEquipeIA key={"ia"+chaveData(estado,diaCoberturaEfetivo)} estado={estado} d={diaCoberturaEfetivo} hoje={hojeBR} bloqueado={!podeAprovar||salvando||conflito||carregando||aprovacao.status!=="rascunho"} tenantId={tenantId} token={token ?? ""} usuarioId={user?.id} aplicar={s=>{setEstado(s);setMensagem("Cenário aplicado localmente. Confira a cobertura e salve o rascunho.");}}/>
            <PlanejarEquipe key={"equipe"+chaveData(estado,diaCoberturaEfetivo)} estado={estado} d={diaCoberturaEfetivo} hoje={hojeBR} bloqueado={!podeAprovar||salvando||conflito||carregando||aprovacao.status!=="rascunho"} aplicar={s=>{setEstado(s);setMensagem("Proposta aplicada localmente. Confira a cobertura e salve o rascunho.");}}/>
            <GraficoCobertura
              key={chaveData(estado,diaCoberturaEfetivo)}
              estado={estado}
              d={diaCoberturaEfetivo}
              alterar={(g,valor)=>atualizar(c=>{c.days[diaCoberturaEfetivo]!.targets[g]=valor;})}
              atualizar={atualizar}
              linhas={cobertura(estado, diaCoberturaEfetivo)}
              data={rotuloDia(estado, diaCoberturaEfetivo)}
              notificar={setMensagem}
              onMudarDia={(dia)=>{setDiaCobertura(dia);}}
              onVerEscala={()=>{setSemana(Math.max(0,faixas.findIndex(f=>diaCoberturaEfetivo>=f.inicio && diaCoberturaEfetivo<f.fim)));setAba("Escala");}}
            />
          </section>
        )}

        {aba === "Parâmetros" && (
          <section className="grid gap-4 lg:grid-cols-2">
            <div className="esc-card p-4">
              <h2 className="esc-section-title">Tarifas e custo</h2>
              <p className="esc-section-hint mt-1">Valores em R$ por extra/dia. Feriados usam a tarifa de feriado.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {(["weekday", "weekend", "holiday"] as const).map((key) => (
                  <label key={key} className="esc-field-label">
                    {key === "weekday" ? "Dia útil" : key === "weekend" ? "Fim de semana" : "Feriado"}
                    <input type="number" min={0} className="mt-1 w-full p-2 text-sm" value={estado.rates[key]} onChange={(e) => atualizar((c) => { c.rates[key] = Number(e.target.value) || 0; })} />
                  </label>
                ))}
                <label className="esc-field-label">
                  Custo base
                  <input type="number" min={0} className="mt-1 w-full p-2 text-sm" value={estado.cost} onChange={(e) => atualizar((c) => { c.cost = Number(e.target.value) || 0; })} />
                </label>
              </div>
              <button type="button" className="esc-btn mt-3" onClick={() => atualizar((c) => { c.rates.weekday = c.cost; c.rates.weekend = c.cost; c.rates.holiday = c.cost; })}>Aplicar custo base às 3 tarifas</button>
            </div>

            <div className="esc-card p-4">
              <h2 className="esc-section-title">Feriados do mês</h2>
              <p className="esc-section-hint mt-1">Marque os feriados; o dia passa a usar a tarifa de feriado.</p>
              <div className="mt-3 grid grid-cols-7 gap-1">
                {estado.days.slice(0, totalDiasMes).map((_, d) => {
                  const chave = chaveData(estado, d);
                  const ativo = Boolean(estado.holidays[chave]);
                  return (
                    <button key={chave} type="button" aria-pressed={ativo} onClick={() => atualizar((c) => { if (c.holidays[chave]) delete c.holidays[chave]; else c.holidays[chave] = true; })} className="esc-daybtn">
                      <span className="font-semibold">{rotuloDia(estado, d)}</span>
                      <span className="esc-th-sub">{diaSemana(estado, d)}</span>
                    </button>
                  );
                })}
              </div>
              <p className="esc-muted mt-2 text-xs">{feriadosMes} feriado(s) marcado(s) no mês.</p>
            </div>

            <div className="esc-card p-4">
              <h2 className="esc-section-title">Quem não pode folgar junto?</h2>
              <p className="esc-section-hint mt-1">Escolha dois nomes distintos e únicos. Repita para outras combinações e salve o rascunho.</p>
              <div className="my-3 flex flex-wrap items-end gap-2">
                {[0,1].map(i=><label key={i} className="esc-field-label">Colaborador {i+1}
                  <select className="block w-full p-2" value={dupla[i]} onChange={e=>setDupla(dupla.map((n,j)=>i===j?e.target.value:n))}>
                    <option value="">Selecione</option>
                    {estado.staff.map((s,j)=><option key={j} value={s.name} disabled={!s.name.trim() || s.name===dupla[1-i]}>{s.name} · {s.sector} {s.shift}</option>)}
                  </select>
                </label>)}
                <button type="button" className="esc-btn esc-btn--primary" disabled={invalido || (editando===null && pares.length>=1000)} onClick={()=>{
                  const next = pares.slice();
                  next[editando ?? next.length] = dupla;
                  atualizar(c=>{c.offPairs=next;});
                  anterior.current="";
                  limparPar();
                }}>{editando===null?"Adicionar par":"Atualizar par"}</button>
                {editando!==null && <button type="button" className="esc-btn" onClick={limparPar}>Cancelar</button>}
              </div>
              {pares.length===0 && <p>Nenhum par cadastrado.</p>}
              {pares.map((p,i)=><div key={i} className="flex flex-wrap items-center gap-2 py-1">
                <strong className="mr-auto">{p.join(" + ")}</strong>
                <button type="button" className="esc-btn" onClick={()=>{setDupla([...p]);setEditando(i);}}>Editar</button>
                <button type="button" className="esc-btn esc-btn--danger" onClick={()=>{atualizar(c=>{c.offPairs?.splice(i,1);});limparPar();}}>Excluir</button>
              </div>)}
              {conflitos.length>0 && <button type="button" className="esc-btn mt-2" onClick={()=>{setEscolha(indiceInicial);setAbrir(true);}}>Ver propostas de solução ({conflitos.length})</button>}
              {pendencias.filter(t=>t.includes("folgas simultâneas") || t.includes("Revise o par")).map((t,i)=><p key={i} className="text-sm text-red-700">{t}</p>)}
            </div>
            <div className="esc-card p-4">
              <h2 className="esc-section-title">Pares críticos</h2>
              <p className="esc-section-hint mt-1">Um par por linha, nomes separados por vírgula. A Validação avisa quando estiverem juntos no mesmo dia.</p>
              <textarea className="mt-2 h-28 w-full p-2 text-sm" value={estado.criticalPairs.map((p) => p.join(", ")).join("\n")} onChange={(e) => atualizar((c) => { c.criticalPairs = e.target.value.split(/\n/).map((linha) => linha.split(",").map((v) => v.trim()).filter(Boolean)).filter((p) => p.length > 0); })} />
            </div>

            <div className="esc-card p-4">
              <h2 className="esc-section-title">Banco de extras</h2>
              <p className="esc-section-hint mt-1">Contatos de reserva para cobrir faltas e picos.</p>
              <button type="button" className="esc-btn mt-2" onClick={() => atualizar((c) => c.extraPeople.push({ name: "", phone: "", role: "", group: 2, groups: [], days: [0, 1, 2, 3, 4, 5, 6], notes: "" }))}>Adicionar contato</button>
              <div className="mt-3 space-y-2">{estado.extraPeople.map((e, i) => <div key={i+"-"+estado.extraPeople.length} className="esc-card-flat grid gap-2 p-2 text-xs sm:grid-cols-2"><input placeholder="Nome" className="p-2" value={e.name} onChange={(ev) => atualizar((c) => { c.extraPeople[i]!.name = ev.target.value; })} /><input placeholder="Telefone" className="p-2" value={e.phone} onChange={(ev) => atualizar((c) => { c.extraPeople[i]!.phone = ev.target.value; })} /><PerfilExtra estado={estado} contato={e} alterar={(role,groups)=>atualizar(c=>{Object.assign(c.extraPeople[i]!,{role,groups,group:groups[0]??2});})}/><button type="button" className="esc-btn esc-btn--danger justify-self-start" onClick={() => { if(Object.values(e.servicos??{}).some(s=>s.realizado))return window.alert("Este contato tem serviços realizados. Confira as confirmações antes de excluir."); if(!Object.keys(e.bookings??{}).length || window.confirm("Excluir o contato e todas as alocações dele nesta escala?")) atualizar((c) => c.extraPeople.splice(i, 1)); }}>Excluir</button></div>)}</div>
            </div>

            <div className="esc-card p-4 lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="esc-section-title">Matriz de metas</h2>
                  <p className="esc-section-hint mt-1">Base por faixa de Pax. Para aplicar a todos os dias, use Recalcular metas. Isso substitui ajustes manuais. Acima de 200 há acréscimo automático em Cozinha/Salão/Confeitaria.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="esc-btn" onClick={() => { gerarMetas(estado); setEstado({ ...estado, days: [...estado.days] }); setMensagem("Metas recalculadas com a matriz atual."); }}>Recalcular metas</button>
                  <button type="button" className="esc-btn" onClick={() => atualizar((c) => { c.matrix = matrizPadrao().map((r,i)=>lista.map((_,j)=>r[j]??c.matrix?.[i]?.[j]??0)); })}>Restaurar padrão</button>
                </div>
              </div>
              <div className="esc-card-flat mt-3 overflow-auto">
                <table className="esc-table">
                  <thead><tr><th className="esc-th esc-th--name">Pax</th>{GRUPOS.map((g) => <th key={g} className="esc-th">{g}</th>)}</tr></thead>
                  <tbody>{NIVEIS.map((nivel, n) => (
                    <tr key={nivel} className="esc-row">
                      <td className="esc-td esc-td--name esc-num">{nivel}</td>
                      {GRUPOS.map((g, j) => (
                        <td key={g} className="esc-td">
                          <input type="number" min={0} className="w-14 p-1 text-center text-sm" value={(estado.matrix ?? MATRIZ_METAS)[n]?.[j] ?? 0} onChange={(e) => atualizar((c) => { const m = (c.matrix ?? MATRIZ_METAS).map((r) => [...r]); m[n]![j] = Number(e.target.value) || 0; c.matrix = m; })} />
                        </td>
                      ))}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>

            <div className="esc-card p-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="esc-section-title">Mínimos por grupo/dia</h2>
                  <p className="esc-section-hint mt-1">Meta mínima mesmo com Pax baixo (ex.: liderança/cozinha fixa).</p>
                </div>
                <button type="button" className="esc-btn" onClick={() => atualizar((c) => { c.minimums = lista.map(()=>0); })}>Zerar mínimos</button>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
                {GRUPOS.map((g, j) => (
                  <label key={g} className="esc-field-label">{g}
                    <input type="number" min={0} className="mt-1 w-full p-2 text-sm" value={(estado.minimums ?? minimosPadrao())[j] ?? 0} onChange={(e) => atualizar((c) => { const m = [...(c.minimums ?? minimosPadrao())]; m[j] = Number(e.target.value) || 0; c.minimums = m; })} />
                  </label>
                ))}
              </div>
            </div>
          </section>
        )}

        {aba === "Validação" && (
          <section className="esc-card p-4">
            <h2 className="esc-section-title">Validação</h2>
            <p className="esc-section-hint mt-1">Pendências impedem aprovação e publicação. O rascunho pode ser salvo.</p>
            {reverter && reverter.depois===estado && <button type="button" className="esc-btn mt-2" disabled={bloquearPlano}
              onClick={()=>{setEstado(reverter.antes);setReverter(null);setMensagem("Ajuste de folgas desfeito.");}}>Desfazer ajuste de folgas</button>}
            {plano && (plano.mudancas.length>0 || plano.bloqueios.length>0) && <section className="esc-card-flat mt-3 p-3" aria-label="Proposta de folgas">
              <h3 className="esc-section-title">Ajustar folgas da equipe</h3>
              <p aria-live="polite">{pendencias.length} bloqueios agora · {plano.restantes.length} após o ajuste · {plano.mudancas.length} novas folgas para {new Set(plano.mudancas.map(m=>m.i)).size} pessoas</p>
              <p className="esc-section-hint">Só dias futuros de trabalho. Mantém folgas, horários ajustados e 12×36. Confira a redução de horas antes de salvar.</p>
              {plano.semMeta>0 && <p className="esc-alert esc-alert--warn">Metas zeradas em {plano.semMeta} dias. Estimativa pela matriz de ocupação, sem gravar metas. Confira Ocupação e metas antes de aprovar.</p>}
              <p>Vagas de extra em aberto por turno no mês · {plano.antes} antes e {plano.depois} depois</p>
              {(limitar || plano.antesSequencias>0) && <label className="block"><input type="checkbox" checked={limitar} onChange={e=>setLimitar(e.target.checked)}/> Incluir folgas adicionais para evitar 7 dias seguidos · {plano.sequencias} pessoas ainda em alerta</label>}
              {(reforco || plano.bloqueios.length>0) && <label className="block"><input type="checkbox" checked={reforco} onChange={e=>setReforco(e.target.checked)}/> Simular também datas que exigem reforço</label>}
              {plano.bloqueios.length>0 && <details><summary>Precisam de revisão ({plano.bloqueios.length})</summary>
                <ul>{plano.bloqueios.map((b,i)=><li key={i}>{b}</li>)}</ul></details>}
              {plano.mudancas.length>0 && <>
                <details className="my-2"><summary>Ver datas, pessoas e impacto por turno</summary>
                  <ul className="max-h-64 overflow-auto">{[...plano.mudancas].sort((a,b)=>a.dia-b.dia).map(m=>
                    <li key={m.i+"-"+m.dia}>{rotuloDia(estado,m.dia)} · {m.grupo} · {estado.staff[m.i]!.name} · {m.motivo}{m.extra?" · requer reforço":""}</li>)}</ul>
                </details>
                <button className="esc-btn esc-btn--primary" type="button" disabled={bloquearPlano} onClick={aplicarPlano}>Aplicar na tela sem salvar</button>
                {bloquearPlano && <p>É necessário um rascunho editável, atualizado e com permissão de gestão.</p>}
              </>}
            </section>}
              {conflitos.length>0 && <button type="button" className="esc-btn mt-2" onClick={()=>{setEscolha(indiceInicial);setAbrir(true);}}>Ver propostas de solução ({conflitos.length})</button>}
            {pendencias.length > 0 && (
              <div className="esc-alert esc-alert--error mt-3">
                <details open={!plano?.mudancas.length}><summary className="esc-alert__title">Pendências que impedem aprovação e publicação ({pendencias.length})</summary>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {pendencias.map((item, i) => <li key={i}>{item}</li>)}
                </ul></details>
              </div>
            )}
            {avisos.length > 0 && (
              <div className="esc-alert esc-alert--warn mt-3">
                <p className="esc-alert__title">Avisos ({avisos.length})</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {avisos.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </div>
            )}
            {coberturaAlertas.length > 0 && (
              <div className="esc-alert esc-alert--warn mt-3">
                <p className="esc-alert__title">Cobertura ({coberturaAlertas.length})</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {coberturaAlertas.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
                <p className="mt-1 text-xs">Detalhes por dia e grupo na aba Extras.</p>
              </div>
            )}
            <p className="esc-muted mt-2 text-xs">Clique no nome ou no alerta para editar o cadastro e as folgas. Pares críticos são configurados na aba Parâmetros.</p>
            <div className="esc-card-flat mt-3 overflow-auto">
              <table className="esc-table">
                <thead><tr><th className="esc-th esc-th--name">Colaborador / regra</th><th className="esc-th">Alertas</th></tr></thead>
                <tbody>{validacoes.map((row, i) => (
                  <tr key={i} className="esc-row"
                    style={{ cursor: i < estadoMes.staff.length ? "pointer" : undefined }}
                    onClick={i < estadoMes.staff.length && !salvando ? () => setDetalhe(i) : undefined}>
                    <td className="esc-td esc-td--name">
                      {i < estadoMes.staff.length ? (
                        <button type="button" className="esc-name" aria-label={`Editar ${row.nome}`}
                          onClick={e => { e.stopPropagation(); setDetalhe(i); }}>
                          {row.nome} <span className="esc-link ml-2 text-xs">Editar</span>
                        </button>
                      ) : row.nome}
                    </td>
                    <td className="esc-td">{row.alertas === "OK" ? <span className="esc-badge esc-badge--published">OK</span> : <span className="esc-badge esc-badge--warn">{row.alertas}</span>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>

          </section>
        )}

        </fieldset>
        {ponto && <dialog ref={abrirPonto} className="esc-modal m-auto max-h-[88vh] w-[min(920px,94vw)] overflow-auto rounded-xl p-5" onCancel={()=>setPonto(null)} aria-label="Conferir horários de ponto">
          <form onSubmit={e=>{e.preventDefault();aplicarPonto(e.currentTarget);}}>
            <div className="flex items-center justify-between"><strong>{ponto.sector} · Horários de ponto · 5x2</strong>
              <button type="button" className="esc-btn" onClick={()=>setPonto(null)}>Fechar ×</button></div>
            <p className="my-3 text-sm">Documento de {ponto.first}/{ponto.period.split("-").reverse().join("/")}. Os horários e o regime valem para o mês inteiro. As folgas existentes serão mantidas. Novos cadastros começam sem dias marcados.</p>
            <p className="mb-3 text-sm">Vincule cada nome ao cadastro correto ou escolha Adicionar. Para folguistas, selecione somente um turno base. A alternância não é automática.</p>
            {ponto.horarios.map((h,i)=><div key={i} className="grid gap-2 border-t py-3 sm:grid-cols-3">
              <strong>{h.name}</strong>
              <select aria-label={"Cadastro de "+h.name} name={"p"+i} required defaultValue="" className="min-w-0 rounded border p-2">
                <option disabled value="">Escolher cadastro</option><option value="ignorar">Ignorar</option><option value="novo">Adicionar como novo</option>
                {estado.staff.map((p,j)=>p.sector===ponto.sector && p.regime!=="12x36" ? <option key={j} value={j}>{p.name} · {p.shift}</option>:null)}
              </select>
              <select aria-label={"Horário de "+h.name} name={"h"+i} className="min-w-0 rounded border p-2" defaultValue={h.opcoes.length>1?"-1":"0"}>
                {h.opcoes.length>1 && <option value="-1">Escolher turno base</option>}
                {h.opcoes.map((op,j)=><option key={j} value={j}>{op.join(" · ")}</option>)}
              </select>
            </div>)}
            <button type="submit" className="esc-btn esc-btn--primary">Aplicar ao rascunho</button>
          </form>
        </dialog>}
        {detalhe !== null && staffDetalhe ? (
          <dialog ref={abrirFicha} className="esc-modal esc-ficha" aria-label="Detalhes do colaborador"
            onCancel={e=>{e.preventDefault();setDetalhe(null);}}
            onClick={e=>{if(e.target===e.currentTarget)setDetalhe(null);}}>
            <div className="esc-ficha-conteudo">
              <div className="esc-ficha-topo">
                <div>
                  <h2 className="esc-title text-xl font-semibold">{staffDetalhe.name || "Sem nome"}</h2>
                  <p className="esc-muted mt-1 text-sm">{staffDetalhe.role} · {staffDetalhe.sector} {staffDetalhe.shift} · {staffDetalhe.modeloRegime || staffDetalhe.regime}</p>
                </div>
                <button type="button" className="esc-btn" onClick={() => setDetalhe(null)}>Fechar ×</button>
              </div>
              <fieldset disabled={salvando} className="esc-ficha-corpo">
              {aba === "Validação" && <div className="mt-3 text-sm" aria-live="polite">
                {alertaFicha && alertaFicha !== "OK" ? <p className="rounded-lg bg-amber-50 p-3 text-amber-900">{alertaFicha}</p>
                  : <p className="esc-badge esc-badge--published">OK</p>}
                <p className="esc-muted mt-2">Após editar, feche a ficha e clique em Salvar rascunho no topo da página.</p>
              </div>}

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="esc-field-label">Nome<input className="mt-1 w-full p-2 text-sm" value={staffDetalhe.name} onChange={(e) => { const nome=e.target.value; atualizar(c=>renomear(c,detalhe,nome)); }} /></label>
                <label className="esc-field-label">Cargo<input className="mt-1 w-full p-2 text-sm" list="cargos-escala" value={staffDetalhe.role} onChange={(e) => atualizar((c) => { c.staff[detalhe]!.role = e.target.value; })} /></label>
                <label className="esc-field-label">Setor<EscolhaCampo estado={estado} pessoa={staffDetalhe} campo="sector" mudar={fn=>atualizar(c=>fn(c.staff[detalhe]!))}/></label>
                <label className="esc-field-label">Turno<EscolhaCampo estado={estado} pessoa={staffDetalhe} campo="shift" mudar={fn=>atualizar(c=>fn(c.staff[detalhe]!))}/></label>
                <label className="esc-field-label">Regime<EscolhaCampo estado={estado} pessoa={staffDetalhe} campo="regime" mudar={fn=>atualizar(c=>fn(c.staff[detalhe]!))}/></label>
                <div className="esc-field-label self-end">Jornada: <span className="esc-title esc-num font-semibold">{fmtHoras(minutosTrabalho(staffDetalhe))}</span></div>
                {(["start", "breakStart", "breakEnd", "end"] as const).map((key) => (
                  <label key={key} className="esc-field-label">{key === "start" ? "Entrada" : key === "breakStart" ? "Início do intervalo" : key === "breakEnd" ? "Fim do intervalo" : "Saída"}<input type="time" className="mt-1 w-full p-2 text-sm" value={staffDetalhe[key]} onChange={(e) => atualizar((c) => { c.staff[detalhe]![key] = e.target.value; })} /></label>
                ))}
              </div>

              <div className="esc-card-flat mt-5 p-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>{new Date(primeiro+"T12:00:00").toLocaleDateString("pt-BR",{month:"long",year:"numeric"})}</strong>
                  <span className="text-sm">{trabalhos} dias de trabalho · {fmtHoras(trabalhos*minutosTrabalho(staffDetalhe))} previstos · {folgasFicha.length} folgas · {diasFicha.filter(v=>v==="FT").length} faltas · {diasFicha.filter(v=>v==="—").length} não aplicáveis</span>
                </div>
                {staffDetalhe.regime!=="12x36" && <div className="my-2 flex flex-wrap gap-2 text-xs" aria-label="Folgas de domingo a sábado">
                  {faixas.map(({inicio,fim})=>{
                    const dias=staffDetalhe.schedule.slice(inicio,fim);
                    const n=dias.filter(v=>v==="F").length;
                    const parcial=fim-inicio<7;
                    const fora=dias.every(v=>v==="—");
                    return <span key={inicio} className={"rounded border p-2 "+(!fora && !parcial && n<2?"bg-amber-50 text-amber-900":"")}>
                      {rotuloDia(estado,inicio)}–{rotuloDia(estado,fim-1)} · {fora?"N/A":n+(n===1?" folga":" folgas")+(parcial?" (semana parcial)":n===1?" · falta 1":n===0?" · faltam 2":"")}
                    </span>;
                  })}
                </div>}
                <p className="my-2 text-sm"><strong>Folgas</strong>  {folgasFicha.join(" · ") || "Nenhuma"}</p>
                <div className="overflow-x-auto">
                  <div className="grid min-w-[620px] grid-cols-7 gap-1 text-center text-xs">
                    {["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"].map(d=><strong key={d}>{d}</strong>)}
                    {diasFicha.map((v,dia)=>{
                      const protegido = staffDetalhe.regime==="12x36";
                      if (v==="—" && !protegido) return <button key={dia} type="button"
                        className="rounded-lg border p-1.5" style={{gridColumnStart:dia===0?new Date(primeiro+"T12:00:00").getDay()+1:undefined}}
                        onClick={()=>{if(window.confirm("Marcar "+rotuloDia(estado,dia)+" como trabalho?")) atualizar(c=>{c.staff[detalhe]!.schedule[dia]="T";});}}>
                        {dia+1} · N/A · Definir</button>;
                      const trabalha = v==="T";
                      const horarioDia = trabalha ? horarioStaffNoDia(estado, staffDetalhe, dia) : null;
                      const ajusteDia = trabalha && Boolean(staffDetalhe.overrides?.[chaveData(estado, dia)]);
                      return <button key={dia} type="button" disabled={protegido} onClick={()=>alternar(detalhe,dia)}
                        style={{gridColumnStart:dia===0?new Date(primeiro+"T12:00:00").getDay()+1:undefined,
                          background:trabalha?"#e3f5ec":v==="FT"?"#ffe1db":v==="F"?"#fff1cb":"#eee",
                          color:trabalha?"#155841":"#433a2c"}}
                        className="rounded-lg border p-1.5">
                        <strong>{dia+1} · {trabalha?"Trabalho":v==="F"?"Folga":v==="FT"?"Falta":"N/A"}</strong>
                        {horarioDia && <><span className="block">{horarioDia.start}–{horarioDia.end}{ajusteDia ? " *" : ""}</span>
                          <span className="block text-[10px]">{horarioDia.breakStart && horarioDia.breakEnd ? "Pausa "+horarioDia.breakStart+"–"+horarioDia.breakEnd : "Sem pausa cadastrada"}</span></>}
                      </button>;
                    })}
                  </div>
                </div>
                <p className="esc-muted mt-2 text-xs">Os campos de entrada, intervalo e saída acima são o padrão do mês. Cada dia mostra o horário efetivo; * indica ajuste por data, feito na Cobertura ou na Agenda do dia. N/A indica dia fora da escala. Dias de 12x36 e N/A ficam protegidos.</p>
              </div>
              </fieldset>
            </div>
          </dialog>
        ) : null}
        <footer className="esc-card-flat p-3 text-xs">
          <span className="esc-muted">Simulação gerencial. Confirme domingos, feriados, intervalos e contratos com o RH antes de publicar a escala.</span>
          <Link href="/hotelaria" className="esc-link ml-2">Voltar à Hotelaria</Link>
        </footer>
      </div>
    </main>
  );
}


function PlanejarEquipe({estado,d,hoje,aplicar,bloqueado}:{estado:EscalaState;d:number;hoje:string;aplicar:(s:EscalaState)=>void;bloqueado:boolean}){
  const {GRUPOS,JANELAS,setoresCobertura}=catalogoEscala(estado);
  const [trocas,setTrocas]=useState(true);
  const [previa,setPrevia]=useState<{base:EscalaState;plano:ReturnType<typeof comporEquipe>}|null>(null);
  const plano=previa?.base===estado?previa.plano:null;
  const data=chaveData(estado,d);
  function calcular(){
    const agora=new Date();
    const diaBR=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(agora);
    const hora=new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(agora);
    return comporEquipe(estado,d,diaBR,trocas,hora);
  }
  const reais=(v:number)=>v.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  return <section className="my-3 space-y-3 rounded-xl border bg-white p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>Composição da equipe · {rotuloDia(estado,d)} · Todos os setores</strong>
      <button type="button" className="esc-btn esc-btn--primary" disabled={data<hoje}
        onClick={()=>setPrevia({base:estado,plano:calcular()})}>Sugerir equipe</button>
    </div>
    {data<hoje?<p>Selecione hoje ou uma data futura para simular.</p>:data===hoje?
      <p>Hoje serão sugeridos apenas extras para turnos que ainda não começaram.</p>:
      <label><input type="checkbox" checked={trocas} onChange={e=>{setTrocas(e.target.checked);setPrevia(null);}}/> Priorizar trocas de folga na mesma semana antes de sugerir extras</label>}
    {plano && data>=hoje && <>
      {plano.divergentes.length>0 && <p className="rounded bg-amber-50 p-2 text-amber-950">Usamos as metas do dia. Diferenças em relação à matriz de ocupação · {plano.divergentes.join(" · ")}</p>}
      <div className="flex flex-wrap gap-4 font-semibold">
        <span>Vagas por turno · {plano.iniciais.reduce((a,b)=>a+b,0)} em aberto → {plano.faltas.reduce((a,b)=>a+b,0)} restantes</span>
        <span>Diárias sugeridas · {reais(plano.acoes.reduce((n,a)=>n+a.valor,0))}</span>
      </div>
      {plano.acoes.map((a,i)=><div key={i} className="rounded border p-3">
        <b>{a.nome}</b> · {GRUPOS[a.grupo]} · {a.valor?reais(a.valor):"Sem diária adicional"}
        <p>{a.motivo}</p>
      </div>)}
      {!plano.acoes.length && <p>Nenhuma nova alocação sugerida. Confira as metas, os horários e a disponibilidade dos extras.</p>}
      {plano.faltas.map((n,g)=>n>0?<p key={g} className="font-semibold text-red-700">{GRUPOS[g]} · {JANELAS[g]} · {n} vaga(s) sem cobertura</p>:null)}
      <strong className="block">Tempo sem cobertura por setor · antes e depois</strong>
      <p>Uma pessoa faltando por 30 minutos equivale a 30 minutos-pessoa. Lacunas por intervalo podem continuar mesmo com o turno completo.</p>
      {setoresCobertura.map((nome,i)=><p key={nome}>{nome} · {plano.antes[i]} → {plano.depois[i]} minutos-pessoa</p>)}
      <p>Confirme as funções e a disponibilidade com a equipe. Cada extra pode assumir um turno por dia. Nenhuma mensagem será enviada.</p>
      {bloqueado && <p>Para aplicar, use um rascunho editável e sem conflito de versão.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="esc-btn esc-btn--primary" disabled={bloqueado||!plano.acoes.length} onClick={()=>{
          const novo=calcular();
          if(JSON.stringify(novo.estado)!==JSON.stringify(plano.estado)){setPrevia({base:estado,plano:novo});window.alert("A proposta mudou. Revise novamente.");return;}
          if(window.confirm("Aplicar todas as sugestões no rascunho? Revise os horários antes de salvar.")){aplicar(novo.estado);setPrevia(null);}
        }}>Aplicar ao rascunho</button>
        <button className="esc-btn" type="button" onClick={()=>setPrevia(null)}>Dispensar</button>
      </div>
    </>}
  </section>;
}

function compararCobertura(l:ReturnType<typeof cobertura>[number],i:number){
  const detalhe=l.detalhes[i]!;
  const faixa=detalhe.faixas[0]!;
  const ativos=detalhe.turnos.filter(g=>g.inicio<=faixa.de && g.fim>faixa.de);
  const matriz=ativos.length?ativos.reduce((n,g)=>n+g.sugestao,0):null;
  const disponiveis=faixa.presentes.length;
  const meta=faixa.meta;
  const falta=meta===null?0:Math.max(0,meta-disponiveis);
  const faltamMatriz=matriz===null?0:Math.max(0,matriz-disponiveis);
  const saldo=meta===null?"Sem meta":falta?(falta===1?"Falta 1":"Faltam "+falta):
    disponiveis===meta?(faltamMatriz?"Meta do dia atendida":"Meta atendida"):(disponiveis-meta)+" acima da meta";
  const referencia=matriz===meta?"":"Matriz "+matriz+" · "+(faltamMatriz?(faltamMatriz===1?"falta 1":"faltam "+faltamMatriz):"atendida");
  return {meta,disponiveis,falta,saldo,referencia,faltamMatriz};
}

type EditorCoberturaTipo = "novo-extra" | "novo-colaborador" | "editar";

type EditorCoberturaState = {
  tipo: EditorCoberturaTipo;
  setor: number;
  setorNome: string;
  grupoInicial: number;
  alvo?: { extra: boolean; indice: number };
};

type PessoaAgenda = { nome: string; setor: string; funcao: string; tipo: string; inicio: string; fim: string; pausa: string; volta: string };

function indiceDoDia(estado: EscalaState, data: string) {
  return estado.days.findIndex((_, i) => chaveData(estado, i) === data);
}

function EditorAlocacao({
  estado, d, setorNome, grupoInicial, tipo, alvo, horaSlot, fimSlot,
  atualizar, notificar, onFechar, onIrParaDia,
}: {
  estado: EscalaState;
  d: number;
  setorNome: string;
  grupoInicial: number;
  tipo: EditorCoberturaTipo;
  alvo?: { extra: boolean; indice: number };
  horaSlot: string;
  fimSlot: string;
  atualizar: (fn: (c: EscalaState) => void) => void;
  notificar: (msg: string) => void;
  onFechar: () => void;
  onIrParaDia: (d: number) => void;
}) {
  const {GRUPOS,JANELAS,lista}=catalogoEscala(estado);
  const dataAtual = chaveData(estado, d);
  const alvoExtra = alvo?.extra ? estado.extraPeople[alvo.indice] : undefined;
  const alvoStaff = alvo && !alvo.extra ? estado.staff[alvo.indice] : undefined;
  const grupoAlvo = alvoExtra?.bookings?.[dataAtual] ?? grupoInicial;
  const servicoAtual = alvoExtra ? servicoExtra(estado, d, grupoAlvo, alvoExtra) : null;
  const horarioAlvo = alvoStaff ? horarioStaffNoDia(estado, alvoStaff, d) : null;
  const gruposDoSetor = GRUPOS.map((nome, g) => ({ nome, g })).filter(({ g }) => lista[g]!.setor === setorNome);
  const editando = tipo === "editar";
  const [data, setData] = useState(dataAtual);
  const [grupo, setGrupo] = useState(grupoAlvo);
  const [escopo, setEscopo] = useState<"dia" | "periodo">("dia");
  const [inicio, setInicio] = useState(alvoExtra ? servicoAtual?.entrada ?? horaSlot : alvoStaff ? horarioAlvo?.start ?? horaSlot : horaSlot);
  const [fim, setFim] = useState(alvoExtra ? servicoAtual?.saida ?? fimSlot : alvoStaff ? horarioAlvo?.end ?? fimSlot : fimSlot);
  const [contato, setContato] = useState("__novo__");
  const [novoNome, setNovoNome] = useState("");
  const [novoTelefone, setNovoTelefone] = useState("");
  const [novoRole, setNovoRole] = useState("");
  const staffElegiveis = estado.staff.map((s, i) => ({ s, i })).filter(({ s }) => s.sector === setorNome && s.regime !== "12x36");
  const [staffIndex, setStaffIndex] = useState<number>(() => {
    if (alvoStaff && alvo) return alvo.indice;
    return staffElegiveis.find(({ s }) => s.schedule[d] !== "T")?.i ?? staffElegiveis[0]?.i ?? -1;
  });
  const [erro, setErro] = useState<string | null>(null);
  const diaSemanaData = /^\d{4}-\d{2}-\d{2}$/.test(data) ? new Date(`${data}T12:00:00`).getDay() : -1;
  const livres = estado.extraPeople.map((p, i) => ({ p, i }))
    .filter(({ p }) => !p.bookings?.[data] && p.name.trim() && p.days.includes(diaSemanaData));
  const usaPeriodo = editando || escopo === "periodo";
  const inicioMes = estado.start;
  const fimMes = chaveData(estado, Math.max(0, diasNoMes(estado.start) - 1));
  const janelaGrupo = JANELAS[grupo]?.split("–") ?? ["", ""];

  function concluir(indiceDia: number, mensagem: string) {
    notificar(mensagem);
    onFechar();
    if (indiceDia !== d) onIrParaDia(indiceDia);
  }

  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro(null);
    const indiceDia = indiceDoDia(estado, data);
    if (indiceDia < 0 || indiceDia >= diasNoMes(estado.start)) {
      setErro("Escolha uma data dentro do mês da escala.");
      return;
    }
    if (usaPeriodo) {
      const a = minutos(inicio), b = minutos(fim);
      if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) {
        setErro("Informe um horário de início e saída válido, com a saída depois da entrada.");
        return;
      }
    }

    if (tipo === "novo-extra") {
      const inicioFinal = usaPeriodo ? inicio : janelaGrupo[0] ?? "";
      const fimFinal = usaPeriodo ? fim : janelaGrupo[1] ?? "";
      const base = { local: GRUPOS[grupo]!, entrada: inicioFinal, saida: fimFinal, valor: valorTarifa(estado, indiceDia) };
      if (contato === "__novo__") {
        const nome = novoNome.trim(), funcao = novoRole.trim(), telefone = novoTelefone.trim();
        if (!nome || !funcao) { setErro("Informe o nome e a função do extra."); return; }
        if (estado.extraPeople.length >= 500) { setErro("Banco de extras cheio."); return; }
        const numero = telefone.replace(/\D/g, "");
        if (estado.extraPeople.some((p) => p.name.trim().toLowerCase() === nome.toLowerCase() || (numero && p.phone.replace(/\D/g, "") === numero))) {
          setErro("Já existe um contato com esse nome ou telefone.");
          return;
        }
        atualizar((c) => {
          c.extraPeople.push({
            name: nome, phone: telefone, role: funcao, group: grupo, groups: [grupo],
            days: [0, 1, 2, 3, 4, 5, 6], notes: "", bookings: { [data]: grupo },
            ...(usaPeriodo ? { servicos: { [data]: base } } : {}),
          });
        });
        concluir(indiceDia, `${nome} adicionado como extra em ${data} · ${inicioFinal}–${fimFinal}.`);
        return;
      }
      const indiceExtra = Number(contato);
      const pessoa = estado.extraPeople[indiceExtra];
      if (!pessoa || !livres.some(({ i }) => i === indiceExtra)) {
        setErro("Escolha um contato disponível para essa data.");
        return;
      }
      atualizar((c) => {
        const p = c.extraPeople[indiceExtra]!;
        (p.bookings ??= {})[data] = grupo;
        if (usaPeriodo) (p.servicos ??= {})[data] = base;
        else delete p.servicos?.[data];
      });
      concluir(indiceDia, `${pessoa.name} adicionado como extra em ${data} · ${inicioFinal}–${fimFinal}.`);
      return;
    }

    if (tipo === "novo-colaborador") {
      const s = estado.staff[staffIndex];
      if (!s) { setErro("Escolha um colaborador."); return; }
      if (s.sector !== setorNome) { setErro("Selecione um colaborador deste setor."); return; }
      if (s.regime === "12x36") { setErro("Colaboradores 12x36 são protegidos; ajuste o horário na ficha do colaborador."); return; }
      const atual = s.schedule[indiceDia] ?? "F";
      if (atual === "—") { setErro("Este dia não é aplicável para o colaborador."); return; }
      atualizar((c) => {
        const p = c.staff[staffIndex]!;
        if (p.schedule[indiceDia] !== "T") p.schedule[indiceDia] = "T";
        if (usaPeriodo) (p.overrides ??= {})[data] = { start: inicio, end: fim };
        else delete p.overrides?.[data];
      });
      concluir(indiceDia, `${s.name} ${atual === "T" ? "já estava escalado" : "adicionado à escala"} em ${data}${usaPeriodo ? ` · ${inicio}–${fim}` : ""}.`);
      return;
    }

    if (tipo === "editar" && alvo) {
      if (alvo.extra) {
        const p = estado.extraPeople[alvo.indice];
        if (!p) { setErro("Extra não encontrado."); return; }
        const g = p.bookings?.[dataAtual] ?? grupoAlvo;
        const atual = servicoExtra(estado, d, g, p);
        atualizar((c) => {
          const e = c.extraPeople[alvo.indice]!;
          (e.servicos ??= {})[dataAtual] = { ...atual, entrada: inicio, saida: fim };
        });
        concluir(d, `Horário de ${p.name} ajustado em ${dataAtual}: ${inicio}–${fim}.`);
      } else {
        const s = estado.staff[alvo.indice];
        if (!s) { setErro("Colaborador não encontrado."); return; }
        atualizar((c) => {
          const p = c.staff[alvo.indice]!;
          (p.overrides ??= {})[dataAtual] = { ...(p.overrides?.[dataAtual] ?? {}), start: inicio, end: fim };
        });
        concluir(d, `Horário de ${s.name} ajustado em ${dataAtual}: ${inicio}–${fim}.`);
      }
    }
  }

  function restaurar() {
    if (!alvo) return;
    if (alvo.extra) {
      const p = estado.extraPeople[alvo.indice];
      if (!p) return;
      const g = p.bookings?.[dataAtual] ?? grupoAlvo;
      const janela = JANELAS[g]!.split("–");
      const atual = servicoExtra(estado, d, g, p);
      atualizar((c) => {
        const e = c.extraPeople[alvo.indice]!;
        (e.servicos ??= {})[dataAtual] = { ...atual, entrada: janela[0]!, saida: janela[1]! };
      });
      setInicio(janela[0]!);
      setFim(janela[1]!);
      notificar(`Horário do turno restaurado para ${p.name}.`);
      return;
    }
    const s = estado.staff[alvo.indice];
    if (!s) return;
    atualizar((c) => {
      const p = c.staff[alvo.indice]!;
      if (p.overrides) delete p.overrides[dataAtual];
    });
    setInicio(s.start);
    setFim(s.end);
    notificar(`Horário padrão restaurado para ${s.name}.`);
  }

  function remover() {
    if (!alvo) return;
    if (alvo.extra) {
      const p = estado.extraPeople[alvo.indice];
      if (!p || !window.confirm(`Retirar ${p.name} de ${dataAtual}?`)) return;
      atualizar((c) => {
        const e = c.extraPeople[alvo.indice]!;
        delete e.bookings?.[dataAtual];
        delete e.servicos?.[dataAtual];
      });
      notificar(`${p.name} retirado de ${dataAtual}.`);
    } else {
      const s = estado.staff[alvo.indice];
      if (!s || !window.confirm(`Marcar ${s.name} como folga em ${dataAtual}?`)) return;
      atualizar((c) => {
        const p = c.staff[alvo.indice]!;
        p.schedule[d] = "F";
        if (p.overrides) delete p.overrides[dataAtual];
      });
      notificar(`${s.name} marcado como folga em ${dataAtual}.`);
    }
    onFechar();
  }

  const rotuloData = dataAtual.split("-").reverse().join("/");

  return <form onSubmit={enviar} className="space-y-3 rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm">
    <div className="flex items-center justify-between gap-2">
      <strong>{tipo === "novo-extra" ? "Adicionar extra" : tipo === "novo-colaborador" ? "Adicionar colaborador" : "Ajustar horário"}</strong>
      <button type="button" className="esc-btn" onClick={onFechar}>Cancelar</button>
    </div>
    {erro && <p role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-red-800">{erro}</p>}
    {editando ? (
      <p>{alvoExtra ? alvoExtra.name : alvoStaff?.name} · {rotuloData}</p>
    ) : (
      <label className="block">Data
        <input className="mt-1 block w-full rounded border p-2" type="date" min={inicioMes} max={fimMes} value={data} onChange={(e) => setData(e.target.value)} />
      </label>
    )}
    {tipo === "novo-extra" && <>
      <label className="block">Turno/setor da vaga
        <select className="mt-1 block w-full rounded border p-2" value={grupo} onChange={(e) => setGrupo(Number(e.target.value))}>
          {gruposDoSetor.map(({ nome, g }) => <option key={g} value={g}>{nome} · {JANELAS[g]}</option>)}
        </select>
      </label>
      <label className="block">Contato
        <select className="mt-1 block w-full rounded border p-2" value={contato} onChange={(e) => setContato(e.target.value)}>
          <option value="__novo__">Novo contato (cadastrar agora)</option>
          {livres.map(({ p, i }) => <option key={i} value={i}>{p.name} · {p.role || "Sem função"}</option>)}
        </select>
      </label>
      {contato === "__novo__" && <div className="grid gap-2 sm:grid-cols-2">
        <label>Nome<input className="mt-1 block w-full rounded border p-2" value={novoNome} onChange={(e) => setNovoNome(e.target.value)} /></label>
        <label>Função<input className="mt-1 block w-full rounded border p-2" value={novoRole} onChange={(e) => setNovoRole(e.target.value)} /></label>
        <label>Telefone<input className="mt-1 block w-full rounded border p-2" type="tel" value={novoTelefone} onChange={(e) => setNovoTelefone(e.target.value)} /></label>
      </div>}
    </>}
    {tipo === "novo-colaborador" && (
      <label className="block">Colaborador
        <select className="mt-1 block w-full rounded border p-2" value={staffIndex} onChange={(e) => setStaffIndex(Number(e.target.value))}>
          <option value={-1}>Selecione</option>
          {staffElegiveis.map(({ s, i }) => {
            const indiceData = indiceDoDia(estado, data);
            const status = indiceData >= 0 ? s.schedule[indiceData] : "F";
            return <option key={i} value={i}>{s.name} · {s.shift} · {s.modeloRegime || s.regime}{status === "T" ? " · já escalado" : status === "FT" ? " · falta" : " · folga"}</option>;
          })}
        </select>
      </label>
    )}
    {editando ? (
      <div className="grid gap-2 sm:grid-cols-2">
        <label>Entrada<input className="mt-1 block w-full rounded border p-2" type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} /></label>
        <label>Saída<input className="mt-1 block w-full rounded border p-2" type="time" value={fim} onChange={(e) => setFim(e.target.value)} /></label>
      </div>
    ) : (
      <fieldset className="space-y-2">
        <legend className="font-semibold">Cobertura</legend>
        <label className="flex items-center gap-2"><input type="radio" name={`escopo-${setorNome}-${tipo}`} checked={escopo === "dia"} onChange={() => setEscopo("dia")} /> Dia inteiro</label>
        <label className="flex items-center gap-2"><input type="radio" name={`escopo-${setorNome}-${tipo}`} checked={escopo === "periodo"} onChange={() => setEscopo("periodo")} /> Período específico</label>
        {escopo === "periodo" && <div className="grid gap-2 sm:grid-cols-2">
          <label>Entrada<input className="mt-1 block w-full rounded border p-2" type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} /></label>
          <label>Saída<input className="mt-1 block w-full rounded border p-2" type="time" value={fim} onChange={(e) => setFim(e.target.value)} /></label>
        </div>}
        <p className="text-xs text-slate-600">{escopo === "dia" ? (tipo === "novo-extra" ? `Usa a janela do turno ${janelaGrupo[0]}–${janelaGrupo[1]}.` : "Usa o horário padrão do colaborador.") : "Vale somente para a data e o intervalo informados."}</p>
      </fieldset>
    )}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className="esc-btn esc-btn--primary">{editando ? "Salvar horário" : tipo === "novo-extra" ? "Adicionar extra" : "Adicionar colaborador"}</button>
      {editando && <button type="button" className="esc-btn" onClick={restaurar}>Restaurar horário padrão</button>}
      {editando && <button type="button" className="esc-btn esc-btn--danger" onClick={remover}>Retirar do dia</button>}
    </div>
    <p className="text-xs text-slate-600">As alterações ficam no rascunho local até você clicar em Salvar rascunho na tela de Escalas.</p>
  </form>;
}

function GraficoCobertura({ estado, d, linhas, data, alterar, atualizar, notificar, onMudarDia, onVerEscala }: {
  estado: EscalaState;
  d: number;
  linhas: ReturnType<typeof cobertura>;
  data: string;
  alterar: (g: number, valor: number) => void;
  atualizar: (fn: (c: EscalaState) => void) => void;
  notificar: (msg: string) => void;
  onMudarDia: (d: number) => void;
  onVerEscala: () => void;
}) {
  const [filtro, setFiltro] = useState(-1);
  const [indice, setIndice] = useState(0);
  const [selecionado,selecionar]=useState<number|null>(null);
  const [editor, setEditor] = useState<EditorCoberturaState | null>(null);
  const caixa=useRef<HTMLDialogElement>(null);
  const agendaCaixa = useRef<HTMLDialogElement>(null);
  const periodo=selecionado===null?undefined:linhas[selecionado];
  useEffect(()=>{
    if(selecionado!==null && caixa.current && !caixa.current.open)caixa.current.showModal();
  },[selecionado]);
  const {GRUPOS,lista,setoresCobertura}=catalogoEscala(estado);
  const JANELAS=catalogoEscala(estado).JANELAS;
  const setores = setoresCobertura
    .map((nome, i) => ({ nome, i, cor: ["#0D9488", "#3974C5", "#D78B19", "#9563C7"][i%4] }))
    .filter(s => filtro === -1 || filtro === s.i);
  const serie = linhas.map(l => {
    const comparativos=l.detalhes.map((_,i)=>compararCobertura(l,i));
    return {...l,comparativos,total:setores.reduce((n,s)=>n+l.setores[s.i],0),
      faltam:setores.reduce((n,s)=>n+comparativos[s.i]!.falta,0)};
  });
  const pico = Math.max(0, ...serie.map(l => l.total));
  const dataChave = chaveData(estado, d);
  const agendaPessoas: PessoaAgenda[] = [];
  for (const s of estado.staff) {
    if (s.schedule[d] !== "T") continue;
    const h = horarioStaffNoDia(estado, s, d);
    agendaPessoas.push({ nome: s.name, setor: s.sector, funcao: s.role, tipo: "Fixo", inicio: h.start, fim: h.end, pausa: h.breakStart, volta: h.breakEnd });
  }
  for (const p of estado.extraPeople) {
    const g = p.bookings?.[dataChave];
    if (g === undefined) continue;
    const serv = servicoExtra(estado, d, g, p);
    agendaPessoas.push({ nome: p.name, setor: lista[g]!.setor, funcao: p.role, tipo: "Extra", inicio: serv.entrada, fim: serv.saida, pausa: "", volta: "" });
  }
  agendaPessoas.sort((a, b) => (minutos(a.inicio) || 0) - (minutos(b.inicio) || 0) || a.nome.localeCompare(b.nome, "pt-BR"));
  const horaSelecionada = periodo ? minutos(periodo.hora) : NaN;

  function grupoPadraoSetor(setorIndex: number): number {
    const ativos = periodo?.detalhes[setorIndex]?.turnos ?? [];
    return ativos[0]?.g ?? lista.findIndex((grupo) => grupo.setor === setoresCobertura[setorIndex]);
  }

  function abrirNovo(tipo: "novo-extra" | "novo-colaborador", setor: number, setorNome: string) {
    setEditor({ tipo, setor, setorNome, grupoInicial: grupoPadraoSetor(setor) });
  }

  function abrirEdicao(setor: number, setorNome: string, p: PessoaCobertura) {
    const indicePessoa = p.extra ? p.extraIndex : p.staffIndex;
    if (indicePessoa === undefined) return;
    setEditor({ tipo: "editar", setor, setorNome, grupoInicial: grupoPadraoSetor(setor), alvo: { extra: p.extra, indice: indicePessoa } });
  }

  const atual = serie[indice] ?? serie[0];
  if (!atual) return null;
  return (
    <div className="mt-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar cobertura por setor">
        {["Todos", ...setoresCobertura].map((nome, i) => (
          <button key={nome} type="button" className="esc-daybtn" aria-pressed={filtro === i - 1}
            onClick={() => setFiltro(i - 1)}>{nome}</button>
        ))}
      </div>
      <div className="esc-card-flat p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>Cobertura em {data}</strong>
          <span className="text-sm">{pico ? "Pico de " + pico + " às " + serie.find(l => l.total === pico)?.hora : "Sem cobertura registrada"}</span>
        </div>
        <div className="my-3 space-y-2 text-sm" aria-live="polite">
          <strong>Às {atual.hora} · {atual.total} {atual.total===1?"disponível":"disponíveis"}</strong>
          <div className="flex flex-wrap gap-2">
            {setores.map(s=>{
              const c=atual.comparativos[s.i]!;
              return <button type="button" key={s.nome} className="min-w-[190px] flex-1 rounded-lg border p-3 text-left"
                style={{borderTop:"4px solid "+s.cor,backgroundColor:c.falta?"#fff1f2":c.faltamMatriz?"#fffbeb":"#fff",color:"#172033"}}
                onClick={()=>selecionar(indice)}>
                <strong>{s.nome}</strong>
                <div className="my-1">Necessários <b>{c.meta??"—"}</b> · Disponíveis <b>{c.disponiveis}</b></div>
                <strong className={c.falta?"text-lg text-red-700":c.faltamMatriz?"text-amber-900":c.meta===null?"text-slate-500":"text-teal-800"}>{c.saldo}</strong>
                {c.referencia && <div className="mt-1 font-semibold text-amber-900">{c.referencia}</div>}
              </button>;
            })}
          </div>
          {atual.comparativos.some((c,i)=>c.referencia && (filtro===-1||filtro===i)) &&
            <p className="rounded bg-amber-50 p-2 text-amber-950">A meta do dia difere da matriz de ocupação. Clique no setor para revisar o turno. O gráfico usa a meta do dia.</p>}
        </div>
        <div className="overflow-x-auto">
          <div className="flex" style={{ minWidth: 920 }}>
            {serie.map((l, i) => (
              <button type="button" key={l.hora} className="flex flex-1 flex-col items-center justify-end rounded-sm"
                style={{ height: 248, minWidth: 0, padding: 0, background: atual.hora === l.hora ? "rgba(205,163,58,.2)" : undefined }}
                aria-label={l.hora + " · " + setores.map(s => s.nome + " " + l.setores[s.i]+" disponíveis, "+l.comparativos[s.i]!.saldo).join(", ")}
                aria-pressed={atual.hora === l.hora} onFocus={() => setIndice(i)} aria-haspopup="dialog" onClick={() => {setIndice(i);selecionar(i);}} onMouseEnter={() => setIndice(i)}>
                {l.faltam>0 && <b className="rounded bg-red-100 px-1 text-xs text-red-800">−{l.faltam}</b>}
                <span className="text-xs font-semibold">{l.total}</span>
                <span className="flex w-4 flex-col-reverse overflow-hidden rounded-t" style={{ height: 166 * l.total / (pico || 1) }}>
                  {setores.map(s => <span key={s.nome} style={{ backgroundColor: s.cor, flexGrow: l.setores[s.i] }} />)}
                </span>
                <span className="mt-1 text-xs">{l.hora.endsWith(":00") ? l.hora.slice(0, 2) + "h" : "·"}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="esc-section-hint mt-2">Em vermelho, quantas pessoas faltam nos setores exibidos, sem compensar com sobras de outros setores. Clique na coluna para ver os nomes. O gráfico mostra fixos e extras alocados no início de cada período, descontando intervalos.</p>
      </div>
      <dialog ref={caixa} onClose={()=>{selecionar(null);setEditor(null);agendaCaixa.current?.close();}} aria-labelledby="titulo-cobertura"
        className="m-auto rounded-xl bg-white text-slate-900 shadow-xl backdrop:bg-black/50"
        style={{width:"min(760px,95vw)",maxHeight:"88dvh",overflowY:"auto",overscrollBehavior:"contain",padding:0}}>
        {periodo && <>
          <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-white p-4">
            <h3 id="titulo-cobertura" className="font-semibold">Equipe e demanda · {data} · {periodo.hora}–{periodo.fim}</h3>
            <div className="flex items-center gap-2">
              <button type="button" className="esc-btn" onClick={()=>agendaCaixa.current?.showModal()}>Agenda do dia</button>
              <button type="button" className="esc-btn" onClick={()=>caixa.current?.close()}>Fechar</button>
            </div>
          </div>
          <div className="space-y-4 p-4 text-sm">
            <p>A demanda é uma referência por turno. Na sobreposição, as metas dos turnos são somadas. O cálculo da matriz usa a ocupação, a matriz e os mínimos configurados.</p>
            {setores.map(({i,nome,cor})=>{
              const s=periodo.detalhes[i]!;
              const faixas=s.faixas.filter((f,j)=>{
                const ant=s.faixas[j-1];
                return !ant || ant.meta!==f.meta || ant.presentes.length!==f.presentes.length || ant.presentes.some((p,k)=>p!==f.presentes[k]);
              });
              return <section key={nome} className="space-y-2 rounded-lg border p-3" style={{borderLeft:"4px solid "+cor}}>
                <h4 className="font-semibold">{nome}</h4>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="esc-btn" onClick={() => abrirNovo("novo-extra", i, nome)}>+ Extra</button>
                  <button type="button" className="esc-btn" onClick={() => abrirNovo("novo-colaborador", i, nome)}>+ Colaborador</button>
                </div>
                {editor && editor.setor === i && (
                  <EditorAlocacao
                    key={`${editor.tipo}:${editor.setor}:${editor.alvo?.extra ? "e" : "f"}:${editor.alvo?.indice ?? "novo"}`}
                    estado={estado}
                    d={d}
                    setorNome={editor.setorNome}
                    grupoInicial={editor.grupoInicial}
                    tipo={editor.tipo}
                    alvo={editor.alvo}
                    horaSlot={periodo.hora}
                    fimSlot={periodo.fim}
                    atualizar={atualizar}
                    notificar={notificar}
                    onFechar={() => setEditor(null)}
                    onIrParaDia={onMudarDia}
                  />
                )}
                {faixas.map((f,j)=>{
                  const saldo=f.meta===null?null:f.presentes.length-f.meta;
                  return <div key={f.de} className="flex flex-wrap gap-2 rounded bg-slate-50 p-2">
                    <b>{horaCobertura(f.de)}–{faixas[j+1]?horaCobertura(faixas[j+1]!.de):periodo.fim}</b>
                    <span>{f.presentes.length} disponíveis</span>
                    {saldo===null?<span>Sem meta neste horário</span>:<>
                      <span>Meta {f.meta}</span>
                      <strong className={saldo<0?"text-red-700":"text-teal-800"}>{saldo<0?"Faltam "+(-saldo):saldo>0?saldo+" acima da meta":"Meta atendida"}</strong>
                    </>}
                    {faixas.length>1 && <span className="w-full">{f.presentes.map(p=>p.nome).join(", ") || "Sem equipe disponível"}</span>}
                  </div>;
                })}
                {s.pessoas.length===0 && <p>Ninguém escalado neste período.</p>}
                {s.pessoas.map((p,k)=>{
                  const ativo=s.faixas.some(f=>f.presentes.includes(p));
                  return <div key={k} className="flex flex-wrap items-center gap-2 border-b py-1">
                    <span className="flex-1">
                      <strong>{p.nome}</strong> · {p.cargo} · {p.extra?"Extra":p.turno} · {horaCobertura(p.inicio)}–{horaCobertura(p.fim)}
                      {p.volta>p.pausa && <span> · Intervalo {horaCobertura(p.pausa)}–{horaCobertura(p.volta)}</span>}
                      {!ativo && <b> · Em intervalo</b>}
                    </span>
                    <button type="button" className="esc-btn esc-btn--quiet" onClick={() => abrirEdicao(i, nome, p)}>Ajustar horário</button>
                  </div>;
                })}
                {s.turnos.map(g=><div key={g.g} className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div><strong>{g.nome} · {JANELAS[g.g]}</strong><p>{g.pax} hóspedes · Matriz {g.sugestao} · Meta do dia {g.meta}</p></div>
                  <form key={g.meta} className="flex items-center gap-2" onSubmit={e=>{
                    e.preventDefault();
                    const valor=Number(new FormData(e.currentTarget).get("meta"));
                    if(Number.isSafeInteger(valor)&&valor>=0&&valor!==g.meta&&window.confirm("Alterar a meta de "+g.nome+" em "+data+" de "+g.meta+" para "+valor+" no turno inteiro?"))alterar(g.g,valor);
                  }}>
                    <input aria-label={"Meta de "+g.nome} className="w-16 rounded border p-2" name="meta" type="number" required min={0} step={1} defaultValue={g.meta}/>
                    <button type="submit" className="esc-btn">Ajustar turno</button>
                  </form>
                </div>)}
              </section>;
            })}
            <p>Os ajustes de meta valem para o turno inteiro desta data. Os ajustes de equipe podem valer para o dia inteiro ou para um período específico. Use Salvar rascunho na tela de Escalas para gravar no servidor.</p>
          </div>
        </>}
      </dialog>
      <dialog ref={agendaCaixa} aria-labelledby="titulo-agenda-dia"
        className="m-auto rounded-xl bg-white text-slate-900 shadow-xl backdrop:bg-black/50"
        style={{width:"min(720px,95vw)",maxHeight:"88dvh",overflowY:"auto",overscrollBehavior:"contain",padding:0}}>
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-white p-4">
          <h3 id="titulo-agenda-dia" className="font-semibold">Agenda de trabalho · {data}{periodo ? ` · ${periodo.hora}–${periodo.fim}` : ""}</h3>
          <button type="button" className="esc-btn" onClick={() => agendaCaixa.current?.close()}>Fechar</button>
        </div>
        <div className="space-y-3 p-4 text-sm">
          <p>{agendaPessoas.length} {agendaPessoas.length === 1 ? "pessoa escalada" : "pessoas escaladas"} neste dia.</p>
          {agendaPessoas.length === 0 && <p>Ninguém escalado neste dia.</p>}
          {agendaPessoas.map((p, k) => {
            const a = minutos(p.inicio), b = minutos(p.fim), pi = minutos(p.pausa), pv = minutos(p.volta);
            const temIntervalo = Boolean(p.pausa && p.volta);
            const emIntervalo = temIntervalo && Number.isFinite(pi) && Number.isFinite(pv) && pi <= horaSelecionada && horaSelecionada < pv;
            const presente = Number.isFinite(horaSelecionada) && a <= horaSelecionada && horaSelecionada < b && !emIntervalo;
            return <div key={`${p.nome}-${k}`} className="flex flex-wrap items-center gap-2 border-b py-1">
              <span className="flex-1">
                <strong>{p.nome}</strong> · {p.setor} · {p.tipo} · {p.inicio}–{p.fim}
                {temIntervalo && <span> · Intervalo {p.pausa}–{p.volta}</span>}
              </span>
              {Number.isFinite(horaSelecionada) && <strong className={presente ? "text-teal-700" : "text-slate-500"}>{presente ? "No período" : emIntervalo ? "Em intervalo" : "Fora do período"}</strong>}
            </div>;
          })}
          <div className="flex flex-wrap gap-2 border-t pt-3">
            <button type="button" className="esc-btn esc-btn--primary" onClick={() => { agendaCaixa.current?.close(); caixa.current?.close(); onVerEscala(); }}>Ver na grade da escala</button>
          </div>
        </div>
      </dialog>
      <div className="esc-card-flat overflow-auto">
        <table className="esc-table"><thead><tr><th className="esc-th">Hora</th>
          {setores.map(s => <th key={s.nome} className="esc-th">{s.nome}</th>)}
          {filtro === -1 && <th className="esc-th">Total</th>}
        </tr></thead><tbody>{serie.map(l => <tr key={l.hora} className="esc-row">
          <td className="esc-td esc-num"><button type="button" className="underline" onClick={()=>selecionar(serie.indexOf(l))}>{l.hora}</button></td>
          {setores.map(s=>{
            const c=l.comparativos[s.i]!;
            return <td key={s.nome} className="esc-td esc-num" style={c.falta?{background:"#fff1f2",color:"#991b1b"}:undefined}>
              <button type="button" onClick={()=>selecionar(serie.indexOf(l))}>
                {c.meta===null?c.disponiveis+" · Sem meta":<><b>{c.disponiveis} de {c.meta}</b> · {c.saldo}</>}
                {c.referencia && <span className="block text-xs text-amber-900">{c.referencia}</span>}
              </button>
            </td>;
          })}
          {filtro === -1 && <td className="esc-td esc-num font-semibold">{l.total}{l.faltam>0 && <span className="block text-red-700">{l.faltam===1?"Falta 1":"Faltam "+l.faltam}</span>}</td>}
        </tr>)}</tbody></table>
      </div>
    </div>
  );
}

const tonsExtras = [
  ["#ffedd5","#9a3412"],["#fee2e2","#991b1b"],["#dbeafe","#1e40af"],["#e0e7ff","#3730a3"],
  ["#cffafe","#155e75"],["#fce7f3","#9d174d"],["#f3e8ff","#6b21a8"],["#d1fae5","#065f46"]
].map(([backgroundColor,color])=>({backgroundColor,color}));

type FiltroCalendario = {setor:string;turnos:number[]};
function alternarSetorCalendario(fs:FiltroCalendario[],setor:string):FiltroCalendario[]{
  return fs.some(f=>f.setor===setor)?fs.filter(f=>f.setor!==setor):[...fs,{setor,turnos:[]}];
}
function gruposCalendario(fs:FiltroCalendario[],setoresDoExtra:ReturnType<typeof catalogoEscala>["setoresDoExtra"]){
  return new Set(setoresDoExtra.flatMap(({setor,turnos})=>{
    const filtro=fs.find(f=>f.setor===setor);
    if(fs.length && !filtro)return [];
    return filtro?.turnos.length?filtro.turnos:turnos.map(t=>t.g);
  }));
}
function CalendarioExtras({estado,atualizar,hoje}:{hoje:string;estado:EscalaState;atualizar:(fn:(c:EscalaState)=>void)=>void}) {
  const janela = useRef<HTMLDialogElement>(null);
  const [dia,setDia] = useState(0);
  const [filtros,setFiltros]=useState<FiltroCalendario[]>([]);
  const estilo=(ativo:boolean)=>"esc-btn "+(ativo?"esc-btn--primary":"");
  function mudarTurno(setor:string,g?:number){
    setFiltros(fs=>fs.map(f=>f.setor!==setor?f:{setor,turnos:g===undefined?[]:alternarTurnoExtra(f.turnos,g)}));
  }
  const {GRUPOS,JANELAS,setoresDoExtra}=catalogoEscala(estado);
  const grupos=gruposCalendario(filtros,setoresDoExtra);
  const [abertas,setAbertas] = useState(false);
  const mes = useMemo(()=>vagasExtras(estado),[estado]);
  const inicio = new Date(estado.start+"T12:00:00");
  const data = chaveData(estado,dia);
  const visiveis=mes.map(lista=>lista.filter(v=>grupos.has(v.g) && (abertas?v.faltam>0&&v.date>=hoje:v.meta>0||v.alocados.length>0)));
  const resumo = visiveis.flat().filter(v=>v.date>=hoje);
  const demanda = resumo.reduce((n,v)=>n+v.meta,0);
  const faltam = resumo.reduce((n,v)=>n+v.faltam,0);
  const {dias,mes:saldo}=balancoExtras(estado,hoje,grupos);
  const diario=dias[dia]!;
  const [avulso,setAvulso]=useState(-1);
  const diaAtual=(mes[dia]??[]).filter(v=>grupos.has(v.g)&&(v.meta||v.alocados.length||avulso===v.g));
  const reais=(n:number)=>n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  const moeda=(centavos:number)=>reais(centavos/100);
  const vagas=diaAtual.reduce((n,v)=>n+v.meta,0);
  const pendentes=diaAtual.reduce((n,v)=>n+v.faltam,0);
  function vincular(i:number,g:number) {
    atualizar(c=>{
      const p=c.extraPeople[i];
      if(!p)return;
      p.bookings ??= {};
      if(g<0){delete p.bookings[data];delete p.servicos?.[data];}
      else if(p.bookings[data]===undefined)p.bookings[data]=g;
    });
  }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="esc-section-title">Extras · {inicio.toLocaleDateString("pt-BR",{month:"long",year:"numeric"})}</h2>
      <strong className="text-sm">Hoje em diante · {demanda} vagas · {demanda-faltam} cobertas · {faltam} em aberto</strong>
    </div>
    <div className="my-3 space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Setores de extras">
        <strong>1. Setor</strong>
        <button type="button" className={estilo(!filtros.length)} aria-pressed={!filtros.length} onClick={()=>setFiltros([])}>Todos</button>
        {setoresDoExtra.map(({setor})=>{
          const ativo=filtros.some(f=>f.setor===setor);
          return <button key={setor} type="button" className={estilo(ativo)} aria-pressed={ativo}
            onClick={()=>setFiltros(fs=>alternarSetorCalendario(fs,setor))}>{setor}</button>;
        })}
      </div>
      {!filtros.length ? <p className="esc-muted text-xs">Selecione um ou mais setores para escolher os turnos.</p> :
        <div className="space-y-2">
          <strong>2. Turno e horário</strong>
          {filtros.map(({setor,turnos})=><div key={setor} role="group" aria-label={"Turnos de "+setor} className="flex flex-wrap items-center gap-2">
            <span className="w-28">{setor}</span>
            <button type="button" className={estilo(!turnos.length)} aria-pressed={!turnos.length} onClick={()=>mudarTurno(setor)}>Todos</button>
            {setoresDoExtra.find(s=>s.setor===setor)?.turnos.map(({g,rotulo})=>
              <button key={g} type="button" className={estilo(turnos.includes(g))} aria-pressed={turnos.includes(g)}
                onClick={()=>mudarTurno(setor,g)}>{rotulo} · {JANELAS[g]}</button>)}
          </div>)}
        </div>}
      <label className="flex items-center gap-2"><input type="checkbox" checked={abertas} onChange={e=>setAbertas(e.target.checked)}/> Só vagas abertas</label>
    </div>
    <div className="my-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {([
        ["Realizados",saldo.feitos,saldo.real],
        ["A realizar · hoje em diante",saldo.futuros,saldo.restante],
        ["Projeção do mês",saldo.total,saldo.projecao],
        ["Agendados",saldo.agendados,saldo.contratado],
        ["Vagas em aberto",saldo.abertos,saldo.estimado],
        ["Passados a confirmar",saldo.pendentes,saldo.conferir],
      ] as const).map(([titulo,n,valor])=><div key={titulo} className="esc-card-flat p-3">
        <p className="esc-section-hint">{titulo}</p>
        <strong className="esc-num text-lg">{n} · {moeda(valor)}</strong>
      </div>)}
    </div>
    <p className="esc-section-hint">Projeção = realizados + agendados + vagas abertas pela tarifa do dia. Os valores seguem os setores e turnos selecionados. “Só vagas abertas” filtra apenas o calendário.</p>
    {(saldo.semRegistro>0||saldo.pendentes>0)&&<p className="my-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
      Fora da projeção · {saldo.semRegistro} vagas passadas sem registro e {saldo.pendentes} serviços a confirmar. Abra a data e confirme quem trabalhou.
    </p>}
    <p className="esc-section-hint">Cada faixa mostra vagas abertas / necessárias. Clique na data para definir os nomes nos turnos filtrados.</p>
    <div className="mt-3 overflow-auto">
      <div className="grid min-w-[940px] grid-cols-7 gap-1">
        {["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"].map(d=><strong key={d} className="p-2 text-center text-xs">{d}</strong>)}
        {visiveis.map((itens,d)=>{
          return <button key={d} type="button" style={{gridColumnStart:d===0?inicio.getDay()+1:undefined}}
            aria-label={`Abrir extras de ${rotuloDia(estado,d)}`}
            className="flex min-h-[94px] flex-col gap-1 rounded-lg border p-2 text-left hover:border-amber-500"
            onClick={()=>{setDia(d);setAvulso(-1);janela.current?.showModal();}}>
            <span className="flex w-full justify-between gap-1"><strong>{d+1}</strong><span className="text-xs">{itens.length ? itens.reduce((n,v)=>n+v.faltam,0)+(chaveData(estado,d)<hoje?" s/ registro":" abertas") : ""}</span></span>
            {itens.length>0 && <span className="text-xs text-left">
              {dias[d]!.feitos>0 && <span className="block font-semibold">Feitos {dias[d]!.feitos} · {moeda(dias[d]!.real)}</span>}
              {dias[d]!.futuros>0 && <span className="block">Prev. {moeda(dias[d]!.restante)}</span>}
              {dias[d]!.pendentes>0 && <span className="block">{dias[d]!.pendentes} a confirmar</span>}
            </span>}
            {itens.map(v=><span key={v.g} className="flex w-full justify-between rounded px-1 py-1 text-xs" style={tonsExtras[v.g]}>
              {GRUPOS[v.g]} <b>{v.alocados.length>v.meta?"! ":""}{v.faltam}/{v.meta}</b>
            </span>)}
          </button>;
        })}
      </div>
    </div>
    <dialog ref={janela} className="m-auto max-h-[90vh] w-[min(94vw,850px)] overflow-auto rounded-xl p-5 shadow-xl backdrop:bg-black/40">
      <div className="flex items-center justify-between">
        <h2 className="esc-section-title">{diaSemana(estado,dia)} · {rotuloDia(estado,dia)} · Extras por turno</h2>
        <button type="button" className="esc-btn" onClick={()=>janela.current?.close()}>Fechar</button>
      </div>
      <div className="mt-3 flex flex-wrap justify-between gap-2 rounded-lg border p-3 text-sm">
        <strong>{vagas} vagas · {vagas-pendentes} cobertas · {pendentes} {data<hoje?"sem registro":"em aberto"}</strong>
        <strong>Realizados {diario.feitos} · {moeda(diario.real)} | A realizar {diario.futuros} · {moeda(diario.restante)}</strong>
      </div>
      <p className="my-2 text-sm">Tarifa por vaga {valorTarifa(estado,dia).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}. Salve o rascunho após as alterações.</p>
      <details className="my-3 rounded-lg border p-2 text-sm">
        <summary className="cursor-pointer font-semibold">Cadastrar extra para reutilizar (perfil completo)</summary>
        <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={ev=>{
          ev.preventDefault();
          const form=ev.currentTarget;
          const fields=new FormData(form);
          const name=String(fields.get("nome")).trim(),phone=String(fields.get("fone")).trim();
          const {role,group,groups}=lerPerfilExtra(fields);
          if(!groups.length)return window.alert("Selecione um setor e turno.");
          const numero=phone.replace(/\D/g,"");
          if(!name||!role||estado.extraPeople.length>=500)return window.alert("Confira o nome, a função e o limite de 500 contatos.");
          if(estado.extraPeople.some(p=>p.name.trim().toLowerCase()===name.toLowerCase() || (numero && p.phone.replace(/\D/g,"")===numero)))return window.alert("Contato já cadastrado.");
          atualizar(c=>{c.extraPeople.push({name,phone,role,group,groups,days:[0,1,2,3,4,5,6],notes:""});});
          form.reset();
          form.closest("details")?.removeAttribute("open");
        }}>
          <input className="rounded border p-2" name="nome" placeholder="Nome" required/>
          <PerfilExtra estado={estado}/>
          <input className="rounded border p-2" name="fone" placeholder="Telefone" type="tel"/>

          <button type="submit" className="esc-btn">Adicionar ao banco</button>
        </form>
      </details>
      {data<=hoje && <label className="block text-sm">Registrar serviço extra fora da previsão
        <select className="my-2 w-full rounded border p-2" value={avulso} onChange={e=>setAvulso(Number(e.target.value))}>
          <option value={-1}>Escolher setor e turno</option>
          {GRUPOS.map((nome,g)=>grupos.has(g)&&<option key={g} value={g}>{nome}</option>)}
        </select>
      </label>}
      {!diaAtual.length && <p>Nenhuma vaga para os filtros selecionados nesta data.</p>}
      {diaAtual.map(({g,meta,fixos,alocados,livres,faltam:restam})=>
        <section key={data+g} className="mt-3 rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2 rounded p-2" style={tonsExtras[g]}>
            <strong>{GRUPOS[g]} · {JANELAS[g]}</strong>
            <span>Meta {estado.days[dia]?.targets[g]} · Fixos {fixos} · Extras {meta} · {data<hoje?"Sem registro":"Faltam"} {restam}</span>
          </div>
          {alocados.length>meta && <p className="text-red-700">Há mais nomes que vagas. Revise a seleção.</p>}
          {alocados.map(({p,i})=>{
            const serv=servicoExtra(estado,dia,g,p);
            const feito=serv.realizado===true && data<=hoje;
            return <article key={i} className="my-3 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{p.name} · {p.role}</strong><span>{p.phone||"Telefone não informado"}</span>
              </div>
              <div className="my-2 flex flex-wrap justify-between gap-2">
                <span>{serv.local} · {serv.entrada}–{serv.saida}</span>
                <b>{reais(serv.valor)}</b>
              </div>
              <div className="my-2 flex flex-wrap items-center justify-between gap-2">
                <strong>{feito?"Realizado":data<hoje?"A confirmar":"Agendado"}</strong>
                {data<=hoje && <button type="button" className={estilo(!feito)} onClick={()=>{
                  if(!window.confirm(feito?"Desfazer a confirmação deste serviço?":"Confirmar que "+p.name+" trabalhou em "+rotuloDia(estado,dia)+" por "+reais(serv.valor)+"?"))return;
                  atualizar(c=>{(c.extraPeople[i]!.servicos??={})[data]={...serv,realizado:!feito};});
                }}>{feito?"Desfazer confirmação":"Confirmar realizado"}</button>}
              </div>
              <details key={JSON.stringify([serv,p.name,p.phone,p.role,p.groups])}>
                <summary className="cursor-pointer font-semibold">Editar cadastro e serviço</summary>
                <form className="mt-3 grid gap-3 sm:grid-cols-3" onSubmit={ev=>{
                  ev.preventDefault();
                  const form=ev.currentTarget;
                  const dados=new FormData(form);
                  const ler=(campo:string)=>String(dados.get(campo)??"").trim();
                  const name=ler("nome"),phone=ler("fone");
                  const {role,groups,group}=lerPerfilExtra(dados);
                  if(!groups.length)return window.alert("Selecione um setor e turno.");
                  const local=ler("local"),entrada=ler("entrada"),saida=ler("saida"),valor=Number(ler("valor"));
                  if(!name||!role||!local||entrada===saida||!Number.isFinite(valor)||valor<0)return window.alert("Confira o cadastro, o horário e o valor.");
                  const numero=phone.replace(/\D/g,"");
                  if(estado.extraPeople.some((e,j)=>j!==i && (e.name.trim().toLowerCase()===name.toLowerCase() || (numero && e.phone.replace(/\D/g,"")===numero))))
                    return window.alert("Esse contato já existe. Para trocar a pessoa use Substituir nesta data.");
                  atualizar(c=>{
                    const pessoa=c.extraPeople[i]!;
                    Object.assign(pessoa,{name,role,phone,group,groups});
                    (pessoa.servicos??={})[data]={local,entrada,saida,valor,realizado:feito};
                  });
                  form.closest("details")?.removeAttribute("open");
                }}>
                  <p className="sm:col-span-3">Nome, função e telefone mudam no cadastro e em todas as datas desta escala.</p>
                  <label>Nome<input className="block w-full rounded border p-2" name="nome" required defaultValue={p.name}/></label>
                  <PerfilExtra estado={estado} contato={p}/>
                  <label>Telefone<input className="block w-full rounded border p-2" type="tel" name="fone" defaultValue={p.phone}/></label>
                  <label className="sm:col-span-3">Local de trabalho em {rotuloDia(estado,dia)}<input className="block w-full rounded border p-2" name="local" required defaultValue={serv.local}/></label>
                  <label>Entrada<input className="block w-full rounded border p-2" name="entrada" type="time" required defaultValue={serv.entrada}/></label>
                  <label>Saída<input className="block w-full rounded border p-2" name="saida" type="time" required defaultValue={serv.saida}/></label>
                  <label>Valor do serviço (R$)<input className="block w-full rounded border p-2" name="valor" type="number" step="0.01" min="0" required defaultValue={serv.valor}/></label>
                  <button type="submit" className="esc-btn esc-btn--primary">Aplicar alterações</button>
                </form>
              </details>
              <div className="mt-2 flex flex-wrap gap-2">
                <select className="min-w-0 flex-1 rounded border p-2" aria-label={"Substituir "+p.name} value="" disabled={feito||!livres.length}
                  onChange={e=>{const id=e.target.value;if(id!=="")atualizar(c=>substituirExtra(c,data,i,Number(id)));}}>
                  <option value="">{livres.length?"Substituir nesta data":"Sem substitutos disponíveis"}</option>
                  {livres.map(({p:outro,i:j})=><option key={j} value={j}>{outro.name} · {outro.role}</option>)}
                </select>
                <button type="button" className="esc-btn" disabled={feito} onClick={()=>{if(window.confirm("Retirar "+p.name+" deste dia e liberar a vaga?"))vincular(i,-1);}}>Retirar do dia</button>
              </div>
            </article>;
          })}
          {(restam>0||avulso===g) && <div className="mt-2 space-y-2">
            <div>
              <span className="mb-1 block text-xs font-medium text-slate-600">Extras cadastrados disponíveis</span>
              <select aria-label={"Adicionar extra cadastrado para "+GRUPOS[g]} className="w-full rounded border p-2" value="" onChange={e=>{if(e.target.value)vincular(Number(e.target.value),g);}}>
                <option value="">{livres.length?"Escolher extra cadastrado":estado.extraPeople.length?"Nenhum extra disponível nesta data":"Nenhum extra cadastrado no banco"}</option>
                {livres.map(({p,i})=><option key={i} value={i}>{p.name} · {p.role || "Extra"}</option>)}
              </select>
            </div>
            <details className="rounded border p-2 text-xs" open={livres.length === 0}>
              <summary className="cursor-pointer font-semibold">Cadastrar novo extra (só o nome)</summary>
              <form aria-label={"Cadastro rápido de extra em "+GRUPOS[g]} className="mt-2 flex flex-wrap gap-2" onSubmit={ev=>{
                ev.preventDefault();
                const name=String(new FormData(ev.currentTarget).get("nome") ?? "").trim();
                if(!name)return window.alert("Informe o nome do extra.");
                if(estado.extraPeople.length>=500)return window.alert("Banco de extras cheio.");
                if(estado.extraPeople.some(p=>p.name.trim().toLowerCase()===name.toLowerCase()))
                  return window.alert("Já existe um extra com esse nome. Use a lista de extras cadastrados acima.");
                atualizar(c=>{c.extraPeople.push({name,phone:"",role:"Extra",group:g,groups:[g],days:[0,1,2,3,4,5,6],notes:"",bookings:{[data]:g}});});
                ev.currentTarget.reset();
              }}>
                <input aria-label={"Nome do novo extra para "+GRUPOS[g]} className="min-w-0 flex-1 rounded border p-2" name="nome" placeholder="Nome do extra" required/>
                <button type="submit" className="esc-btn esc-btn--primary">Adicionar extra</button>
              </form>
              <p className="mt-1 text-[11px] text-slate-500">Usa o setor, o turno e o horário deste cabeçalho. Não pede função; o cadastro fica como “Extra” e pode ser completado depois.</p>
            </details>
          </div>}
        </section>)}
    </dialog>
  </>;
}

function alternarTurnoExtra(grupos:number[],g:number,fixo?:number){
  if(g===fixo)return grupos;
  return grupos.includes(g)?grupos.filter(j=>j!==g):[...grupos,g];
}

function PerfilExtra({estado,contato,fixo,alterar}:{
  estado:EscalaState;
  contato?:EscalaState["extraPeople"][number];
  fixo?:number;
  alterar?:(role:string,groups:number[])=>void;
}){
  const {JANELAS,setoresDoExtra}=catalogoEscala(estado);
  const selecionadas=funcoesExtra(contato?.role??"");
  const iniciais=()=>contato?gruposExtra(contato):fixo!==undefined?[fixo]:[];
  const [temporarios,setTemporarios]=useState<number[]>(iniciais);
  const [expandidos,setExpandidos]=useState<string[]>([]);
  const painel=useRef<HTMLDivElement>(null);
  const grupos=alterar?iniciais():temporarios;
  const visiveis=setoresDoExtra.filter(s=>expandidos.includes(s.setor)||s.turnos.some(t=>grupos.includes(t.g))).map(s=>s.setor);
  function definir(proximos:number[]){
    if(alterar)alterar(contato?.role??"",proximos);
    else setTemporarios(proximos);
  }
  useEffect(()=>{
    const form=painel.current?.closest("form");
    if(!form)return;
    const reset=()=>{setExpandidos([]);setTemporarios(contato?gruposExtra(contato):fixo!==undefined?[fixo]:[]);setBusca("");};
    form.addEventListener("reset",reset);
    return ()=>form.removeEventListener("reset",reset);
  },[contato,fixo]);
  const sugestoes=funcoesExtra(["Garçom","Cumim","Barman","Cozinheiro","Auxiliar de cozinha","Confeiteiro","Churrasqueiro",
    ...estado.staff.map(p=>p.role),...estado.extraPeople.map(p=>p.role),...selecionadas].join(";"));
  const [nova,setNova]=useState("");
  const [busca,setBusca]=useState("");
  return <div className="col-span-full w-full space-y-2 rounded-lg border p-2 text-sm">
    <strong>Funções</strong>
    <div className="flex flex-wrap gap-2">
      {alterar && selecionadas.map(nome=><span key={nome} className="rounded bg-emerald-100 px-2 py-1 text-emerald-950">{nome}</span>)}
    </div>
    <details open={!alterar}>
      <summary className="cursor-pointer">Selecionar funções</summary>
      <input type="search" placeholder="Buscar função" className="my-2 w-full rounded border p-2" value={busca} onChange={e=>setBusca(e.target.value)}/>
      <div className="grid max-h-44 grid-cols-2 gap-2 overflow-auto">
        {sugestoes.map(nome=>{
          const ativo=selecionadas.some(n=>n.toLowerCase()===nome.toLowerCase());
          return <label key={nome} style={{display:nome.toLowerCase().includes(busca.toLowerCase())?"flex":"none"}} className="items-center gap-2">
            <input type="checkbox" name="funcaoExtra" value={nome} {...(alterar?{checked:ativo,onChange:()=>alterar((ativo?selecionadas.filter(n=>n.toLowerCase()!==nome.toLowerCase()):[...selecionadas,nome]).join("; "),grupos)}:{defaultChecked:ativo})}/>{nome}
          </label>;
        })}
      </div>
    </details>
    {alterar?<div className="flex gap-2">
      <input className="min-w-0 flex-1 rounded border p-2" placeholder="Outra função" value={nova} onChange={e=>setNova(e.target.value)}/>
      <button className="esc-btn" type="button" disabled={!nova.trim()} onClick={()=>{alterar(funcoesExtra([...selecionadas,nova].join(";")).join("; "),grupos);setNova("");}}>Adicionar</button>
    </div>:<input className="w-full rounded border p-2" name="outras" placeholder="Outras funções separadas por ponto e vírgula"/>}
    <div ref={painel} className="space-y-2">
      <strong className="block">1. Setores</strong>
      <div className="flex flex-wrap gap-2">
        {setoresDoExtra.map(({setor,turnos})=>{
          const ativo=visiveis.includes(setor);
          return <label key={setor} className="flex items-center gap-1 rounded border px-2 py-1">
            <input type="checkbox" checked={ativo} disabled={turnos.some(t=>t.g===fixo)}
              onChange={()=>{
                if(ativo){
                  setExpandidos(lista=>lista.filter(s=>s!==setor));
                  definir(grupos.filter(g=>!turnos.some(t=>t.g===g)));
                }else{
                  setExpandidos(lista=>[...lista,setor]);
                  if(turnos.length===1)definir([...grupos,turnos[0]!.g]);
                }
              }}/>{setor}
          </label>;
        })}
      </div>
      <strong className="block">2. Turnos</strong>
      {!visiveis.length && <p className="esc-muted text-xs">Escolha um ou mais setores para ver os turnos.</p>}
      {setoresDoExtra.filter(s=>visiveis.includes(s.setor)).map(({setor,turnos})=>
        <div key={setor} role="group" aria-label={"Turnos de "+setor} className="rounded-lg border p-2">
          <b>{setor}</b>
          <div className="mt-1 flex flex-wrap gap-2">
            {turnos.map(({g,rotulo})=><label key={g} className="flex items-center gap-1 rounded border px-2 py-1" title={JANELAS[g]}>
              <input type="checkbox" name="gruposExtra" value={g} checked={grupos.includes(g)} disabled={g===fixo}
                onChange={()=>{
                  setExpandidos(lista=>lista.includes(setor)?lista:[...lista,setor]);
                  definir(alternarTurnoExtra(grupos,g,fixo));
                }}/>{rotulo}{turnos.length===1?" · "+JANELAS[g]:""}
            </label>)}
          </div>
          {!turnos.some(t=>grupos.includes(t.g)) && <p className="mt-1 text-xs text-amber-700">Marque um turno para incluir este setor no cadastro.</p>}
        </div>)}
    </div>
  </div>;
}

function lerPerfilExtra(dados:FormData,fixo?:number){
  const role=funcoesExtra([...dados.getAll("funcaoExtra"),dados.get("outras")??""].join(";")).join("; ");
  const groups=Array.from(new Set([...(fixo===undefined?[]:[fixo]),...dados.getAll("gruposExtra").map(Number)]));
  return {role,groups,group:groups[0]??2};
}

type PessoaEscala = EscalaState["staff"][number];
function EscolhaCampo({estado,pessoa,campo,mudar}:{estado:EscalaState;pessoa:PessoaEscala;campo:"sector"|"shift"|"regime";mudar:(fn:(p:PessoaEscala)=>void)=>void}){
  const {lista,setoresCobertura}=catalogoEscala(estado);
  const turnos=(setor:string)=>lista.filter(g=>g.setor===setor).flatMap(g=>g.turno?[g.turno]:["M","N","P","E","Extra"]);
  const modelos=estado.modelosRegime??[];
  const atual=campo==="regime"?pessoa.modeloRegime||pessoa.regime:pessoa[campo];
  const opcoes=campo==="sector"?setoresCobertura:campo==="shift"?turnos(pessoa.sector):[...regimesBase,...modelos.map(m=>m.nome)];
  return <select className="w-full min-w-24 p-1 text-sm" aria-label={({sector:"Setor",shift:"Turno",regime:"Regime"})[campo]+" de "+pessoa.name}
    value={atual} onChange={e=>{
      const valor=e.currentTarget.value;
      mudar(p=>{
        if(campo==="regime"){
          const modelo=modelos.find(m=>m.nome===valor);
          p.regime=modelo?.regra??valor;
          p.modeloRegime=modelo?.nome;
        }else{
          p[campo]=valor;
          if(campo==="sector"&&!turnos(valor).includes(p.shift))p.shift=turnos(valor)[0]??p.shift;
        }
      });
    }}>{[...new Set([...opcoes,atual])].map(v=><option key={v} value={v}>{v}</option>)}</select>;
}

function EditorCampos({estado,bloqueado,aplicar}:{estado:EscalaState;bloqueado:boolean;aplicar:(c:EscalaState)=>void}){
  const {lista,setoresCobertura}=catalogoEscala(estado);
  const [indice,setIndice]=useState(-1);
  const [erro,setErro]=useState("");
  const [tipo,setTipo]=useState("grupo");
  const [origem,setOrigem]=useState("");
  const [chave,setChave]=useState(0);
  const atual=lista[indice];
  const cargos=[...new Set([...(estado.cargosEscala??[]),...estado.staff.map(p=>p.role)])].filter(Boolean).sort();
  const modelos=estado.modelosRegime??[];
  function editar(t:string,i=-1,nome=""){
    setIndice(i);setTipo(t);setOrigem(nome);setErro("");setChave(k=>k+1);
  }
  function gravar(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(bloqueado)return;
    const dados=new FormData(e.currentTarget);
    const valor=(nome:string)=>String(dados.get(nome)??"").trim().replace(/\s+/g," ");
    const c=structuredClone(estado);
    try{
      const nome=valor("nome");
      if(!nome)throw Error("Preencha o nome.");
      if(tipo==="grupo"){
        configurarGrupo(c,indice<0?lista.length:indice,{setor:nome,turno:valor("turno"),inicio:valor("inicio"),fim:valor("fim"),manha:valor("base")==="manha"});
      }else{
        const repetido=(v:string)=>v!==origem && v.localeCompare(nome,"pt-BR",{sensitivity:"base"})===0;
        if(tipo==="cargo"){
          if(cargos.some(repetido))throw Error("Este cargo já existe.");
          c.cargosEscala=[...cargos.filter(v=>v!==origem),nome];
          if(origem){
            c.staff.forEach(p=>{if(p.role===origem)p.role=nome;});
            c.extraPeople.forEach(p=>{if(p.role===origem)p.role=nome;});
          }
        }else{
          if([...regimesBase,...modelos.map(m=>m.nome)].some(repetido))throw Error("Este regime já existe.");
          const regra=valor("regra");
          c.modelosRegime=[...modelos.filter(m=>m.nome!==origem),{nome,regra}];
          if(origem)c.staff.forEach(p=>{if(p.modeloRegime===origem){p.modeloRegime=nome;p.regime=regra;}});
        }
      }
      aplicar(c);editar(tipo);
    }catch(err){setErro(err instanceof Error?err.message:"Confira os campos.");}
  }
  const titulo=tipo==="grupo"?"Setor":tipo==="cargo"?"Cargo":"Regime";
  return <section className="esc-card space-y-3 p-4">
    <h2 className="esc-section-title">Setores e campos da escala</h2>
    <p>As alterações valem para esta escala e os meses criados a partir dela. Grave em Salvar rascunho.</p>
    <div className="flex flex-wrap gap-2">{[["grupo","Setores e turnos"],["cargo","Cargos"],["regime","Regimes"]].map(([t,label])=>
      <button key={t} type="button" className={"esc-btn "+(tipo===t?"esc-btn--primary":"")} aria-pressed={tipo===t} onClick={()=>editar(t!)}>{label}</button>)}</div>
    <form key={chave} onSubmit={gravar} className="esc-card-flat p-3">
      <fieldset disabled={bloqueado} className="flex flex-wrap items-end gap-3">
        <label className="esc-field-label">{titulo}<input required className="block p-2" list={tipo==="grupo"&&!atual?"setores-atuais":undefined} name="nome" maxLength={tipo==="grupo"?39:tipo==="cargo"?160:40} defaultValue={atual?.setor??origem}/></label>
        <datalist id="setores-atuais">{setoresCobertura.map(v=><option value={v} key={v}/>)}</datalist>
        {tipo==="grupo" && <>
          <label className="esc-field-label">Turno<input name="turno" required={atual?.turno!==""} maxLength={20} className="block w-32 p-2" defaultValue={atual?.turno??""} placeholder="Ex. Tarde"/></label>
          <label className="esc-field-label">Início<input type="time" name="inicio" min="04:00" required className="block p-2" defaultValue={atual?.inicio??"08:00"}/></label>
          <label className="esc-field-label">Fim<input type="time" name="fim" required className="block p-2" defaultValue={atual?.fim??"17:00"}/></label>
          <label className="esc-field-label">Base de ocupação<select className="block p-2" name="base" defaultValue={atual?.manha===false?"noite":"manha"}><option value="manha">Manhã</option><option value="noite">Noite</option></select></label>
        </>}
        {tipo==="regime"&&<label className="esc-field-label">Regra de jornada<select className="block p-2" name="regra" defaultValue={modelos.find(m=>m.nome===origem)?.regra??regimesBase[0]}>{regimesBase.map(r=><option key={r}>{r}</option>)}</select></label>}
        <button className="esc-btn esc-btn--primary" type="submit">{atual||origem?"Aplicar edição":tipo==="grupo"?"Adicionar setor ou turno":"Adicionar "+titulo.toLowerCase()}</button>
        {(atual||origem)&&<button className="esc-btn" type="button" onClick={()=>editar(tipo)}>Cancelar</button>}
      </fieldset>
      {erro&&<p role="alert" className="esc-alert esc-alert--error">{erro}</p>}
      <p className="esc-muted mt-2 text-xs">{tipo==="grupo"?atual?"Renomear o setor atualiza todos os seus turnos. A janela não altera horários individuais.":"Use um nome novo ou escolha um setor existente para incluir outro turno. Configure as metas em Parâmetros e em Ocupação e metas.":"Editar atualiza os cadastros vinculados. O calendário de dias permanece igual."}</p>
    </form>
    {tipo==="grupo"?lista.map((g,i)=><div key={i} className="flex flex-wrap items-center gap-3 border-b py-2">
      <b>{g.setor} · {g.turno||"Único"}</b><span>{g.inicio}–{g.fim} · {g.manha?"Manhã":"Noite"}</span>
      <button type="button" className="esc-btn ml-auto" onClick={()=>editar(tipo,i)}>Editar {g.setor} {g.turno}</button>
    </div>):(tipo==="cargo"?cargos:modelos.map(m=>m.nome)).map(v=><div key={v} className="flex items-center justify-between border-b py-2">
      <span>{v} {tipo==="regime"&&" · "+modelos.find(m=>m.nome===v)?.regra}</span><button className="esc-btn" type="button" onClick={()=>editar(tipo,-1,v)}>Editar {v}</button>
    </div>)}
  </section>;
}
