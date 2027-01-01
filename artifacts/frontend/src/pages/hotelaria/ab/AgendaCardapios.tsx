import { useEffect, useRef, useState } from "react";
import ImportarCardapiosDia from "./ImportarCardapiosDia";
import { Plus, Pencil, ChevronRight, ArrowLeft, Users } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  listarCardapios,
  listarFichas,
  listarInsumos,
  type AbAuth,
  type CardapioServico,
  type FichaTecnica,
  type InsumoCatalogo,
} from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import {
  vazio,
  importar,
  copia,
  porcao,
  custo,
  parcial,
  precoPendente,
  renomear,
  daFicha,
  totais,
  chave,
  normal,
  peso,
  precoKg,
  type ServicoDia,
  type Registro,
  type EventoDia,
  type Parte,
  type PratoDia,
} from "./agenda-dia";
import "./agenda-dia.css";

const pratosIcones = [
  "M2 17a10 10 0 0 1 20 0H2zm4 0a7 7 0 0 1 13 0M8 6l1-2m4 2 2-3m3 5 3-2M7 20h10",
  "M3 12h18q-1 9-9 9t-9-9M12 12Q3 11 5 4q8 0 7 8Zm0 0q0-10 8-10 0 9-8 10",
  "M2 11h20q-2 9-10 9T2 11M5 11q-1-5 4-4 3-6 7-1 5-1 4 5M9 20v1h6",
];
function IconePrato({ i }: { i: number }) {
  return (
    <svg
      aria-hidden
      width="27"
      height="27"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={pratosIcones[i % 3]} />
    </svg>
  );
}
type Slot = ServicoDia & { nome?: string | null | undefined };
type Props = {
  usuarioId?: string | number | undefined;
  auth: AbAuth;
  data: string;
  servicos: Slot[];
  hotel?: string | undefined;
  abrirOriginal?: (s: Slot) => void;
  selecionar: (d: string) => void;
  recarregar: () => void;
};
const moeda = (x: number) => x.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmt = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
const dia = (d: string) => d.split("-").reverse().join("/");
type Editavel = Omit<Parte, "gramas" | "preco"> & { gramas: string | number; preco: string | number | null };
const parte = (): Editavel => ({ id: null, nome: "", gramas: 0, preco: null });
const consulta = (auth: AbAuth, data: string) =>
  listarCardapios(auth, { data, incluirInativos: true }) as Promise<Registro[]>;
function evento(c: Registro): EventoDia {
  return {
    ...structuredClone(c.agendaDia!),
    id: c.id,
    atualizado: c.updatedAt,
    data: c.data,
    servico: c.servico,
    ativo: c.ativo,
  };
}
function novo(data: string, s: ServicoDia): EventoDia {
  return {
    data,
    servico: s.chave as CardapioServico,
    evento: s.rotulo,
    hora: s.horario?.slice(0, 5) ?? "",
    base: s.base,
    ativo: false,
    menu: vazio(s.rotulo),
    alternativas: [],
  };
}
function valor(v: FormDataEntryValue | null, obrigatorio = true) {
  const t = String(v ?? "").trim();
  if (!t && !obrigatorio) return 0;
  if (!/^(?:\d+|\d*[.,]\d+)$/.test(t)) throw Error("Confira os campos numéricos.");
  return Number(t.replace(",", "."));
}
const dec = (v: number | null) => (v == null ? "" : String(v).replace(".", ","));
function conferir(a: Parte[]) {
  if (
    !a.length ||
    a.some((i) => !i.nome || !(i.gramas > 0) || Math.abs(i.gramas * 10000 - Math.round(i.gramas * 10000)) > 0.00001)
  )
    throw Error("Informe insumo e gramas por porção com até quatro casas decimais.");
  if (new Set(a.map((i) => normal(i.nome))).size !== a.length) throw Error("Junte as quantidades do insumo repetido.");
}
export default function AgendaCardapios({ usuarioId, auth, data, servicos, selecionar, recarregar, hotel, abrirOriginal }: Props) {
  const [lista, setLista] = useState<Registro[]>([]),
    [cat, setCat] = useState<InsumoCatalogo[]>([]),
    [fichas, setFichas] = useState<FichaTecnica[]>([]);
  const [porcoes, definirPorcoes] = useState(new Map<string, string>());
  const [selecionadas, selecionarFichas] = useState<string[]>([]);
  const [destino, agrupar] = useState("");
  const [importando, setImportando] = useState<{servico?: CardapioServico} | null>(null);
  const [disponivel, liberar] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [carrega, loading] = useState(true),
    [busy, wait] = useState(false),
    [rev, reload] = useState(0);
  const lock = useRef(false);
  const [erro, fail] = useState(""),
    [aviso, info] = useState(""),
    [aba, tab] = useState(0);
  const [ed, set] = useState<EventoDia | null>(null),
    [dirty, alterou] = useState(false);
  const [formAlterado, marcar] = useState(false);
  const chaveLocal = usuarioId && auth.tenantId ? JSON.stringify(["aj:agenda:1", auth.tenantId, usuarioId, data]) : "";
  const [pendente, recuperar] = useState<EventoDia | null>(() => {
    try {
      const r = chaveLocal && sessionStorage.getItem(chaveLocal);
      if (!r) return null;
      const e = JSON.parse(r) as EventoDia;
      return typeof e?.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.data) && Array.isArray(e.menu?.pratos) && Array.isArray(e.menu.grupos)
        && Array.isArray(e.alternativas) ? e : null;
    } catch { return null; }
  });
  function limparLocal() {
    recuperar(null);
    try { if (chaveLocal) sessionStorage.removeItem(chaveLocal); } catch { /* indisponível */ }
  }
  useEffect(() => {
    if (!chaveLocal || !dirty || !ed) return;
    try { sessionStorage.setItem(chaveLocal, JSON.stringify(ed)); }
    catch { info("Sem cópia local. Salve o rascunho antes de sair."); }
  }, [chaveLocal, dirty, ed]);
  const [painel, mostrar] = useState(""),
    [idx, index] = useState(-1),
    [grupo, origem] = useState("");
  const [partes, linhas] = useState<Editavel[]>([]),
    [busca, buscar] = useState(""),
    [escolha, ficha] = useState<PratoDia | null>(null);
  const [alvo, selecionado] = useState<Parte | null>(null);
  useEffect(() => {
    let ok = true;
    loading(true);
    setFalhou(false);
    fail("");
    void (async () => {
      const status = await abFetch<{ disponivel: boolean }>(auth, "/agenda-dia").catch((e) => {
        if (e?.status === 404) return { disponivel: false };
        throw e;
      });
      if (!ok) return;
      liberar(status.disponivel === true);
      if (!status.disponivel) return;
      const [ls, fs, cs] = await Promise.all([consulta(auth, data), listarFichas(auth), listarInsumos(auth)]);
      if (!ok) return;
      setLista(ls.filter((c) => c.status !== "cancelado"));
      setFichas(fs.filter((f) => f.ativo && (f as FichaTecnica & { categoria?: string }).categoria !== "agenda_dia"));
      setCat(cs.filter((c) => peso(c.unidade)));
    })()
      .catch((e) => {
        if (ok) {
          setFalhou(true);
          fail(mensagemApi(e));
        }
      })
      .finally(() => {
        if (ok) loading(false);
      });
    return () => {
      ok = false;
    };
  }, [auth, data, rev]);
  useEffect(() => {
    if (!dirty && !busy && !formAlterado) return;
    const sair = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", sair);
    return () => window.removeEventListener("beforeunload", sair);
  }, [dirty, busy, formAlterado]);
  const registros = lista.filter((c) => c.agendaDia).map(c=>{
    const e=evento(c);
    const s=servicos.find(s=>s.chave===e.servico);
    return e.origemImportacao && s && e.servico!=="evento" && e.servico!=="outro" ? {...e,base:s.base} : e;
  });
  const legados = lista.filter((c) => !c.agendaDia && (c.ativo || c.status === "rascunho"));
  function assumir(c: Registro, editar = false) {
    try {
      const s = servicos.find((o) => o.chave === c.servico);
      if ((c.modeloId || c.status !== "rascunho") && s && abrirOriginal) {
        abrirOriginal(s);
        return;
      }
      if (c.modeloId || c.status !== "rascunho")
        throw Error(
          "Este cardápio usa um modelo ou está protegido. Use o editor de origem abaixo ou copie as fichas em Novo cardápio.",
        );
      const menu = importar(c, fichas, cat);
      abrir(
        {
          ...novo(data, s ?? { chave: c.servico, rotulo: c.nome, base: 0 }),
          ativo: c.ativo,
          menu,
          id: c.id,
          atualizado: c.updatedAt,
        },
        editar,
      );
    } catch (e) {
      fail(mensagemApi(e));
    }
  }
  const padrao = servicos
    .filter((s) => s.chave !== "evento" && !registros.some((e) => e.servico === s.chave))
    .map((s) => novo(data, s));
  const eventos = [...padrao, ...registros].sort((a, b) => a.hora.localeCompare(b.hora));

  const ativos = registros.filter(e => e.ativo);
  const simulados = registros.filter(e => !e.ativo && e.menu.pratos.length);
  const antigos = legados.some(c => c.ativo);
  const base = ativos.reduce((s, e) => s + custo(e), 0);
  function voltarPainel() {
    if (lock.current || (formAlterado && !window.confirm("Descartar os dados ainda não aplicados neste formulário?"))) return;
    marcar(false);
    if (painel && ed?.evento) { mostrar(""); fail(""); }
    else sair();
  }
  function abrir(e: EventoDia, editar = false) {
    if (pendente && pendente !== e) {
      fail("Recupere ou descarte a edição local antes de abrir outro evento.");
      return;
    }
    marcar(false);
    set(structuredClone(e));
    alterou(false);
    fail("");
    info("");
    tab(0);
    mostrar(editar ? "Evento" : "");
  }
  function sair() {
    if (lock.current || (dirty && !window.confirm("Descartar as alterações ainda não salvas?"))) return;
    limparLocal();
    marcar(false);
    set(null);
    mostrar("");
    fail("");
    alterou(false);
  }
  function aplicar(e: EventoDia) {
    marcar(false);
    set(e);
    alterou(true);
    mostrar("");
    fail("");
  }
  function prato(i: number, p?: PratoDia, add = false) {
    const atual = p ?? ed!.menu.pratos[i];
    index(i);
    ficha(atual ?? null);
    linhas([...(atual?.insumos ?? []), ...(!atual?.insumos.length || add ? [parte()] : [])]);
    mostrar("Prato");
    fail("");
  }
  async function gravar(eventos: EventoDia[], arquivar = false) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    fail("");
    try {
      await abFetch(auth, "/agenda-dia", {
        method: "POST",
        body: JSON.stringify({ eventos: eventos.map((e) => ({ ...e, arquivar })) }),
      });
      const d = eventos[0]!.data;
      if (ed) limparLocal();
      marcar(false);
      set(null);
      mostrar("");
      alterou(false);
      info(arquivar ? "Evento arquivado." : eventos[0]!.ativo ? "Cardápio em uso nesta data." : "Rascunho salvo.");
      reload((x) => x + 1);
      if (d !== data) selecionar(d);
      else recarregar();
    } catch (e) {
      fail(mensagemApi(e));
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  function salvar(ativo: boolean) {
    if (!ed) return;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(ed.hora) || !ed.evento || !ed.menu.nome) {
      mostrar("Evento");
      return;
    }
    if (ativo && ed.menu.pratos.some(p=>/^(principal|sem grupo|sem classifica[cç][aã]o|mesa tem[aá]tica|pendente)$/i.test(p.grupo.trim()))) {
      fail("Edite o grupo de cada prato antes de ativar. Use uma classificação alimentar, como Proteínas ou Saladas.");
      return;
    }
    if (ativo && ed.menu.pratos.some(p=>!p.insumos.length||p.percentual<=0)) {
      fail("Complete as fichas e os percentuais pendentes antes de usar o cardápio.");
      return;
    }
    if (ativo && (!ed.menu.pratos.length || !ed.base)) {
      fail("Informe o público e adicione pelo menos um prato.");
      return;
    }
    if (
      ed.id &&
      legados.some((c) => c.id === ed.id) &&
      !confirm(
        "Ao salvar, esta data passará a usar fichas independentes e os percentuais efetivos de cada prato. O original do catálogo será mantido. Continuar?",
      )
    )
      return;
    if (!ativo && ed.ativo && !window.confirm("Voltar ao rascunho retira este cardápio da operação. Continuar?"))
      return;
    if (
      ativo &&
      ed.menu.pratos.some((p) => p.insumos.some((i) => !i.id)) &&
      !confirm("Existem insumos sem vínculo com o estoque. Eles precisam de conferência antes das compras. Continuar?")
    )
      return;
    if (
      ativo &&
      !window.confirm(
        "Usar " +
          ed.menu.nome +
          " em " +
          dia(ed.data) +
          " às " +
          ed.hora +
          "? Confira as quantidades antes de confirmar.",
      )
    )
      return;
    void gravar([{ ...ed, ativo }]);
  }
  async function enviar(form: HTMLFormElement) {
    const fd = new FormData(form),
      txt = (k: string) => String(fd.get(k) ?? "").trim();
    try {
      fail("");
      if (painel === "Copiar dia") {
        const de = txt("de");
        if (de === data) throw Error("Selecione outra data.");
        lock.current = true;
        wait(true);
        let ls: Registro[];
        try {
          ls = await consulta(auth, de);
        } finally {
          lock.current = false;
          wait(false);
        }
        const itens = ls.filter((c) => c.agendaDia && c.status !== "cancelado").map((c) => copia(evento(c), data));
        if (!itens.length) throw Error("Nenhum evento salvo na agenda dessa data.");
        if (itens.some((a) => registros.some((b) => a.hora === b.hora && normal(a.evento) === normal(b.evento))))
          throw Error("Já existe um evento com mesmo horário e nome. Nenhum evento copiado.");
        if (window.confirm("Copiar " + itens.length + " evento(s) como rascunho para " + dia(data) + "?"))
          await gravar(itens);
        return;
      }
      const e = structuredClone(ed!),
        m = e.menu;
      if (painel === "Evento") {
        if (!txt("evento")) throw Error("Preencha o nome do evento.");
        if (txt("origem")) e.menu = importar(lista[Number(txt("origem"))]!, fichas, cat);
        e.evento = txt("evento");
        e.hora = txt("hora");
        e.data = txt("data");
        if (e.data === data && registros.some(r => r.id !== e.id && r.hora === e.hora && normal(r.evento) === normal(e.evento)))
          throw Error("Já existe um evento com esse nome e horário. Altere o nome ou o horário.");
        if(!e.origemImportacao || e.servico==="evento" || e.servico==="outro") e.base = valor(fd.get("base"), false);
        if (e.base > 100000) throw Error("Confira a previsão.");
        e.menu.nome = txt("nome") || e.menu.nome || e.evento;
      } else if (painel === "Grupo") {
        renomear(m, grupo, txt("nome"));
      } else if (painel === "Novo cardápio") {
        if (!txt("nome")) throw Error("Informe um nome.");
        const src = txt("copiar");
        const modelo =
          src === "atual" ? structuredClone(m) : src ? importar(lista[Number(src)]!, fichas, cat) : vazio();
        if (m.nome && (m.pratos.length || e.id)) e.alternativas.push(m);
        e.menu = { ...modelo, nome: txt("nome") };
        tab(0);
      } else if (painel === "Prato") {
        const insumos = partes.map((a, k) => {
          const nome = txt("n" + k),
            c = cat.find((x) => x.id === a.id && normal(x.nome) === normal(nome));
          return {
            nome: c?.nome ?? nome,
            id: c?.id ?? null,
            gramas: valor(fd.get("g" + k)),
            preco: txt("p" + k) ? valor(fd.get("p" + k)) : null,
          };
        });
        conferir(insumos);
        const percentual = valor(fd.get("percentual"));
        if (!txt("nome") || percentual <= 0 || percentual > 2000 || !Number.isInteger(percentual * 10))
          throw Error("Confira o nome e o percentual, com até uma casa decimal.");
        m.pratos[idx < 0 ? m.pratos.length : idx] = {
          nome: txt("nome"),
          grupo: txt("grupo"),
          percentual,
          insumos,
          preparo: txt("preparo"),
        };
      } else if (painel === "Insumo" && alvo) {
        const nome = txt("nome");
        for (const p of m.pratos) {
          for (const a of p.insumos)
            if (chave(a) === chave(alvo)) {
              if (nome !== a.nome) a.id = null;
              a.nome = nome;
              a.preco = txt("preco") ? valor(fd.get("preco")) : null;
            }
          conferir(p.insumos);
        }
      }
      aplicar(e);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Confira os campos.");
    }
  }
  const m = ed?.menu;
  const tituloPainel =
    painel === "Evento"
      ? ed?.evento
        ? "Editar evento"
        : "Novo evento"
      : painel === "Prato"
        ? idx < 0
          ? "Novo prato"
          : "Editar prato"
        : painel;
  const acao = painel === "Copiar dia" ? "Copiar como rascunho"
    : painel === "Evento" && !ed?.evento ? "Criar e montar cardápio"
    : painel === "Novo cardápio" ? "Montar cardápio"
    : painel === "Prato" && idx < 0 ? "Adicionar ao cardápio"
    : painel === "Grupo" && !grupo ? "Criar grupo"
    : "Aplicar alterações";
  const decimalParcial = (v: unknown) =>
    Number(
      String(v ?? "")
        .trim()
        .replace(",", "."),
    );
  const estimativa = partes.reduce((acc, a) => acc + (decimalParcial(a.gramas) * decimalParcial(a.preco)) / 1000, 0);
  const mensagem = erro ? (
    <p role="alert" className="aj-error">
      {erro}
    </p>
  ) : null;
  const linkAberto = useRef(false);
  useEffect(() => {
    if (carrega || falhou || !disponivel || linkAberto.current || pendente || ed || painel) return;
    const url = new URL(window.location.href);
    const id = url.searchParams.get("evento");
    if (!id || url.searchParams.get("data") !== data) return;
    linkAberto.current = true;
    const registro = lista.find(c => c.id === id && c.agendaDia);
    if (registro) set(evento(registro));
    else fail("Evento indisponível nesta data. Confira a programação.");
    url.searchParams.delete("evento");
    window.history.replaceState(window.history.state, "", url);
  }, [carrega, falhou, disponivel, pendente, ed, painel, data, lista]);
  if (carrega) return <p role="status">Carregando cardápios do dia…</p>;
  const input = (label: string, name: string, v: string, type = "text", required = true) => (
    <label>
      {label}
      <input
        name={name}
        defaultValue={v}
        type={type === "decimal" ? "text" : type}
        inputMode={type === "decimal" ? "decimal" : undefined}
        required={required}
        maxLength={120}
      />
    </label>
  );
  const marca = (hotel || "Hotelaria").trim().split(/\s+/);
  const sigla = marca.length > 1 && marca[0]!.length <= 3 ? marca.shift()! : "";
  const mudar = (delta: number) => selecionar(new Date(Date.parse(data) + 86400000 * delta).toISOString().slice(0, 10));
  const origemDoDia = (e: EventoDia) => (!e.id ? legados.find((c) => c.servico === e.servico && c.ativo) : undefined);

  const quantidade = eventos.reduce((v, e) => v + (origemDoDia(e)?.itens.length ?? e.menu.pratos.length), 0);
  const escolher = (g = "") => {
    agrupar(g || ed?.menu.grupos[0] || "");
    selecionarFichas([]);
    definirPorcoes(new Map());
    buscar("");
    mostrar("Escolher prato");
  };
  function incluirFichas() {
    if (!ed || !selecionadas.length) return;
    try {
      const menu = ed.menu;
      const chave = (nome: string) => normal(nome).replace(/\s+/g, " ");
      if (!menu.grupos.includes(destino)) throw Error("Escolha o grupo de destino.");
      if (menu.pratos.length + selecionadas.length > 150) throw Error("Limite de 150 pratos por cardápio.");
      const nomes = new Set(menu.pratos.map(p => chave(p.nome)));
      const novos = selecionadas.map(id => {
        const f = fichas.find(item => item.id === id);
        if (!f) throw Error("Ficha indisponível. Confira a seleção.");
        if (nomes.has(chave(f.nome))) throw Error(f.nome + " já está no cardápio ou na seleção. Confira antes de incluir.");
        nomes.add(chave(f.nome));
        const p = daFicha(f, destino, cat);
        conferir(p.insumos);
        p.percentual = valor(porcoes.get(id) ?? "100");
        if (p.percentual <= 0 || p.percentual > 2000 || !Number.isInteger(p.percentual * 10))
          throw Error("Confira o percentual de porções de " + f.nome + ". Use até uma casa decimal.");
        if (p.insumos.some(i => !Number.isFinite(i.gramas) || i.gramas > 1000000))
          throw Error("Confira as quantidades da ficha de " + f.nome + ".");
        return p;
      });
      aplicar({ ...ed, menu: { ...menu, pratos: [...menu.pratos, ...novos] } });
      selecionarFichas([]);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  function acessar(e: EventoDia, editar = false) {
    const slot = servicos.find((s) => s.chave === e.servico);
    const legado = origemDoDia(e);
    if (legado) {
      assumir(legado, editar);
      return;
    }
    if (!disponivel || falhou) {
      if (slot && abrirOriginal) abrirOriginal(slot);
      return;
    }
    abrir(e, editar);
  }
  const adicionar = (i: number) => {
    const p = m!.pratos[i]!;
    prato(i, p, true);
  };
  const outrosLegados = legados.filter((c) => !eventos.some((e) => origemDoDia(e)?.id === c.id));
  const opcoes = (
    <>
      {lista.map((c, i) => (
        <option key={c.id} value={i}>
          {c.nome} · {c.servico}
        </option>
      ))}
    </>
  );
  return (
    <div className="aj-view aj-home">
      <header>
        <div className="row">
          <div className="row">
            {sigla && <span className="mark">{sigla}</span>}
            <span className="caps">{marca.join(" ").toLocaleUpperCase("pt-BR")}</span>
          </div>
        </div>
        <h1 className="title">Cardápios do dia</h1>
        <div className="row datebar">
          <button aria-label="Dia anterior" onClick={() => mudar(-1)}>
            ‹
          </button>
          <input
            type="date"
            aria-label="Escolher data"
            value={data}
            onChange={(e) => {
              if (e.target.value) selecionar(e.target.value);
            }}
          />
          <button aria-label="Próximo dia" onClick={() => mudar(1)}>
            ›
          </button>
        </div>
      </header>
      <div className="panel">
        {pendente && disponivel && !falhou && !ed && <div className="msg">
          <p>Edição local de {pendente.evento} para {dia(pendente.data)} ainda não salva no hotel.</p>
          <button onClick={() => {
            if (pendente.id && !lista.some(c => c.id === pendente.id && c.updatedAt === pendente.atualizado)) {
              if (window.confirm("O evento mudou. Recuperar como novo rascunho separado?")) {
                const separado = copia(pendente, data);
                set({ ...separado, servico: "evento" });
                alterou(true);
                recuperar(null);
                mostrar("Evento");
                fail("");
              }
              return;
            }
            abrir(pendente);
            alterou(true);
            recuperar(null);
          }}>Recuperar edição</button>
          <button onClick={() => { if (window.confirm("Excluir a edição local?")) { limparLocal(); fail(""); } }}>Descartar edição</button>
        </div>}
        {aviso && <p role="status">{aviso}</p>}
        {!ed && !painel && erro && (
          <>
            {mensagem}
            <button onClick={() => reload((x) => x + 1)}>Tentar novamente</button>
          </>
        )}
        {!disponivel && !falhou && (
          <p className="msg" role="status">
            Agenda em atualização. Abra um serviço para usar o editor disponível ou consulte “Modelos semanais, serviços
            configurados e previsões” abaixo.
          </p>
        )}
        <div className="row box stats">
          <div>
            <small>Eventos</small>
            <b>{eventos.length}</b>
          </div>
          <div>
            <small>Pratos</small>
            <b>{disponivel && !falhou ? quantidade : "—"}</b>
          </div>
          <div>
            <small>{antigos || ativos.some(parcial) ? "Parcial do dia" : "Estimativa do dia"}</small>
            <b>{ativos.length && !falhou ? moeda(base) : "—"}</b>
          </div>
        </div>
        <div className="row flex-wrap">
          <h3>Programação</h3>
          {disponivel && !falhou && !pendente && <button type="button" className="outline" onClick={()=>setImportando({})}>Importar cardápios</button>}
          {disponivel && !falhou && (
            <button className="cta" onClick={() => abrir(novo(data, { chave: "evento", rotulo: "", base: 0 }), true)}>
              <Plus size={18} />
              Novo evento
            </button>
          )}
        </div>
        {eventos.map((e) => {
          const original = servicos.find((s) => s.chave === e.servico);
          const itens = e.menu.pratos.length;
          const legado = origemDoDia(e);
          return (
            <div className="box event row" key={e.id ?? e.servico}>
              <button className="grow" onClick={() => acessar(e)}>
                <span className="clock">{e.hora || "—"}</span>
                <span className="grow">
                  {e.evento}
                  <small>{e.id ? e.menu.nome : legado?.nome || original?.nome || "Sem cardápio"}</small>
                  <small>
                    {e.base ? fmt(e.base) + " equiv." : "Sem previsão"}
                    {disponivel &&
                      !falhou &&
                      !legado && e.id &&
                      " · " + itens + " prato(s) · " + (e.ativo ? "Em uso" : "Rascunho")}
                  </small>
                  <b className="amt">
                    {!disponivel || falhou || legado
                      ? "Abrir serviço"
                      : itens
                        ? moeda(custo(e)) + (parcial(e) ? " · parcial" : "")
                        : "Montar cardápio"}
                  </b>
                </span>
              </button>
              <button className="edit" aria-label={"Editar " + e.evento} onClick={() => acessar(e, true)}>
                <Pencil size={18} />
              </button>
            </div>
          );
        })}
        {!eventos.length && (
          <p className="empty">Dia livre. Adicione um evento ou copie os horários e pratos de outra data.</p>
        )}
        {disponivel && !falhou && (
          <button className="outline wide" onClick={() => mostrar("Copiar dia")}>
            Copiar programação de outra data
          </button>
        )}
        {simulados.length > 0 && <p className="sub">Rascunhos fora do total · {moeda(simulados.reduce((v,e) => v + custo(e), 0))}{simulados.some(parcial) ? " (parcial)" : ""}</p>}
        {antigos && <p className="sub">O total da agenda exclui os cardápios do editor anterior.</p>}
        {outrosLegados.length > 0 && (
          <div>
            <h3 className="mt-3 font-semibold">Cardápios já cadastrados</h3>
            {outrosLegados.map((c) => (
              <button className="aj-item" key={c.id} onClick={() => assumir(c)}>
                {c.nome} · {servicos.find((s) => s.chave === c.servico)?.rotulo ?? c.servico} <ChevronRight size={16} />
              </button>
            ))}
          </div>
        )}
      </div>
      <Dialog
        open={!!ed || !!painel}
        onOpenChange={(v) => {
          if (!v && !busy) {
            voltarPainel();
          }
        }}
      >
        <DialogContent
          className={painel ? "aj-view aj-form" : "aj-view aj-editor"}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogTitle className={painel ? "" : "aj-hidden"}>{tituloPainel || ed?.evento}</DialogTitle>
          <DialogDescription className="aj-hidden">
            {painel === "Copiar dia"
              ? "Os eventos serão copiados como rascunhos."
              : ed
                ? dia(ed.data) +
                  " · " +
                  (ed.hora || "Defina o horário") +
                  " · " +
                  fmt(ed.base) +
                  " adultos equivalentes"
                : ""}
          </DialogDescription>
          <fieldset disabled={busy} className="min-w-0">
            {painel && (
              <button
                type="button"
                onClick={voltarPainel}
              >
                <ArrowLeft size={16} /> Voltar
              </button>
            )}
            {painel === "Escolher prato" && ed ? (
              <>
                <button className="cta aj-apply" onClick={() => prato(-1)}>
                  ＋ Criar prato
                </button>
                <input
                  aria-label="Buscar ficha"
                  placeholder="Buscar ficha técnica"
                  value={busca}
                  onChange={(e) => buscar(e.target.value)}
                />
                <label>Grupo de destino
                  <select value={destino} onChange={e => agrupar(e.target.value)}>
                    {ed.menu.grupos.map(g => <option key={g} value={g}>{g}</option>)}
                  </select>
                </label>
                <p className="text-xs">Marque várias fichas ou abra uma pelo nome. 100% equivale a uma porção por pessoa. Cada prato tem seu próprio percentual.</p>
                {selecionadas.length > 0 && <>
                  <div className="row">
                    <button type="button" className="cta" onClick={incluirFichas}>
                      Incluir selecionadas ({selecionadas.length})
                    </button>
                    <button type="button" className="link" onClick={() => { selecionarFichas([]); definirPorcoes(new Map()); }}>Limpar seleção</button>
                  </div>
                  {fichas.filter(f => selecionadas.includes(f.id)).map(f => (
                    <label key={f.id} className="row">
                      <span className="grow">{f.nome} · porções (%)</span>
                      <input aria-label={"Porções de " + f.nome + " (%)"} inputMode="decimal"
                        style={{width:90}} value={porcoes.get(f.id) ?? "100"}
                        onChange={e => {
                          const v = e.target.value;
                          definirPorcoes(prev => new Map(prev).set(f.id, v));
                        }}/>
                    </label>
                  ))}
                </>}
                {fichas.filter(f => normal(f.nome).includes(normal(busca))).map(f => (
                  <div key={f.id} className="row">
                    <input type="checkbox" aria-label={"Selecionar " + f.nome}
                      style={{width:20,height:20,flexShrink:0}}
                      checked={selecionadas.includes(f.id)}
                      onChange={() => selecionarFichas(ids => ids.includes(f.id) ? ids.filter(id => id !== f.id) : [...ids, f.id])}/>
                    <button type="button" className="aj-item grow"
                      disabled={selecionadas.length > 0}
                      onClick={() => {
                        try {
                          prato(-1, daFicha(f, destino || ed.menu.grupos[0]!, cat));
                        } catch (e) {
                          fail((e as Error).message);
                        }
                      }}>
                      {f.nome}
                      <ChevronRight size={16} />
                    </button>
                  </div>
                ))}
              </>
            ) : painel === "Escolher prato para o insumo" ? (
              m?.pratos.map((p, i) => (
                <button className="aj-item" key={i} onClick={() => adicionar(i)}>
                  {p.nome}
                  <Plus size={16} />
                </button>
              ))
            ) : painel ? (
              <form
                key={painel}
                onChange={() => marcar(true)}
                onSubmit={(ev) => {
                  ev.preventDefault();
                  void enviar(ev.currentTarget);
                }}
              >
                {painel === "Copiar dia" && input("Copiar de", "de", "", "date")}
                {painel === "Evento" && ed && (
                  <>
                    {input("Nome do evento", "evento", ed.evento)}
                    <div className="row">
                      {input("Data", "data", ed.data, "date")}
                      {input("Horário", "hora", ed.hora, "time")}
                    </div>
                    {ed.origemImportacao && ed.servico!=="evento" && ed.servico!=="outro"
                      ? <p className="sub">Adultos equivalentes: {ed.base?fmt(ed.base):"ocupação pendente"} · previsão oficial do hotel.</p>
                      : input("Adultos equivalentes", "base", dec(ed.base), "decimal", false)}
                    {input("Nome do cardápio", "nome", ed.menu.nome, "text", false)}
                    {!ed.id && !ed.menu.pratos.length && (
                      <label>
                        Começar com
                        <select name="origem">
                          <option value="">Cardápio vazio</option>
                          {opcoes}
                        </select>
                      </label>
                    )}
                    {ed.id && registros.some((r) => r.id === ed.id) && (
                      <button
                        type="button"
                        className="danger"
                        onClick={() => {
                          if (confirm("Arquivar o evento e retirar o cardápio desta data?"))
                            void gravar([{ ...ed, ativo: false }], true);
                        }}
                      >
                        Arquivar evento
                      </button>
                    )}
                  </>
                )}
                {painel === "Novo cardápio" && (
                  <>
                    {input("Nome do cardápio", "nome", "")}
                    <label>
                      Começar com
                      <select name="copiar">
                        <option value="">Cardápio vazio</option>
                        <option value="atual">Cópia do atual</option>
                        {opcoes}
                      </select>
                    </label>
                    <small>O anterior fica em Trocar cardápio.</small>
                  </>
                )}
                {painel === "Grupo" && m && (
                  <>
                    {input("Nome do grupo", "nome", grupo)}
                    {grupo && m.grupos.length > 1 && !m.pratos.some((p) => p.grupo === grupo) && (
                      <button
                        type="button"
                        className="danger"
                        onClick={() => aplicar({ ...ed!, menu: { ...m, grupos: m.grupos.filter((g) => g !== grupo) } })}
                      >
                        Excluir grupo vazio
                      </button>
                    )}
                  </>
                )}
                {painel === "Prato" && m && (
                  <>
                    {input("Nome do prato", "nome", escolha?.nome ?? "")}
                    <label>
                      Grupo
                      <select name="grupo" defaultValue={escolha?.grupo || destino || m.grupos[0]}>
                        {m.grupos.map((g) => (
                          <option key={g}>{g}</option>
                        ))}
                      </select>
                    </label>
                    {input(
                      "Percentual do público que vai comer (%)",
                      "percentual",
                      dec(escolha?.percentual ?? 100),
                      "decimal",
                    )}
                    <small>100% equivale a uma porção por pessoa. Informe o peso de compra por porção.</small>
                    <h3 className="aj-space">Insumos por porção</h3>
                    {partes.map((a, i) => (
                      <div className="box" key={i}>
                        <label>
                          Insumo
                          <input
                            list="aj-cat"
                            required
                            maxLength={120}
                            name={"n" + i}
                            value={a.nome}
                            onChange={(ev) => {
                              const nome = ev.target.value;
                              const matches = cat.filter((c) => normal(c.nome) === normal(nome));
                              const c = matches.length === 1 ? matches[0] : undefined;
                              linhas(
                                partes.map((x, k) =>
                                  k === i ? { ...x, nome, id: c?.id ?? null, preco: c ? precoKg(c) : null } : x,
                                ),
                              );
                            }}
                          />
                        </label>
                        {!a.id && a.nome && <small>Sem vínculo de estoque. Confira o nome no catálogo.</small>}
                        <div className="row">
                          <label>
                            g por porção
                            <input
                              required
                              inputMode="decimal"
                              name={"g" + i}
                              value={String(a.gramas || "")}
                              onChange={(ev) =>
                                linhas(partes.map((x, k) => (k === i ? { ...x, gramas: ev.target.value } : x)))
                              }
                            />
                          </label>
                          <label>
                            Preço (R$/kg)
                            <input
                              name={"p" + i}
                              inputMode="decimal"
                              value={a.preco ?? ""}
                              onChange={(ev) =>
                                linhas(partes.map((x, k) => (k === i ? { ...x, preco: ev.target.value } : x)))
                              }
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => { marcar(true); linhas(partes.filter((_, k) => i !== k)); }}
                        >
                          Retirar insumo
                        </button>
                      </div>
                    ))}
                    <datalist id="aj-cat">
                      {cat.map((c) => (
                        <option key={c.id} value={c.nome} />
                      ))}
                    </datalist>
                    <button type="button" onClick={() => { marcar(true); linhas([...partes, parte()]); }}>
                      ＋ Adicionar insumo
                    </button>
                    <div aria-live="polite">
                      <b>
                        {partes.some((a) => precoPendente({nome:a.nome, preco:a.preco == null || a.preco === "" ? null : decimalParcial(a.preco)})) ? "Parcial · " : ""}
                        {Number.isFinite(estimativa) && estimativa >= 0
                          ? moeda(estimativa) + " por porção"
                          : "Confira as quantidades e preços"}
                      </b>
                    </div>
                    <label>
                      Modo de preparo
                      <textarea maxLength={5000} name="preparo" defaultValue={escolha?.preparo} />
                    </label>
                    {idx >= 0 && (
                      <button
                        type="button"
                        className="danger"
                        onClick={() => {
                          if (confirm("Retirar este prato?"))
                            aplicar({ ...ed!, menu: { ...m, pratos: m.pratos.filter((_, k) => k !== idx) } });
                        }}
                      >
                        Retirar prato
                      </button>
                    )}
                  </>
                )}
                {painel === "Insumo" && alvo && m && (
                  <>
                    {input("Insumo", "nome", alvo.nome)}
                    {input("Preço por kg (R$)", "preco", dec(alvo.preco), "decimal", false)}
                    <small>
                      Altera apenas os pratos deste cardápio com o mesmo preço. Renomear desvincula do catálogo.
                    </small>
                    {m.pratos.map(
                      (p, i) =>
                        p.insumos.some((a) => chave(a) === chave(alvo)) && (
                          <button type="button" className="aj-item" key={i} onClick={() => prato(i)}>
                            Editar quantidades · {p.nome}
                          </button>
                        ),
                    )}
                  </>
                )}
                <button className="cta aj-apply" type="submit">
                  {acao}
                </button>
              </form>
            ) : (
              ed &&
              m && (
                <>
                  <header>
                    <div className="row flex-wrap">
                      <button onClick={sair}>‹ Eventos do dia</button>
                      <button type="button" className="pill" disabled={dirty || formAlterado} onClick={()=>setImportando({servico:ed.servico})}>Importar cardápio</button>
                      <button className="pill" onClick={() => mostrar("Novo cardápio")}>
                        <Plus size={18} />
                        Novo cardápio
                      </button>
                    </div>
                    <button className="context" onClick={() => mostrar("Evento")}>
                      {dia(ed.data)} · {ed.hora || "Defina o horário"} · {ed.evento} <Pencil size={16} />
                    </button>
                    <div className="row">
                      <button className="title" onClick={() => mostrar("Evento")}>
                        {m.nome} <Pencil size={18} />
                      </button>
                      <span className="tag">{dirty ? "Alterado" : ed.ativo ? "Em uso" : "Rascunho"}</span>
                    </div>
                    <button className="aj-pax" onClick={() => mostrar("Evento")}>
                      <Users size={18} />
                      {fmt(ed.base)} adultos equivalentes <Pencil size={16} />
                    </button>
                  </header>
                  <div className="panel">
                    {m && ed.alternativas.length > 0 && (
                      <label>
                        Trocar cardápio
                        <select
                          value=""
                          onChange={(ev) => {
                            if (!ev.target.value) return;
                            const a = [...ed.alternativas];
                            const i = Number(ev.target.value);
                            const menu = a[i]!;
                            a[i] = m;
                            aplicar({ ...ed, menu, alternativas: a });
                          }}
                        >
                          <option value="">{m.nome}</option>
                          {ed.alternativas.map((o, i) => (
                            <option key={i} value={i}>
                              {o.nome}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <div className="box stats row">
                      <div>
                        <small>Por pessoa</small>
                        <b>{ed.base && m.pratos.length ? moeda(custo(ed) / ed.base) : "—"}</b>
                      </div>
                      <div>
                        <small>{parcial(ed) ? "Custo parcial" : "Total estimado"}</small>
                        <b>{ed.base && m.pratos.length ? moeda(custo(ed)) : "—"}</b>
                      </div>
                      <button aria-label="Ver custos" onClick={() => tab(2)}>
                        <ChevronRight size={18} />
                      </button>
                    </div>
                    <nav>
                      {["Pratos · " + m.pratos.length, "Insumos", "Custos"].map((v, i) => (
                        <button
                          key={i}
                          className={aba === i ? "on" : ""}
                          aria-pressed={aba === i}
                          onClick={() => tab(i)}
                        >
                          {v}
                        </button>
                      ))}
                    </nav>
                    {!ed.base && <p className="msg">{ed.origemImportacao ? "Aguardando previsão oficial de ocupação." : "Informe o público para calcular a produção."}</p>}
                    {m.pratos.some((p) => p.insumos.some(precoPendente)) && (
                      <p className="msg">Preço pendente. O total inclui apenas os valores informados.</p>
                    )}
                    {aba === 0 ? (
                      <>
                        <div className="row aj-space">
                          <button className="cta" onClick={() => escolher()}>
                            <Plus size={18} />
                            Adicionar prato
                          </button>
                          <button
                            className="link"
                            onClick={() => {
                              origem("");
                              mostrar("Grupo");
                            }}
                          >
                            <Plus size={18} />
                            Novo grupo
                          </button>
                        </div>
                        {!m.pratos.length && <p className="empty">Escolha uma ficha ou crie o primeiro prato.</p>}
                        {m.grupos.map((g) => (
                          <div key={g}>
                            <div className="row group">
                              <h3 className="grow">{g}</h3>
                              <small>{(() => {
                                const pratos=m.pratos.filter(p=>p.grupo===g);
                                const evento={...ed,menu:{...m,pratos}};
                                const pesoInsumos=totais(evento).reduce((s,i)=>s+i.gramas,0);
                                return pratos.length+" pratos · "+fmt(pesoInsumos/1000)+" kg de insumos · "+
                                  (parcial(evento)?"Parcial ":"")+moeda(custo(evento));
                              })()}</small>
                              <button
                                aria-label={"Editar grupo " + g}
                                onClick={() => {
                                  origem(g);
                                  mostrar("Grupo");
                                }}
                              >
                                <Pencil size={18} />
                              </button>
                            </div>
                            <article>
                              {m.pratos.map(
                                (p, i) =>
                                  p.grupo === g && (
                                    <button key={i} onClick={() => prato(i)}>
                                      <span className={i % 3 === 1 ? "icon green" : "icon"}>
                                        <IconePrato i={i} />
                                      </span>
                                      <span className="grow">
                                        {p.nome}
                                        <small>
                                          {fmt(p.insumos.reduce((v, a) => v + a.gramas, 0))} g de insumos/porção
                                        </small>
                                      </span>
                                      <span className="price">
                                        {moeda((porcao(p) * ed.base * p.percentual) / 100)}
                                        <small>
                                          {p.insumos.some(precoPendente)
                                            ? "Parcial"
                                            : fmt((ed.base * p.percentual) / 100) + " porções"}
                                        </small>
                                      </span>
                                      <ChevronRight size={18} />
                                    </button>
                                  ),
                              )}
                              {!m.pratos.some((p) => p.grupo === g) && (
                                <button className="link" onClick={() => escolher(g)}>
                                  ＋ Adicionar neste grupo
                                </button>
                              )}
                            </article>
                          </div>
                        ))}
                      </>
                    ) : !m.pratos.length ? (
                      <p>Adicione um prato para calcular os insumos e custos.</p>
                    ) : aba === 1 ? (
                      <>
                        <p className="sub">Toque para editar nome, preço ou quantidades.</p>
                        <button className="outline wide aj-gap" onClick={() => mostrar("Escolher prato para o insumo")}>
                          ＋ Adicionar insumo
                        </button>
                        <article>
                          {totais(ed).map((a) => (
                            <button
                              key={chave(a)}
                              onClick={() => {
                                selecionado(a);
                                mostrar("Insumo");
                              }}
                            >
                              <span className="grow">
                                {a.nome}
                                <small>{fmt(a.gramas / 1000)} kg</small>
                              </span>
                              {a.preco == null || precoPendente(a) ? "Definir preço" : moeda(a.preco) + "/kg"}
                              <Pencil size={16} />
                            </button>
                          ))}
                        </article>
                      </>
                    ) : (
                      <>
                        <p className="sub">Custo por porção e total de cada prato</p>
                        <article>
                          {m.pratos.map((p, i) => (
                            <button key={i} onClick={() => prato(i)}>
                              <span className="grow">
                                {p.nome}
                                <small>
                                  {fmt((ed.base * p.percentual) / 100)} porções · {moeda(porcao(p))} cada
                                </small>
                              </span>
                              {moeda((porcao(p) * ed.base * p.percentual) / 100)}
                              <ChevronRight size={18} />
                            </button>
                          ))}
                        </article>
                      </>
                    )}
                    <p className="sub">
                      {dirty ? "Alterações ainda não gravadas. " : ""}Os preços são exclusivos do cardápio.
                    </p>
                    {mensagem}
                  </div>
                  <footer>
                    <button className="outline" onClick={() => salvar(false)}>
                      Salvar rascunho
                    </button>
                    <button className="cta" onClick={() => salvar(true)}>
                      Usar nesta data
                    </button>
                  </footer>
                </>
              )
            )}
            {painel && mensagem}
          </fieldset>
        </DialogContent>
      </Dialog>
      {importando && <ImportarCardapiosDia auth={auth} data={data} servicos={servicos}
        {...(importando.servico?{servico:importando.servico}:{})}
        fechado={()=>setImportando(null)} salvo={mensagem=>{
          setImportando(null);set(null);mostrar("");info(mensagem);reload(x=>x+1);recarregar();
        }}/>}
    </div>
  );
}
