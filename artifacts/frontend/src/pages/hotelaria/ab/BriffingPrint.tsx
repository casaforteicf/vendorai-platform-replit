import {porcao,precoPendente,type Registro} from "./agenda-dia";
import { ReceitaDoPreparo, type PreparoSelecionado } from "./ReceitaDoPreparo";
import { AdicionarItem } from "./AdicionarItem";
import { chaveCafe, type RefCafe } from "./referencia-cafe";
import EditorItemCardapio, { type AlvoItem } from "./EditorItemCardapio";
type Etapa = { numero: number; tipo: "Preparo" | "Cocção" | "Montagem/Serviço"; texto: string };

function etapasDoModo(modo: string | null): Etapa[] {
  if (!modo) return [];
  const texto = modo.replace(/\r/g, "").trim();
  const numeradas = texto.split(/\n(?=\s*\d+[.)]\s)/).map((item) => item.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean);
  const partes = numeradas.length > 1 ? numeradas : texto.split(/\n+/).map((item) => item.trim()).filter((item) => item.length > 0);
  return partes.map((item, indice) => {
    const minusculo = item.toLowerCase();
    const tipo = /(temper|marin|cort|descasc|picar|reserv|descongel|porcion|higieniz)/.test(minusculo)
      ? "Preparo"
      : /(assa|assar|grelh|cozinh|refog|frit|dourad|coz|salte|empan|pururuc)/.test(minusculo)
        ? "Cocção"
        : /(sirva|monte|montar|decore|finaliz|embal|distribu)/.test(minusculo)
          ? "Montagem/Serviço"
          : "Preparo";
    return { numero: indice + 1, tipo, texto: item };
  });
}


import ServicoDialog from "./ServicoDialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearch } from "wouter";
import { ArrowLeft, Printer } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  listarCardapios,
  listarFichas,
  listarPrevisoesBriffing,
  mensagemDoErro,
  type AbAuth,
  type BriffingPrevisao,
  type Cardapio,
  type CardapioServico,
  type FichaTecnica,
} from "@/lib/ab/client";
import {
  calcularBriffing,
  formatarQuantidade,
  type CardapioDia,
  type Prato,
  type ResultadoBriffing,
  type UnidadeBase,
} from "@/lib/ab/briffing";
import { formatarDataBR, hojeISO } from "@/lib/ab/datas";
import { abFetch, formatarMoeda } from "@/lib/ab/http";
import { useServicosRefeicao } from "@/lib/ab/servicos";

type ServicoImpressao = CardapioServico | "refeitorio_noite";

const SERVICOS: Array<{ chave: ServicoImpressao; label: string }> = [
  { chave: "cafe_manha", label: "Café da manhã" },
  { chave: "lanche_manha", label: "Lanche da manhã" },
  { chave: "almoco", label: "Almoço" },
  { chave: "lanche_tarde", label: "Lanche da tarde" },
  { chave: "jantar", label: "Jantar" },
  { chave: "evento", label: "Eventos" },
  { chave: "refeitorio", label: "Refeitório diurno" }, { chave: "refeitorio_noite", label: "Refeitório noturno" },
  { chave: "outro", label: "Outro" },
];

function chaveInsumo(insumo: { insumoId: string | null; insumoNome: string }): string {
  return insumo.insumoId ?? `nome:${insumo.insumoNome.trim().toLowerCase()}`;
}

function fichaParaPrato(ficha: FichaTecnica, porcoesPorPax: number): Prato {
  return {
    id: ficha.id,
    nome: ficha.nome,
    porcoesPorPax,
    ficha: ficha.insumos.map((insumo) => {
      const fator = Number(insumo.fatorCorrecao);
      return {
        insumoId: chaveInsumo(insumo),
        insumoNome: insumo.insumoNome,
        unidadeBase: insumo.unidadeBase,
        gramaturaPorPorcao: Number(insumo.quantidadePorPorcao),
        fatorCorrecao: Number.isFinite(fator) && fator > 0 ? fator : 1,
      };
    }),
  };
}

const CARNE = /(carne|bife|frango|peixe|salm[aã]o|sardinha|camar[aã]o|lula|polvo|costela|cupim|lagarto|panceta|lingui[cç]a|bacon|pernil|lombo|alcatra|maminha|fil[eé]|til[aá]pia|merluza|dourado|coxa|sobrecoxa|peito)/i;
const NAO_CARNE = /(caldo|manteiga|creme|azeite|[oó]leo|farinha|molho)/i;

function ehCarne(nome: string): boolean {
  return CARNE.test(nome) && !NAO_CARNE.test(nome);
}

type ResumoInsumo = { chave: string; nome: string; unidade: UnidadeBase; quantidade: number; carne: boolean };

function agregarInsumos(secoes: Secao[]): ResumoInsumo[] {
  const mapa = new Map<string, ResumoInsumo>();
  for (const secao of secoes) {
    for (const insumo of secao.resultado?.consolidado ?? []) {
      const chave = `${insumo.insumoId || insumo.insumoNome.trim().toLowerCase()}|${insumo.unidade}`;
      const atual = mapa.get(chave);
      if (atual) atual.quantidade += insumo.quantidadeBase;
      else mapa.set(chave, {
        chave,
        nome: insumo.insumoNome,
        unidade: insumo.unidade,
        quantidade: insumo.quantidadeBase,
        carne: ehCarne(insumo.insumoNome),
      });
    }
  }
  const nomes = new Map<string, number>();
  for (const linha of mapa.values()) {
    const nome = linha.nome.trim().toLowerCase();
    nomes.set(nome, (nomes.get(nome) ?? 0) + 1);
  }
  for (const linha of mapa.values()) {
    if ((nomes.get(linha.nome.trim().toLowerCase()) ?? 0) > 1)
      linha.nome += " · conferir " + linha.chave.slice(0, 8);
  }
  return [...mapa.values()].sort((a, b) => Number(b.carne) - Number(a.carne) || a.nome.localeCompare(b.nome));
}

type CompradoImpresso = {
  matrizId: string; matrizItemId: string;
  item: string;
  servico: string;
  quantidade: number;
  medida: string;
  insumoNome: string | null;
  custo: number | null;
};

type CustoPratoImpresso = {
  itemId: string;
  origem: "ficha" | "comprado";
  apuracao: "completa" | "parcial" | "pendente";
  custoTotal: number;
};

type LinhaMatriz = { matrizItemId: string; fichaId?: string | null; custo?: number | null; motivoCusto?: string | null; origem?: string; item: string; secao: string; quantidade: number; medida: string };
type MatrizSemanal = { id: string; nome: string; servico: string; status: string; finalidadeConfirmada: boolean };
type PlanoSemanal = { id: string; nome: string; itens: LinhaMatriz[] | null };

function chavePreparacao(nome: string) {
  return nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/^\d+\s*[-.)]\s*/, "");
}

type Secao = {
  agendaId?:string;
  servico: ServicoImpressao;
  label: string;
  previsao: BriffingPrevisao | null;
  menus: Cardapio[];
  matriz?: PlanoSemanal;
  itensMatriz: LinhaMatriz[];
  pratos: Prato[];
  comprados: CompradoImpresso[];
  resultado: ResultadoBriffing | null;
  erro: string | null;
};

function ResumoCustoImpresso({ secao, custoPorItem, compradosDisponiveis }: {
  secao: Secao;
  custoPorItem: Map<string, CustoPratoImpresso>;
  compradosDisponiveis: boolean;
}) {
  const fichas = secao.menus.flatMap((menu) => menu.itens.map((item) => custoPorItem.get(item.id)));
  const apurados = [
    ...fichas.flatMap((item) => item?.apuracao && item.apuracao !== "pendente" ? [item.custoTotal] : []),
    ...secao.comprados.flatMap((item) => item.custo == null ? [] : [item.custo]),
    ...secao.itensMatriz.flatMap((item) => item.custo == null ? [] : [item.custo]),
  ];
  const parcial = secao.matriz?.itens === null || secao.itensMatriz.some((item) => item.custo == null) || (!secao.agendaId&&!compradosDisponiveis) || fichas.some((item) => item?.apuracao !== "completa")
    || secao.comprados.some((item) => item.custo == null);
  const total = apurados.reduce((soma, custo) => soma + Math.round(custo * 100), 0) / 100;
  return (
    <div className="mt-4 border-t pt-2 text-right text-sm">
      <strong>{parcial && apurados.length ? "Subtotal estimado (parcial)" : "Custo total estimado do serviço"}: </strong>
      {apurados.length ? formatarMoeda(total) : "Não apurado"}
    </div>
  );
}

export default function BriffingPrint() {
  const search = useSearch();
  const params = new URLSearchParams(search);
  const dias = [...new Set((params.get("dias") ?? "").split(",").filter(dataValida))].sort().slice(0, 31);
  const avulso = params.get("data") ?? "";
  if (dias.length === 0) dias.push(dataValida(avulso) ? avulso : hojeISO());

  /**
   * Seleção explícita de ocorrências para impressão em lote:
   * `?sel=2026-12-24:jantar,2026-12-25:almoco`. Quando presente, cada dia
   * imprime SOMENTE os serviços marcados — o café da manhã que ficou fora da
   * seleção não aparece (briefing §"Reunião de datas e compras").
   */
  const porData = new Map<string, string[]>();
  for (const par of (params.get("sel") ?? "").split(",")) {
    const [data, servico] = par.split(":");
    if (!dataValida(data ?? "") || !servico) continue;
    porData.set(data!, [...(porData.get(data!) ?? []), servico]);
  }
  const temSelecao = porData.size > 0;

  return (
    <ImpressaoPorData
      key={JSON.stringify([dias,params.get("sel")])}
      dias={dias}
      mensal={params.has("dias") || params.get("origem") === "mensal"}
      selecaoPorData={temSelecao ? porData : undefined}
    />
  );
}

function dataValida(data: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const date = new Date(data + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === data;
}

function ImpressaoPorData({
  dias,
  mensal,
  selecaoPorData,
}: {
  dias: string[];
  mensal: boolean;
  selecaoPorData?: Map<string, string[]>;
}) {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const { servicos: refeicoes } = useServicosRefeicao(auth);
  const [fichas, setFichas] = useState<FichaTecnica[]>([]);
  const [alvo, editar] = useState<AlvoItem | null>(null);
  const [revisao, atualizar] = useState(0);
  const [incluirPreparo, setIncluirPreparo] = useState(false);
  const [prontos, setProntos] = useState<Record<string, boolean>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [carregado, setCarregado] = useState(false);
  useEffect(() => {
    if (!auth.token || !auth.tenantId) return;
    let ativo = true;
    if (!revisao) setCarregado(false);
    setErro(null);
    setProntos({});
    void listarFichas(auth).then((resultado) => {
      if (ativo) {
        setFichas(resultado);
        setCarregado(true);
      }
    }).catch((falha) => { if (ativo) setErro(mensagemDoErro(falha)); });
    return () => { ativo = false; };
  }, [auth, revisao]);
  const marcarDia = useCallback((data: string, valido: boolean) =>
    setProntos(atual => atual[data] === valido ? atual : { ...atual, [data]: valido }), []);
  const pronto = carregado && !erro && dias.length > 0 && dias.every((data) => prontos[data]);
  return (
    <div className="briefing-print mx-auto max-w-6xl p-4 print:max-w-none print:p-0">
      <style>{`@media print { .no-print { display:none !important; } body { background:#fff; } .print-break { break-before: page; } body:has(.briefing-print) .hotelaria-shell :is(nav, aside, details):not(.briefing-print *) { display:none !important; } .briefing-print thead { display:table-header-group; } .briefing-print tr { break-inside:avoid; } @page { margin: 12mm; } }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link href={mensal ? `/hotelaria/restaurante/planejamento-mensal?mes=${dias[0]?.slice(0, 7)}` : "/hotelaria/restaurante/ocupacao"} className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
          <ArrowLeft className="h-4 w-4" /> {mensal ? "Voltar ao planejamento mensal" : "Voltar à ocupação"}
        </Link>
        <div className="flex flex-wrap gap-2">
          {dias.map((data) => <a key={data} href={`#dia-${data}`} className="rounded border px-2 py-1 text-sm">{formatarDataBR(data)}</a>)}
          {alvo && <EditorItemCardapio auth={auth} alvo={alvo} fechar={() => editar(null)} salvo={() => {
            editar(null); setProntos({}); atualizar(n => n + 1);
          }} />}
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={incluirPreparo} onChange={e => setIncluirPreparo(e.target.checked)}/> Incluir modo de preparo</label>
          <button type="button" disabled={!pronto} onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
            <Printer className="h-4 w-4" /> Imprimir briefing e cardápio
          </button>
        </div>
      </div>
      {erro ? <p role="alert">{erro}</p> : null}
      {!erro && !carregado ? <p role="status">Carregando fichas técnicas…</p> : null}
      {carregado ? dias.map((data, indice) => (
        <div key={data} id={`dia-${data}`} className={indice > 0 ? "print-break mt-5 print:mt-0" : undefined}>
          <DiaImpresso
            data={data}
            editar={editar} recarregar={() => atualizar(n => n + 1)} incluirPreparo={incluirPreparo}
            fichas={fichas}
            auth={auth}
            refeicoes={refeicoes}
            aoCarregar={marcarDia}
            selecionadosIniciais={selecaoPorData?.get(data)}
          />
        </div>
      )) : null}
    </div>
  );
}

function DiaImpresso({
  data,
  editar, incluirPreparo, recarregar,
  fichas,
  auth,
  refeicoes,
  aoCarregar,
  selecionadosIniciais,
}: {
  data: string;
  recarregar: () => void; editar: (alvo: AlvoItem) => void; incluirPreparo: boolean;
  fichas: FichaTecnica[];
  auth: AbAuth;
  refeicoes: ReturnType<typeof useServicosRefeicao>["servicos"];
  aoCarregar: (data: string, valido: boolean) => void;
  /** Serviços escolhidos na revisão de seleção; ausente = todos. */
  selecionadosIniciais?: string[];
}) {
  const [preparo, verPreparo] = useState<PreparoSelecionado | null>(null);
  const [editarServico, setEditarServico] = useState<CardapioServico | null>(null);

  const [selecionados, setSelecionados] = useState<string[] | null>(selecionadosIniciais ?? null);

  const [previsoes, setPrevisoes] = useState<BriffingPrevisao[]>([]);
  const [refs, setRefs] = useState<RefCafe[]>([]);
  const [matrizes, setMatrizes] = useState<Record<string, PlanoSemanal>>({});
  const [erroMatrizes, setErroMatrizes] = useState(false);
  const [cardapios, setCardapios] = useState<Cardapio[]>([]);
  const [custos, setCustos] = useState<CustoPratoImpresso[]>([]);
  const [compradosDisponiveis, setCompradosDisponiveis] = useState(false);
  const [comprados, setComprados] = useState<CompradoImpresso[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    setCarregando(true);
    setErro(null);
    void Promise.all([
      listarPrevisoesBriffing(auth, { de: data, ate: data }),
      listarCardapios(auth, { data }),
      // Comprados do dia: chegam prontos do fornecedor e só entram no papel
      // como compra/separo, nunca na demanda de produção.
      abFetch<{ itens: CompradoImpresso[] }>(auth, `/comprados?data=${data}`)
        .then((resposta) => resposta.itens ?? [])
        .catch(() => null),
      abFetch<{ itens: CustoPratoImpresso[] }>(auth, `/financeiro/projetado?dataInicio=${data}`)
        .then((resposta) => resposta.itens ?? [])
        .catch(() => [] as CustoPratoImpresso[]),
      abFetch<{ matrizes: MatrizSemanal[]; referenciaCafe?: RefCafe[] }>(auth, "/cardapios/matrizes?referencia=cafe_manha").then((resposta) => { if (!cancelado) setRefs(resposta.referenciaCafe ?? []); return resposta.matrizes; }).catch(() => null),
    ])
      .then(async ([previsaoList, menuList, compradoList, custoList, modelos]) => {
        if (cancelado) return;
        const porServico = new Map<string, MatrizSemanal>();
        for (const modelo of modelos ?? []) {
          if (!modelo.finalidadeConfirmada || modelo.status !== "confirmada") continue;
          const menusServico = menuList.filter((menu) => menu.servico === modelo.servico);
          if (menusServico.length && !menusServico.some((menu) => menu.nome === modelo.nome)) continue;
          if (!porServico.has(modelo.servico)) porServico.set(modelo.servico, modelo);
        }
        const planos = await Promise.all([...porServico.values()].map(async (modelo) => {
          const itens = await abFetch<{ itens: LinhaMatriz[] }>(
            auth, `/cardapios/matrizes/${encodeURIComponent(modelo.id)}/quantitativo?data=${data}`,
          ).then((resposta) => resposta.itens).catch(() => null);
          return [modelo.servico, { id: modelo.id, nome: modelo.nome, itens }] as const;
        }));
        if (cancelado) return;
        setMatrizes(Object.fromEntries(planos));
        setErroMatrizes(modelos === null);
        if (cancelado) return;
        setPrevisoes(previsaoList);
        setCardapios(menuList);
        setComprados(compradoList ?? []);
        setCompradosDisponiveis(compradoList !== null);
        setCustos(custoList);

      })
      .catch((falha) => {
        if (!cancelado) setErro(mensagemDoErro(falha));
      })
      .finally(() => {
        if (!cancelado) setCarregando(false);
      });
    return () => { cancelado = true; };
  }, [auth, data, aoCarregar, fichas]);

  const secoes = useMemo<Secao[]>(() => {
    const porFicha = new Map(fichas.map((ficha) => [ficha.id, ficha]));
    const agendas=(cardapios as Registro[]).filter(m=>m.agendaDia&&m.ativo);
    const grupos=SERVICOS.flatMap<{chave:ServicoImpressao;label:string;evento:Registro|undefined}>(s=>{
      const eventos=agendas.filter(a=>a.servico===s.chave).sort((a,b)=>a.agendaDia!.hora.localeCompare(b.agendaDia!.hora));
      return eventos.length?eventos.map(evento=>({...s,evento})):[{...s,evento:undefined}];
    });
    return grupos.map(({ chave, label,evento }) => {
      // Nome exibido vem da configuração do hotel ("Temática da manhã · 11:00");
      // o label do módulo só cobre hotel que nunca configurou.
      const configurado = refeicoes.find((item) => item.chave === chave);
      const ag=evento?.agendaDia;
      const nome=ag?ag.hora+" · "+ag.evento:configurado?configurado.rotulo:label;
      const previsao:BriffingPrevisao|null = ag&&evento?{id:evento.id,data,servico:chave,ocupacao:Math.ceil(ag.base),adultosEquivalentes:String(ag.base),evento:null,observacoes:null,updatedAt:evento.updatedAt}:previsoes.find((item) => item.servico === chave) ?? null;
      const menus = evento?[evento]:cardapios.filter((menu) => menu.servico === chave);
      const compradosDoServico = evento?[]:comprados.filter((item) => item.servico === chave);
      const matriz = evento?undefined:matrizes[chave];
      const jaImpressos = new Set([
        ...menus.flatMap((menu) => menu.itens.map((item) => chavePreparacao(item.fichaNome))),
        ...compradosDoServico.map((item) => chavePreparacao(item.item)),
      ]);
      const vinculadas = new Set(menus.flatMap(menu => menu.itens.map(item => item.fichaId)));
      const itensMatriz = (matriz?.itens ?? []).filter(item => !jaImpressos.has(chavePreparacao(item.item)) && (!item.fichaId || !vinculadas.has(item.fichaId)));
      const pratos: Prato[] = [];
      const baseModelo = Number(previsao?.adultosEquivalentes ?? previsao?.ocupacao);
      for (const item of itensMatriz) {
        const ficha = item.fichaId && porFicha.get(item.fichaId);
        if (ficha && item.origem !== "comprado" && item.quantidade > 0 && baseModelo > 0 && ["porcao","unidade","fatia"].includes(item.medida)) {
          pratos.push(fichaParaPrato(ficha, item.quantidade / baseModelo));
        }
      }
      for (const menu of menus) {
        for (const item of menu.itens) {
          const ficha = porFicha.get(item.fichaId);
          if (ficha) {
            const participaDoRateio = item.categoria === "proteina" || item.categoria === "acompanhamento";
            const rateio = participaDoRateio && item.percentualRateio != null ? Number(item.percentualRateio) / 100 : 1;
            pratos.push(fichaParaPrato(ag?{...ficha,nome:item.fichaNome}:ficha, (Number(item.porcoesPorPax) || 1) * rateio));
          }
        }
      }
      if (!previsao && menus.length === 0 && compradosDoServico.length === 0) {
        return { agendaId:evento?.id, servico: chave, label: nome, previsao, menus, matriz, itensMatriz, pratos, comprados: compradosDoServico, resultado: null, erro: null };
      }
      let resultado: ResultadoBriffing | null = null;
      let erro: string | null = null;
      if (previsao && pratos.length > 0) {
        try {
          resultado = calcularBriffing(Number(previsao.adultosEquivalentes ?? previsao.ocupacao), { data, pratos });
        } catch (falha) {
          erro = falha instanceof Error ? falha.message : "Não foi possível calcular o briffing.";
        }
      }
      return { agendaId:evento?.id, servico: chave, label: nome, previsao, menus, matriz, itensMatriz, pratos, comprados: compradosDoServico, resultado, erro };
    }).filter((secao) => secao.previsao || secao.menus.length > 0 || secao.comprados.length > 0 || secao.matriz);
  }, [cardapios, comprados, data, fichas, matrizes, previsoes, refeicoes]);

  const custoPorItem = useMemo(() => {
    const mapa=new Map(custos.filter(item=>item.origem==="ficha").map(item=>[item.itemId,item]));
    for(const c of cardapios as Registro[]){
      const a=c.agendaDia;if(!a)continue;
      c.itens.forEach(item=>{
        const p=a.menu.pratos[item.ordem];if(!p)return;
        mapa.set(item.id,{origem:"ficha",itemId:item.id,
          custoTotal:porcao(p)*a.base*p.percentual/100,apuracao:!p.insumos.length||p.insumos.some(precoPendente)?"parcial":"completa"});
      });
    }
    return mapa;
  }, [custos,cardapios]);
  const ids=(s:Secao)=>s.agendaId??s.servico;
  const ativos = selecionados?.flatMap(v=>secoes.some(s=>s.servico===v)?secoes.filter(s=>s.servico===v).map(ids):[v]) ?? secoes.map(ids);
  const secoesVisiveis = secoes.filter((secao) => ativos.includes(ids(secao)));
  const ausentes = ativos.filter(id => !secoes.some(secao => ids(secao) === id));
  const linkEvento = (id: string) => `/hotelaria/restaurante/calendario?data=${data}&evento=${encodeURIComponent(id)}`;
  const valido = !ausentes.length && !carregando && !erro && secoesVisiveis.length > 0 && !secoesVisiveis.some(s => s.erro);
  useEffect(() => { aoCarregar(data, valido); }, [data, valido, aoCarregar, fichas]);
  const resumo = useMemo(() => agregarInsumos(secoesVisiveis), [secoesVisiveis]);
  const carnes = resumo.filter((insumo) => insumo.carne);
  const totalHospedes = secoesVisiveis.reduce((soma, secao) => soma + (secao.previsao?.ocupacao ?? 0), 0);

  function alternarServico(chave: string) {
    setSelecionados(() => {
      const base = ativos;
      return base.includes(chave) ? base.filter((item) => item !== chave) : [...base, chave];
    });
  }

  function linkReceita(dados: PreparoSelecionado) {
    return <button type="button" className="text-left font-medium text-primary underline underline-offset-2 print:text-black print:no-underline"
      aria-label={"Ver receita de " + dados.nome} onClick={() => verPreparo(dados)}>{dados.nome}</button>;
  }
  function editarNoServico(alvo: AlvoItem, servico?: string) {
    const secao = secoes.find(s => s.servico === servico);
    const base = secao?.previsao?.adultosEquivalentes ?? secao?.previsao?.ocupacao;
    editar({ ...alvo, previsao: { servico: (secao?.label ?? "Serviço") + " · " + formatarDataBR(data),
      base: base == null ? null : Number(base) } });
  }
  function abrirItem(item: { item: string; matrizItemId: string }, matrizId?: string, servico?: string) {
    if (!matrizId || !item.matrizItemId) return item.item;
    return <button type="button" className="text-left font-medium text-primary underline underline-offset-2 print:no-underline print:text-black"
      onClick={() => editarNoServico({ matrizId, matrizItemId:item.matrizItemId, item:item.item, referencia:servico==="cafe_manha" ? refs.find(r=>chaveCafe(r.nome)===chaveCafe(item.item)) : undefined }, servico)}>{item.item}<span className="no-print print:hidden"> · Editar modelo semanal</span></button>;
  }
  return (
    <article className="rounded-xl border bg-card p-4 text-foreground sm:p-6 print:border-0 print:p-0">
      {preparo && <ReceitaDoPreparo auth={auth} salvo={() => { verPreparo(null); recarregar(); }} preparo={preparo} fichas={fichas} fechar={() => verPreparo(null)} />}
      {editarServico ? <ServicoDialog key={editarServico} auth={auth} data={data} servico={editarServico}
        rotulo={refeicoes.find((item) => item.chave === editarServico)?.rotulo ?? SERVICOS.find((item) => item.chave === editarServico)?.label ?? editarServico}
        fechar={() => setEditarServico(null)} aoSalvar={recarregar} /> : null}
      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        {!carregando && ausentes.length > 0 && <p role="alert">Um serviço selecionado não está mais disponível. Revise a seleção antes de imprimir.</p>}
        {!carregando && secoesVisiveis.length === 1 && (secoesVisiveis[0]?.agendaId
          ? <a className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground" href={linkEvento(secoesVisiveis[0].agendaId)}>Editar {secoesVisiveis[0].label}</a>
          :
          <button type="button" className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
            onClick={() => setEditarServico(secoesVisiveis[0]!.servico)}>
            Editar cardápio do dia · {secoesVisiveis[0]?.label}
          </button>
        )}
        <label className="text-sm">Abrir e editar serviço
          <select value={editarServico ?? ""} onChange={(e) => {
            const id = e.target.value;
            if (secoes.some(secao => secao.agendaId === id)) window.location.assign(linkEvento(id));
            else setEditarServico(id ? id as CardapioServico : null);
          }}
            className="ml-2 rounded-md border bg-background px-2 py-1">
            <option value="">Escolher refeição</option>
            {secoes.filter(s => s.agendaId).map(s => <option key={s.agendaId} value={s.agendaId}>{s.label}</option>)}
            {SERVICOS.filter(item => !secoes.some(s => s.agendaId && s.servico === item.chave)).map((item) => <option key={item.chave} value={item.chave}>{refeicoes.find((refeicao) => refeicao.chave === item.chave)?.rotulo ?? item.label}</option>)}
          </select>
        </label>
      </div>
      <header className="border-b pb-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Briefing e cardápio</p>
        <h1 className="mt-1 text-2xl font-bold">{formatarDataBR(data)}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {totalHospedes} atendimento(s) previsto(s) · {secoesVisiveis.length} serviço(s) · cardápio e demandas por turno
        </p>
      </header>

      {!carregando && secoes.length > 0 ? (
        <section className="no-print mt-4 rounded-lg border p-3">
          <p className="text-sm font-semibold">Serviços nesta impressão</p>
          <div className="mt-2 flex flex-wrap gap-3">
            {secoes.map((secao) => (
              <label key={ids(secao)} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={ativos.includes(ids(secao))}
                  onChange={() => alternarServico(ids(secao))}
                />
                {secao.label}
              </label>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <button type="button" className="rounded-md border px-2 py-1 text-xs" onClick={() => setSelecionados(secoes.map(ids))}>Todos</button>
            <button type="button" className="rounded-md border px-2 py-1 text-xs" onClick={() => setSelecionados([])}>Nenhum</button>
          </div>
        </section>
      ) : null}

      {!carregando && secoes.length > 0 && !secoesVisiveis.length &&
        <p className="print:hidden text-sm" role="status">Selecione um serviço para imprimir esta data.</p>}
      {carregando && <p className="mt-6 text-sm text-muted-foreground">Carregando...</p>}
      {erro && <p className="mt-6 rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300">{erro}</p>}
      {!carregando && !erro && secoes.length === 0 && (
        <p className="mt-6 rounded border border-dashed p-6 text-sm text-muted-foreground">
          Nenhuma ocupação ou cardápio cadastrado para {formatarDataBR(data)}. Defina a ocupação em Ocupação.
        </p>
      )}

      {secoesVisiveis.length > 1 && resumo.length > 0 ? (
        <section className="mt-6 rounded-lg border p-4">
          <h2 className="text-lg font-bold uppercase tracking-wide">Resumo de separação</h2>
          <p className="mt-1 text-xs text-muted-foreground">Total dos serviços selecionados. Separe antes do início da produção.</p>
          <table className="mt-2 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                <th className="py-1">Ingrediente</th>
                <th className="py-1 text-right">Separar</th>
              </tr>
            </thead>
            <tbody>
              {resumo.map((insumo) => (
                <tr key={insumo.chave} className="border-b border-border">
                  <td className="py-1">{insumo.nome}</td>
                  <td className="py-1 text-right font-medium">{formatarQuantidade(insumo.quantidade, insumo.unidade)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <section hidden={carnes.length === 0} className="mt-4 rounded-lg border-2 border-amber-500/40 p-4">
          <h2 className="text-lg font-bold uppercase tracking-wide">Carnes para descongelar</h2>
          <p className="mt-1 text-xs text-muted-foreground">Retire do congelador na véspera ou conforme o protocolo da cozinha.</p>
          {carnes.length === 0 ? (
            <p className="mt-2 text-sm text-amber-900">Nenhuma carne com ficha completa para este dia. Complete os vínculos dos pratos para gerar a lista.</p>
          ) : (
          <table className="mt-2 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                <th className="py-1">Proteína</th>
                <th className="py-1 text-right">Quantidade</th>
              </tr>
            </thead>
            <tbody>
              {carnes.map((insumo) => (
                <tr key={insumo.chave} className="border-b border-border">
                  <td className="py-1">{insumo.nome}</td>
                  <td className="py-1 text-right font-medium">{formatarQuantidade(insumo.quantidade, insumo.unidade)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </section>

      {secoesVisiveis.map((secao, indice) => (
        <section key={ids(secao)} className={`mt-6 ${indice > 0 ? "print-break" : ""}`}>
          <div className="flex flex-wrap items-end justify-between gap-2 border-b pb-2">
            <h2 className="text-lg font-bold uppercase tracking-wide">{secao.label}</h2>
            {secao.agendaId?<a className="print:hidden underline" href={linkEvento(secao.agendaId)}>Editar evento</a>:secoesVisiveis.length > 1 && <button type="button" className="no-print rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground print:hidden"
              aria-label={`Editar cardápio de ${secao.label} em ${formatarDataBR(data)}`}
              onClick={() => setEditarServico(secao.servico)}>Editar cardápio do dia</button>}
            <p className="text-sm text-muted-foreground">
              {secao.agendaId ? `${secao.previsao?.adultosEquivalentes} adultos equivalentes` : secao.previsao ? `${secao.previsao.ocupacao} pessoa(s)` : "Sem ocupação definida"}
              {secao.previsao?.evento ? ` · ${secao.previsao.evento}` : ""}
            </p>
            {secao.previsao ? <p className="w-full text-sm text-muted-foreground">
              {secao.previsao.adultosPrevistos != null && secao.previsao.criancas06Previstas != null && secao.previsao.criancas712Previstas != null
                ? `${secao.previsao.adultosPrevistos} adultos · ${secao.previsao.criancas06Previstas} crianças 0–6 anos · ${secao.previsao.criancas712Previstas} crianças 7–12 anos`
                : "Composição por idade pendente de classificação"}
              {secao.previsao.adultosEquivalentes != null ? ` · base de produção: ${Number(secao.previsao.adultosEquivalentes).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} adultos equivalentes` : ""}
            </p> : null}
          </div>

          {secao.matriz && <AdicionarItem auth={auth} data={data} servico={secao.servico} modelo={secao.matriz.nome} matrizId={secao.matriz.id}
            abrir={item => { editarNoServico(item, secao.servico); recarregar(); }}/>}
          {secao.erro && <p className="mt-3 rounded border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-800 dark:text-red-300">{secao.erro}</p>}

          {secao.menus.length === 0 && secao.comprados.length === 0 && !secao.itensMatriz.length && <p className="mt-3 text-sm text-muted-foreground">Nenhum cardápio cadastrado para este serviço.</p>}

          {erroMatrizes || secao.matriz?.itens === null ? <p className="mt-2 text-sm">O modelo semanal não pôde ser consultado. A impressão pode estar incompleta.</p> : null}
          {secao.itensMatriz.length ? (
            <div className="mt-3">
              <h3 className="text-sm font-semibold">{secao.matriz?.nome} · Itens do modelo semanal</h3>
              <p className="mt-1 text-xs">Quantidades e custos sugeridos pelo modelo semanal. Confira os itens pendentes antes de produzir.</p>
              <table className="mt-1 w-full border-collapse text-sm">
                <thead><tr className="border-b text-left text-xs uppercase text-muted-foreground">
                  <th className="py-1">Seção</th><th className="py-1">Preparação</th><th className="py-1 text-right">Quantidade</th><th className="py-1 text-right">Custo estimado</th>
                </tr></thead>
                <tbody>{secao.itensMatriz.map((item) => (
                  <tr key={item.matrizItemId} className="border-b">
                    <td className="py-1">{item.secao.replaceAll("_", " ")}</td>
                    <td className="py-1">{item.fichaId && item.origem !== "comprado" ? <>
                      {linkReceita({id:item.fichaId, nome:item.item, servico:secao.label, custo:item.custo ?? null,
                        porcoes:["porcao","unidade","fatia"].includes(item.medida) ? item.quantidade : null})}
                      <button type="button" className="no-print ml-2 text-xs text-primary underline print:hidden"
                        aria-label={"Editar " + item.item} onClick={() => editarNoServico({matrizId:secao.matriz!.id, matrizItemId:item.matrizItemId, item:item.item,
                          referencia:secao.servico==="cafe_manha" ? refs.find(r=>chaveCafe(r.nome)===chaveCafe(item.item)) : undefined}, secao.servico)}>Editar modelo semanal</button>
                    </> : abrirItem(item,secao.matriz?.id,secao.servico)}</td>
                    <td className="py-1 text-right">{item.quantidade > 0 && Number.isFinite(item.quantidade)
                      ? `${item.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${item.medida}` : "A conferir"}</td>
                    <td className="py-1 text-right">{item.custo != null ? formatarMoeda(item.custo) : "Não apurado"}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : null}

          {secao.menus.map((menu) => (
            <div key={menu.id} className="mt-3">
              <h3 className="text-sm font-semibold">{menu.nome}</h3>
              <table className="mt-1 w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="py-1">Segmento</th>
                    <th className="py-1">Preparação</th>
                    <th className="py-1 text-right">Porção/pessoa</th>
                    <th className="py-1 text-right">Rateio</th>
                    <th className="py-1 text-right">Produção prevista</th>
                    <th className="py-1 text-right">Custo estimado</th>
                  </tr>
                </thead>
                <tbody>
                  {menu.itens.map((item) => {
                    const categoria = item.categoria ?? "outro";
                    const nomes: Record<string, string> = {
                      proteina: "Proteína", cereal: "Cereal", verdura: "Verdura", fruta: "Fruta",
                      salada: "Salada", guarnicao: "Guarnição", acompanhamento: "Acompanhamento", outro: "Outro",
                    };
                    const participaDoRateio = categoria === "proteina" || categoria === "acompanhamento";
                    const rateio = participaDoRateio && item.percentualRateio != null ? Number(item.percentualRateio) / 100 : 1;
                    const base = Number(secao.previsao?.adultosEquivalentes ?? secao.previsao?.ocupacao ?? 0);
                    const producao = base * Number(item.porcoesPorPax) * rateio;
                    const custo = custoPorItem.get(item.id);
                    return (
                      <tr key={item.id} className="border-b border-border">
                        <td className="py-1">{(menu as Registro).agendaDia?.menu.pratos[item.ordem]?.grupo??nomes[categoria]??"Outro"}</td>
                        <td className="py-1">{linkReceita({
                          id:item.fichaId, nome:item.fichaNome, servico:secao.label, porcoes:producao,
                          custo:custo && custo.apuracao !== "pendente" ? custo.custoTotal : null, parcial:custo?.apuracao === "parcial",
                        })}</td>
                        <td className="py-1 text-right">{Number(item.porcoesPorPax).toLocaleString("pt-BR")}</td>
                        <td className="py-1 text-right">{participaDoRateio && item.percentualRateio != null ? `${Number(item.percentualRateio).toLocaleString("pt-BR")}%` : "—"}</td>
                        <td className="py-1 text-right font-medium">{producao.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} porções</td>
                        <td className="py-1 text-right">{custo?.apuracao && custo.apuracao !== "pendente"
                          ? `${formatarMoeda(custo.custoTotal)}${custo.apuracao === "parcial" ? " · parcial" : ""}` : "Não apurado"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
          {incluirPreparo && secao.pratos.length > 0 && <section className="mt-4">
            <h3 className="font-semibold">Modo de preparo</h3>
            {secao.pratos.map((prato, indice) => {
              const etapas = etapasDoModo(fichas.find(f => f.id === prato.id)?.modoPreparo ?? null);
              return <div className="mt-2 text-sm" key={indice}><strong>{prato.nome}</strong>
                {!etapas.length && <p>Preparo pendente na ficha.</p>}
                {etapas.map(e => <p key={e.numero}>{e.numero}. {e.tipo} · {e.texto}</p>)}
              </div>;
            })}
          </section>}

          {secao.previsao && secao.resultado && (
            <div className="mt-4">
              <h3 className="text-sm font-semibold">Demanda de insumos do turno</h3>
              {secao.resultado.consolidado.length === 0 ? (
                <p className="mt-1 rounded border border-amber-500/30 bg-amber-500/10 p-2 text-sm text-amber-900 dark:text-amber-200">
                  As fichas deste turno estão sem ingredientes. Complete as receitas para gerar a demanda.
                </p>
              ) : (
                <table className="mt-1 w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                      <th className="py-1">Ingrediente</th>
                      <th className="py-1 text-right">Quantidade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {secao.resultado.consolidado.map((insumo) => (
                      <tr key={`${insumo.insumoId}-${insumo.unidade}`} className="border-b border-border">
                        <td className="py-1">{insumo.insumoNome}</td>
                        <td className="py-1 text-right">{formatarQuantidade(insumo.quantidadeBase, insumo.unidade)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {secao.comprados.length > 0 && (
            <div className="mt-4">
              <h3 className="text-sm font-semibold">Comprados de fornecedor (comprar/separar)</h3>
              <p className="mt-1 text-xs text-muted-foreground">Não passam pela cozinha: confira a entrega do fornecedor antes do serviço.</p>
              <table className="mt-1 w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="py-1">Item</th>
                    <th className="py-1">Insumo</th>
                    <th className="py-1 text-right">Comprar</th>
                    <th className="py-1 text-right">Custo estimado</th>
                  </tr>
                </thead>
                <tbody>
                  {secao.comprados.map((item) => (
                    <tr key={`${item.item}:${item.quantidade}`} className="border-b border-border">
                      <td className="py-1">{abrirItem(item,item.matrizId,secao.servico)}</td>
                      <td className="py-1 text-xs text-muted-foreground">{item.insumoNome ?? "Sem insumo"}</td>
                      <td className="py-1 text-right font-medium">{item.quantidade.toLocaleString("pt-BR")} {item.medida}</td>
                      <td className="py-1 text-right">{item.custo === null ? "Não apurado" : formatarMoeda(item.custo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <ResumoCustoImpresso secao={secao} custoPorItem={custoPorItem} compradosDisponiveis={compradosDisponiveis} />

          {secao.previsao && !secao.resultado && secao.pratos.length === 0 && secao.comprados.length === 0 && (
            <p className="mt-3 text-sm text-muted-foreground">Nenhuma preparação selecionada neste turno.</p>
          )}
        </section>
      ))}

      <footer className="mt-8 border-t pt-3 text-xs text-muted-foreground">
        Gerado pelo Vendor.ai · {new Date().toLocaleString("pt-BR")}
      </footer>
    </article>
  );
}
