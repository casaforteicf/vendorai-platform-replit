import { PratosDoDia } from "./PratosDoDia";
import ImportarCardapiosDia from "./ImportarCardapiosDia";
import { ProgramacaoMatriz } from "./ProgramacaoMatriz";
import { RefeicoesInternas } from "./RefeicoesInternas";
import { diasModelo } from "./AdicionarItem";
import "./servico-dia.css";
import CopiarFichaDia from "./CopiarFichaDia";
import { AdicionarItem } from "./AdicionarItem";
import { chaveCafe, totalCafe, numeroCafe, type RefCafe } from "./referencia-cafe";
import EditorItemCardapio, { type AlvoItem } from "./EditorItemCardapio";
import { ReceitaAberta } from "./ReceitaAberta";
import { Fragment, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { botaoClass, botaoPrimarioClass, Campo, inputClass } from "@/components/ab/AbPage";
import {
  atualizarCardapio, criarCardapio, listarCardapios, listarFichas,
  listarPrevisoesBriffing, mensagemDoErro, salvarPrevisaoBriffing,
  type AbAuth, type BriffingPrevisao, type Cardapio, type CardapioItemInput,
  type CardapioServico, type FichaTecnica,
} from "@/lib/ab/client";
import { calcularBriffing, formatarQuantidade, type ResultadoBriffing } from "@/lib/ab/briffing";
import { abFetch, formatarDataBR, formatarMoeda } from "@/lib/ab/http";

type Props = {
  auth: AbAuth;
  data: string;
  servico: CardapioServico;
  rotulo: string;
  previsto?: number | null;
  equivalentesPrevistos?: number | null;
  fechar: () => void;
  aoSalvar: () => void;
  telaCheia?: boolean;
};

type CustoServico = {
  custoIngredientes: number;
  itens: { prato: string; itemId?: string; apuracao?: "completa" | "parcial" | "pendente"; custoTotal: number; porcoes: number; origem?: "ficha" | "comprado"; unidade?: string | null }[];
  servico: string | null;
  pendenciasIngredientes: string[];
};

type CompradoDoDia = {
  matrizId: string;
  matrizItemId: string;
  item: string;
  quantidade: number;
  medida: string;
  base: number;
  insumoId: string | null;
  insumoNome: string | null;
  insumoUnidade: string | null;
  precoUnitario: number | null;
  quantidadeNoInsumo: number | null;
  custo: number | null;
  motivo: string | null;
};

type MatrizSemanal = { id: string; nome: string; servico: string; finalidadeConfirmada: boolean; status: string };
type SugestaoQuantitativa = { itens: { matrizItemId: string; item: string; grupo?: string; origem: "comprado" | "producao"; quantidade: number; base: number; medida: string; custo: number | null; motivoCusto: string | null; pendencias: string[] }[]; custoTotal: number | null; custoParcial: boolean; avisos: string[] };
type PratoDaMatriz = { id: string; item: string; tipo?: string; secao?: string; diaSemana: number | null; fichaId: string | null; comprado?: boolean; ativo?: boolean; insumoId?: string | null; quantidadePorPax?: string | number | null; porcentagem?: string | number | null; medida?: string | null };

type Linha = Omit<CardapioItemInput, "porcoesPorPax" | "percentualRateio"> & { porcoesPorPax: string; percentualRateio: string };

export function juntarPratos(atuais:Linha[], origem:Cardapio["itens"]) {
  const usados=new Set(atuais.map(i=>i.fichaId));
  const novas:Linha[]=[];
  for (const item of origem) {
    if (usados.has(item.fichaId)) continue;
    usados.add(item.fichaId);
    novas.push({ fichaId:item.fichaId, categoria:item.categoria, porcoesPorPax:item.porcoesPorPax,
      percentualRateio:item.percentualRateio ?? "", observacao:item.observacao });
  }
  return [...atuais,...novas];
}

export function prepararMenuDia(titulo: string, linhas: Linha[], incluirItens: boolean) {
    const nome = titulo.trim();
    if (!nome || nome.length > 120) return { erro: "Informe um nome de até 120 caracteres." } as const;
    if (!incluirItens) return { nome };
    if (!linhas.length) return { erro: "Adicione pelo menos um prato." } as const;
    const itens = linhas.map((linha, ordem) => ({
      ...linha, ordem, porcoesPorPax: Number(linha.porcoesPorPax),
      percentualRateio: linha.percentualRateio === "" ? null : Number(linha.percentualRateio),
    }));
    if (itens.some((item) => !Number.isFinite(item.porcoesPorPax) || item.porcoesPorPax <= 0 || item.porcoesPorPax > 20)) {
      return { erro: "Informe porções por pessoa entre 0 e 20, maiores que zero." } as const;
    }
    for (const categoria of ["proteina", "acompanhamento"] as const) {
      const grupo = itens.filter((item) => item.categoria === categoria);
      if (grupo.some(item => item.percentualRateio !== null) && (grupo.some((item) => !item.percentualRateio || item.percentualRateio < 0)
        || Math.abs(grupo.reduce((soma, item) => soma + (item.percentualRateio ?? 0), 0) - 100) > 0.01)) {
        return { erro: `Confira o rateio de ${categoria === "proteina" ? "proteínas" : "acompanhamentos"}. Deixe todos vazios ou distribua 100% entre os pratos.` } as const;
      }
    }
    return { nome, itens };
}

export function menusParaEdicao(lista: Cardapio[]) {
  lista=lista.filter(menu=>!("agendaDia" in menu && menu.agendaDia));
  const rascunhos = lista.filter(menu => !menu.ativo && !menu.itens.length
    && (menu as Cardapio & { status?: string }).status === "rascunho");
  return [...lista.filter(menu => menu.ativo), ...rascunhos];
}

export function prepararEdicaoDia(nome: string, linhas: Linha[], menuId: string, alterou: boolean, ativo: boolean) {
  if (!linhas.length && !ativo) {
    const cabecalho = prepararMenuDia(nome, [], false);
    if ("erro" in cabecalho) return cabecalho;
    return menuId ? { nome: cabecalho.nome } : { nome: cabecalho.nome, ativo: false, itens: [] };
  }
  const dados = prepararMenuDia(nome, linhas, !menuId || alterou);
  if ("erro" in dados) return dados;
  return menuId && !ativo && dados.itens?.length ? { ...dados, ativo: true } : dados;
}

function RepetirSemana({auth,matrizId,data,atualizar}:{auth:AbAuth;matrizId:string;data:string;atualizar:()=>void}){
  const origem=new Date(data+"T12:00:00Z").getUTCDay()||7;
  const [dias,selecionar]=useState<number[]>([]);
  const [aviso,informar]=useState("");
  const [ocupado,aguardar]=useState(false);
  async function aplicar(){
    aguardar(true);
    informar("");
    try{
      const r=await abFetch<{criados:number;preservados:number}>(auth,"/cardapios/matrizes/"+encodeURIComponent(matrizId)+"/repetir-semana",{
        method:"POST",body:JSON.stringify({origem,destinos:dias})
      });
      informar(r.criados+" itens incluídos · "+r.preservados+" já existentes. Itens diários já valem para toda a semana.");
      selecionar([]);
      atualizar();
    }catch(e){informar(mensagemDoErro(e));}finally{aguardar(false);}
  }
  return <details className="my-3 rounded-lg border p-3 text-sm print:hidden">
    <summary className="cursor-pointer font-semibold">Repetir o cardápio de {diasModelo[origem]}</summary>
    <p className="my-2">Escolha outros dias da semana. Cada dia terá uma cópia editável dos itens ativos. Os pratos já cadastrados serão mantidos. As edições futuras são independentes.</p>
    <fieldset disabled={ocupado} className="flex flex-wrap gap-2">
      <legend className="sr-only">Dias de destino</legend>
      {diasModelo.map((nome,d)=>d>0 && d!==origem && <label key={d} className="flex items-center gap-2 rounded border p-2">
        <input type="checkbox" checked={dias.includes(d)} onChange={()=>{informar("");selecionar(ds=>ds.includes(d)?ds.filter(x=>x!==d):[...ds,d]);}}/>{nome}
      </label>)}
    </fieldset>
    <button type="button" className={botaoPrimarioClass+" mt-3"} disabled={ocupado||!dias.length} onClick={()=>void aplicar()}>{ocupado?"Aplicando…":"Aplicar ao modelo semanal"}</button>
    <p role="status">{aviso}</p>
  </details>;
}

export default function ServicoDialog(props: Props) {
  const [aba, mudarAba] = useState("Cardápio");
  const [copia, copiar] = useState<FichaTecnica | null>(null);
  const [refsCafe,setRefsCafe]=useState<RefCafe[]>([]);
  const { auth, data, servico, rotulo, previsto, equivalentesPrevistos, fechar, aoSalvar, telaCheia = false } = props;
  const [fichas, setFichas] = useState<FichaTecnica[]>([]);
  const [importando,setImportando]=useState(false);
  const [matrizes, setMatrizes] = useState<MatrizSemanal[]>([]);
  const [matrizId, setMatrizId] = useState("");
  const [pratosMatriz, setPratosMatriz] = useState<PratoDaMatriz[] | null>(null);
  const [gruposAbertos, setGruposAbertos] = useState<Record<string, boolean>>({});
  const [edicaoMatriz, setEdicaoMatriz] = useState<AlvoItem | null>(null);
  const [sugestao, setSugestao] = useState<SugestaoQuantitativa | null>(null);
  const [erroMatriz, setErroMatriz] = useState<string | null>(null);
  const [menus, setMenus] = useState<Cardapio[]>([]);
  const [previsao, setPrevisao] = useState<BriffingPrevisao | null>(null);
  const [adultos, setAdultos] = useState("");
  const [criancas06, setCriancas06] = useState("0");
  const [criancas712, setCriancas712] = useState("0");
  const [fatoresEtarios, setFatoresEtarios] = useState({ criancas06: 0.3, criancas712: 0.5 });
  const [menuId, setMenuId] = useState("");
  const [nome, setNome] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>([]);

  const [carregouDados, setCarregouDados] = useState(false);
  const [tentativa, repetirLeitura] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const gravacao = useRef(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [comprados, setComprados] = useState<CompradoDoDia[]>([]);
  const [pendenciasComprados, setPendenciasComprados] = useState<string[]>([]);
  const [custo, setCusto] = useState<CustoServico | null>(null);
  const [erroCusto, setErroCusto] = useState<string | null>(null);
  const [versaoCusto, setVersaoCusto] = useState(0);
  const [alterouMenu, setAlterouMenu] = useState(false);

  function abrirMenu(menu?: Cardapio) {
    setMenuId(menu?.id ?? "");
    setNome(menu?.nome ?? "");
    setLinhas((menu?.itens ?? []).map((item) => ({
      fichaId: item.fichaId, categoria: item.categoria, porcoesPorPax: String(Number(item.porcoesPorPax)),
      percentualRateio: item.percentualRateio ?? "", observacao: item.observacao,
    })));
    setAlterouMenu(false);

  }

  useEffect(() => {
    let ativo = true;
    setErro(null);
    setCarregando(true);
    setCarregouDados(false);
    void Promise.all([
      listarCardapios(auth, { data, servico, incluirInativos: true }).then(menusParaEdicao),
      listarPrevisoesBriffing(auth, { data, servico }),
      listarFichas(auth),
    ]).then(([cardapios, previsoes, receitas]) => {
      if (!ativo) return;
      setMenus(cardapios);
      setFichas(receitas);
      setPrevisao(previsoes[0] ?? null);
      if (previsoes[0]) {
        const atual = previsoes[0];
        const possuiFaixas = atual.adultosPrevistos != null && atual.criancas06Previstas != null && atual.criancas712Previstas != null;
        setAdultos(possuiFaixas ? String(atual.adultosPrevistos) : "");
        setCriancas06(String(possuiFaixas ? atual.criancas06Previstas : 0));
        setCriancas712(String(possuiFaixas ? atual.criancas712Previstas : 0));
      } else if (previsto != null) {
        setAdultos("");
        setCriancas06("0");
        setCriancas712("0");
      }
      abrirMenu(cardapios[0]);
      setCarregouDados(true);
    }).catch((falha) => { if (ativo) setErro(mensagemDoErro(falha)); }).finally(() => {
      if (ativo) setCarregando(false);
    });
    return () => { ativo = false; };
  }, [auth, data, servico, tentativa]);

  useEffect(() => {
    let ativo = true;
    void abFetch<{ parametros: { valores: Record<string, unknown>; porServico: Record<string, Record<string, unknown>> } }>(auth, "/configuracoes")
      .then(({ parametros }) => {
        if (!ativo) return;
        const porServico = parametros.porServico?.[servico] ?? {};
        const percentual06 = Number(porServico["demanda.equivalencia_infantil_0_6"] ?? parametros.valores?.["demanda.equivalencia_infantil_0_6"] ?? 30);
        const percentual712 = Number(porServico["demanda.equivalencia_infantil_7_12"] ?? parametros.valores?.["demanda.equivalencia_infantil_7_12"] ?? 50);
        setFatoresEtarios({ criancas06: Number.isFinite(percentual06) ? percentual06 / 100 : 0.3, criancas712: Number.isFinite(percentual712) ? percentual712 / 100 : 0.5 });
      }).catch(() => undefined);
    return () => { ativo = false; };
  }, [auth, servico]);

  useEffect(() => {
    let ativo = true;
    setCusto(null);
    setErroCusto(null);
    const params = new URLSearchParams({ dataInicio: data, servico });
    void abFetch<CustoServico>(auth, `/financeiro/projetado?${params}`).then((resposta) => {
      if (!ativo) return;
      if (resposta.servico !== servico || !Array.isArray(resposta.pendenciasIngredientes)) {
        setErroCusto("A API ainda não retornou o custo separado por serviço.");
        return;
      }
      setCusto(resposta);
    }).catch((falha) => { if (ativo) setErroCusto(mensagemDoErro(falha)); });
    return () => { ativo = false; };
  }, [auth, data, servico, versaoCusto, tentativa]);

  useEffect(() => {
    let ativo = true;
    const params = new URLSearchParams({ data, servico });
    void abFetch<{ itens: CompradoDoDia[]; pendencias: string[] }>(auth, `/comprados?${params}`)
      .then((resposta) => {
        if (!ativo) return;
        setComprados(resposta.itens ?? []);
        setPendenciasComprados(resposta.pendencias ?? []);
      })
      .catch(() => {
        if (!ativo) return;
        setComprados([]);
        setPendenciasComprados([]);
      });
    return () => { ativo = false; };
  }, [auth, data, servico, versaoCusto, tentativa]);

  useEffect(() => {
    let ativo = true;
    setRefsCafe([]);
    void abFetch<{ matrizes: MatrizSemanal[]; referenciaCafe?: RefCafe[] }>(auth, "/cardapios/matrizes"+(servico==="cafe_manha"?"?referencia=cafe_manha":""))
      .then(({ matrizes: lista, referenciaCafe }) => {
        if (!ativo) return;
        setRefsCafe(referenciaCafe ?? []);
        const confirmadas = lista.filter((matriz) => matriz.servico === servico && matriz.finalidadeConfirmada && matriz.status === "confirmada");
        setMatrizes(confirmadas);
        setMatrizId(confirmadas[0]?.id ?? "");
      })
      .catch((falha) => { if (ativo) setErroMatriz(mensagemDoErro(falha)); });
    return () => { ativo = false; };
  }, [auth, servico]);

  useEffect(() => {
    if (!matrizId) return;
    let ativo = true;
    setErroMatriz(null);
    setPratosMatriz(null);
    setSugestao(null);
    const diaSemana = new Date(`${data}T12:00:00Z`).getUTCDay() || 7;
    const rota = `/cardapios/matrizes/${encodeURIComponent(matrizId)}`;
    void Promise.all([abFetch<{ itens: PratoDaMatriz[] }>(auth, rota), abFetch<SugestaoQuantitativa>(auth, `${rota}/quantitativo?data=${encodeURIComponent(data)}`)])
      .then(([{ itens }, quantitativo]) => {
        if (ativo) setSugestao(quantitativo);
        if (ativo) setPratosMatriz(itens.filter((item) => item.ativo !== false && (item.diaSemana === null || item.diaSemana === diaSemana)));
      })
      .catch((falha) => { if (ativo) setErroMatriz(mensagemDoErro(falha)); });
    return () => { ativo = false; };
  }, [auth, data, matrizId, versaoCusto, tentativa]);

  async function usarCardapioSemanal() {
    if (salvando || menus.some(menu => menu.ativo) || !matrizId || !pratosMatriz?.some((item) => item.fichaId)) return;
    await salvar(async () => {
      const resposta = await abFetch<{ criados: number }>(auth, `/cardapios/matrizes/${encodeURIComponent(matrizId)}/gerar-periodo`, {
        method: "POST",
        body: JSON.stringify({ dataInicio: data, dataFim: data, sobrescrever: false }),
      });
      const cardapios = await listarCardapios(auth, { data, servico, incluirInativos: true }).then(menusParaEdicao);
      setMenus(cardapios);
      abrirMenu(cardapios[0]);
      if (!cardapios.some(menu => menu.ativo)) {
        throw new Error("O modelo não gerou um cardápio ativo para esta data. Confira os vínculos da matriz.");
      }
      return resposta.criados ? "Cardápio semanal aplicado à data." : "Cardápio da data carregado.";
    });
  }

  const usaOcupacao = previsao && "origemOcupacao" in previsao && previsao.origemOcupacao===true;
  const adultosNum = Number(adultos);
  const criancas06Num = Number(criancas06);
  const criancas712Num = Number(criancas712);
  const total = adultosNum + criancas06Num + criancas712Num;
  const base = adultosNum + criancas06Num * fatoresEtarios.criancas06 + criancas712Num * fatoresEtarios.criancas712;
  const pessoasValidas = [adultos, criancas06, criancas712].every(valor => valor.trim() !== "" && Number.isInteger(Number(valor)) && Number(valor) >= 0 && Number(valor) <= 100_000)
    && Number.isInteger(total) && total >= 0 && total <= 100_000 && Number.isFinite(base) && base >= 0 && base <= total;
  const menuAtivo = menus.some(menu => menu.id === menuId && menu.ativo);
  const rascunho = !menuAtivo && !linhas.length;
  const outroMenuAlterado = alterouMenu || nome !== (menus.find((menu) => menu.id === menuId)?.nome ?? "");
  const pessoasSalvas = previsao?.ocupacao ?? previsto ?? null;
  const equivalentesSalvos = previsao?.adultosEquivalentes ?? equivalentesPrevistos ?? null;
  const baseSalva = equivalentesSalvos == null ? null : Number(equivalentesSalvos);
  const baseBriefing = usaOcupacao ? baseSalva ?? pessoasSalvas : pessoasValidas ? base : baseSalva !== null && Number.isFinite(baseSalva) && baseSalva >= 0 ? baseSalva : null;
  const precisaClassificarFaixas = pessoasSalvas !== null && (
    previsao?.adultosPrevistos == null || previsao.criancas06Previstas == null || previsao.criancas712Previstas == null
  );
  const previsaoAlterada = !usaOcupacao && pessoasValidas && (total !== (previsao?.ocupacao ?? -1)
    || adultos !== String(previsao?.adultosPrevistos ?? previsao?.ocupacao ?? "")
    || criancas06 !== String(previsao?.criancas06Previstas ?? 0)
    || criancas712 !== String(previsao?.criancas712Previstas ?? 0));
  const rotulosGrupo: Record<string, string> = { proteina: "Proteínas", frios_embutidos: "Frios e embutidos", sobremesas: "Doces e sobremesas", cereais: "Cereais e grãos", leguminosas: "Feijões e leguminosas", massas: "Massas e massas recheadas", raizes_tuberculos: "Raízes e tubérculos", hortalicas: "Legumes e hortaliças", folhas: "Folhas e verduras", frutas: "Frutas", laticinios_ovos: "Laticínios e ovos", acompanhamento: "Acompanhamentos", salada: "Saladas", refeitorio_proteina: "Proteínas", refeitorio_acompanhamento: "Acompanhamentos", refeitorio_salada: "Saladas" };
  const modelosPorId = new Map((pratosMatriz ?? []).map(item => [item.id, item]));
  const porTipo = new Map<string, { chave: string; rotulo: string; itens: SugestaoQuantitativa["itens"] }>();
  for (const item of sugestao?.itens ?? []) {
    const modelo = modelosPorId.get(item.matrizItemId);
    const tipo = modelo?.tipo?.trim();
    const secao = modelo?.secao ?? "";
    const rotulo = secao === "saladas" ? "Saladas" : secao === "churrasco" ? "Churrasco" : tipo && !/^posi[cç][aã]o\s*\d+$/i.test(tipo) ? tipo : rotulosGrupo[item.grupo ?? ""] ?? "Outros itens";
    const chave = `${secao}|${rotulo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()}`;
    const grupo = porTipo.get(chave) ?? { chave, rotulo, itens: [] };
    grupo.itens.push(item);
    porTipo.set(chave, grupo);
  }
  const gruposMatriz = Array.from(porTipo.values());
  const parametroCafe = (id:string) => refsCafe.find(r=>chaveCafe(r.nome)===chaveCafe(modelosPorId.get(id)?.item ?? ""));

  const porFicha = new Map(fichas.map((ficha) => [ficha.id, ficha]));
  let briefing: ResultadoBriffing | null = null;
  let erroBriefing: string | null = null;
  const faltantes = linhas.filter((linha) => !porFicha.get(linha.fichaId)?.insumos.length);
  if (baseBriefing !== null && linhas.length) {
    try {
      briefing = calcularBriffing(baseBriefing, { data, pratos: linhas.flatMap((linha) => {
        const ficha = porFicha.get(linha.fichaId);
        if (!ficha?.insumos.length) return [];
        return [{
          id: ficha.id, nome: ficha.nome, porcoesPorPax: Number(linha.porcoesPorPax) * (linha.categoria === "proteina" || linha.categoria === "acompanhamento" ? (linha.percentualRateio === "" ? 1 : Number(linha.percentualRateio) / 100) : 1),
          ficha: ficha.insumos.map((item) => ({
            insumoId: item.insumoId ?? `nome:${item.insumoNome.trim().toLowerCase()}`,
            insumoNome: item.insumoNome, unidadeBase: item.unidadeBase,
            gramaturaPorPorcao: Number(item.quantidadePorPorcao),
            fatorCorrecao: Number(item.fatorCorrecao),
          })),
        }];
      }) });
    } catch (falha) {
      erroBriefing = mensagemDoErro(falha);
    }
  }

  async function salvarPessoas() {
    if (!pessoasValidas || salvando) return;
    await salvar(async () => {
      const gravada = await salvarPrevisaoBriffing(auth, {
        data, servico, ocupacao: total, adultosEquivalentes: base,
        adultosPrevistos: adultosNum, criancas06Previstas: criancas06Num, criancas712Previstas: criancas712Num,
        evento: previsao?.evento ?? null, observacoes: previsao?.observacoes ?? null,
      });
      setPrevisao(gravada);
      setAdultos(String(gravada.adultosPrevistos ?? adultosNum));
      setCriancas06(String(gravada.criancas06Previstas ?? criancas06Num));
      setCriancas712(String(gravada.criancas712Previstas ?? criancas712Num));
      return "Previsão do serviço salva.";
    });
  }

  async function salvarMenu() {
    if (!nome.trim() || salvando || (!linhas.length && menuAtivo)) return;
    const dados = prepararEdicaoDia(nome, linhas, menuId, alterouMenu, menuAtivo);
    if ("erro" in dados) {
      setErro(dados.erro ?? "Confira os dados do cardápio.");
      return;
    }
    await salvar(async () => {
      if (!menuId && !("itens" in dados && dados.itens)) throw new Error("Adicione pelo menos um prato.");
      const gravado = menuId
        ? await atualizarCardapio(auth, menuId, dados)
        : await criarCardapio(auth, { data, servico, ...dados, itens: ("itens" in dados && dados.itens) || [] });
      setMenus((atuais) => atuais.some((item) => item.id === gravado.id)
        ? atuais.map((item) => item.id === gravado.id ? gravado : item) : [...atuais, gravado]);
      abrirMenu(gravado);
      if (!gravado.ativo) return `Rascunho “${gravado.nome}” salvo. Adicione pratos quando quiser.`;
      return `Cardápio de ${formatarDataBR(data)} salvo.`;
    });
  }

  async function salvar(acao: () => Promise<string>) {
    if (gravacao.current) return;
    gravacao.current = true;
    setErro(null);
    setAviso(null);
    setSalvando(true);
    try {
      setAviso(await acao());
      setVersaoCusto((atual) => atual + 1);
      aoSalvar();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      gravacao.current = false;
      setSalvando(false);
    }
  }


  const [programacaoPendente,protegerPrograma]=useState(false);
  const pendente = outroMenuAlterado || previsaoAlterada || programacaoPendente;
  useEffect(() => {
    if (!pendente && !salvando) return;
    const proteger = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", proteger);
    return () => window.removeEventListener("beforeunload", proteger);
  }, [pendente, salvando]);
  function voltar() {
    if (!salvando && (!pendente || window.confirm("Descartar alterações ainda não salvas?"))) fechar();
  }
  const parcial = custo?.pendenciasIngredientes.length || custo?.itens.some(i => i.apuracao === "parcial" || i.apuracao === "pendente");
  const estimativa = custo?.itens.length && !pendente && menuAtivo && (custo.custoIngredientes > 0 || !parcial)
    ? custo.custoIngredientes : null;
  const imprimir = "/hotelaria/restaurante/briffing/imprimir?" + new URLSearchParams({data, sel: data + ":" + servico});
  return (
    <Dialog open onOpenChange={aberto => { if (!aberto) voltar(); }}>
      <DialogContent data-servico-dia="" className={telaCheia ? "inset-0 !left-0 !top-0 !bottom-0 !right-0 !h-dvh !max-h-dvh !w-screen !max-w-none !translate-x-0 !translate-y-0 !rounded-none !flex !flex-col overflow-y-auto p-4 sm:p-6 print:hidden" : "sm:max-w-5xl print:hidden"}>
        {importando && <ImportarCardapiosDia auth={auth} data={data} servico={servico}
          servicos={[{chave:servico,rotulo,base:0}]}
          fechado={()=>setImportando(false)} salvo={()=>{setImportando(false);aoSalvar();fechar();}}/>}
        {edicaoMatriz && <EditorItemCardapio auth={auth} alvo={{...edicaoMatriz, previsao:{servico:rotulo+" · "+formatarDataBR(data), base:baseBriefing}}} fechar={() => setEdicaoMatriz(null)}
          salvo={excluido => {
            setEdicaoMatriz(null);
            setVersaoCusto(v => v + 1);
            setAviso(excluido ? "Item excluído do modelo semanal." : "Item salvo no modelo semanal.");
            void listarFichas(auth).then(setFichas).catch(e => setErro(mensagemDoErro(e)));
            aoSalvar();
          }}/>}

        {copia && <CopiarFichaDia auth={auth} ficha={copia} data={data} fechar={() => copiar(null)}
          aplicar={nova => {
            setFichas(atuais => [...atuais, nova]);
            setLinhas(atuais => atuais.map(item => item.fichaId === copia.id ? {...item, fichaId:nova.id} : item));
            setAlterouMenu(true);
            copiar(null);
            mudarAba("Cardápio");
            setAviso("Ficha criada no catálogo. Salve o cardápio para usar a cópia nesta data.");
          }}/>}
        <div className="sd-shell">
          <header>
            <button type="button" onClick={voltar}><ArrowLeft size={16}/> Eventos do dia</button>
            <DialogDescription>{formatarDataBR(data)} · {rotulo}</DialogDescription>
            <DialogTitle>{nome || rotulo}</DialogTitle>
            {carregouDados && <div className="sd-stats">
              <div>Pessoas<b>{pessoasSalvas ?? "—"}</b></div>
              <div>Adultos equivalentes<b>{baseBriefing == null ? "—" : Number(baseBriefing).toLocaleString("pt-BR")}</b></div>
              <div>Custo {parcial ? "parcial" : "estimado"}<b>{estimativa == null ? "—" : formatarMoeda(estimativa)}</b></div>
              <div>Por pessoa<b>{!parcial && estimativa != null && pessoasSalvas && pessoasSalvas > 0 ? formatarMoeda(estimativa / pessoasSalvas) : "—"}</b></div>
            </div>}
          </header>
        {carregando ? <p role="status">Carregando serviço…</p> : null}
        {erro ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{erro}</p> : null}
        {erro && !carregouDados && !carregando && (
          <button type="button" className={botaoClass} onClick={() => repetirLeitura(n => n + 1)}>
            Tentar novamente
          </button>
        )}
        {aviso ? <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{aviso}</p> : null}
        {carregouDados ? (

          <>
            <nav aria-label="Seções do serviço">
              {["Cardápio","Insumos","Custos","Briefing","Modelo semanal"].map(t =>
                <button key={t} aria-pressed={aba===t} onClick={()=>{if(t===aba||!programacaoPendente||window.confirm("Descartar a programação não salva?"))mudarAba(t);}}>{t}</button>)}
            </nav>
            <div className="sd-body" key={aba}>
            {aba === "Cardápio" && <>
              <div className="sd-row">
                <h2>{linhas.length} {linhas.length===1?"prato":"pratos"}</h2>
                <button type="button" className={botaoClass} disabled={salvando||pendente} onClick={()=>setImportando(true)}>Importar cardápio</button>
                {menuId && <button type="button" className={botaoClass} disabled={salvando}
                  onClick={() => { if ((!outroMenuAlterado) || window.confirm("Descartar alterações do cardápio desta data?")) abrirMenu(); }}>
                  + Novo cardápio
                </button>}

              </div>
              <details open={!menuId}>
                <summary>Escolher ou renomear cardápio</summary>
                <div className="sd-fields">
                {menus.length > 0 && <Campo label="Cardápio do serviço">
                  <select className={inputClass} value={menuId} disabled={salvando} onChange={(e) => { if ((!outroMenuAlterado) || window.confirm("Descartar alterações do cardápio desta data?")) abrirMenu(menus.find((menu) => menu.id === e.target.value)); }}>
                    <option value="">Novo cardápio</option>
                    {menus.map((menu) => <option key={menu.id} value={menu.id}>{menu.nome}{menu.ativo ? "" : " · Rascunho"}</option>)}
                  </select>
                </Campo>}
                <Campo label="Nome do cardápio"><input className={inputClass} maxLength={120} placeholder="Ex. Mexicano" value={nome} disabled={salvando} onChange={(e) => setNome(e.target.value)} /></Campo>

                </div>
              </details>
                {rascunho && <p className="text-sm">Salve apenas o nome agora. O cardápio só entra na operação quando você adicionar e salvar o primeiro prato.</p>}
                {!linhas.length && menuAtivo && <p role="alert">Mantenha pelo menos um prato no cardápio ativo.</p>}
                <PratosDoDia key={JSON.stringify([auth.tenantId,data,servico,menuId])} auth={auth} data={data} servico={servico}
                    fichas={fichas} ids={linhas.map(i=>i.fichaId)} ocupado={salvando || linhas.length>=200}
                    incluir={f=>{
                      setFichas(lista=>lista.some(x=>x.id===f.id)?lista:[...lista,f]);
                      setLinhas(lista=>lista.some(i=>i.fichaId===f.id)?lista:[...lista,{fichaId:f.id,porcoesPorPax:"1",percentualRateio:"",categoria:"outro"}]);
                      setAlterouMenu(true); setErro(null); setAviso(null);
                    }}
                    copiar={origem=>{
                      const juntas=juntarPratos(linhas,origem.itens);
                      if(juntas.length>200){setErro("A cópia ultrapassa 200 pratos. Adicione os pratos individualmente.");return;}
                      if(!nome.trim()) setNome(origem.nome);
                      setLinhas(juntas); setAlterouMenu(true); setErro(null); setAviso(null);
                    }}/>
                <ul className="divide-y">
                  {linhas.map((linha) => {
                    const fichaNome = porFicha.get(linha.fichaId)?.nome ?? menus.find((menu) => menu.id === menuId)?.itens.find((item) => item.fichaId === linha.fichaId)?.fichaNome ?? "Ficha indisponível";
                    const itemSalvo = menus.find((menu) => menu.id === menuId)?.itens.find((item) => item.fichaId === linha.fichaId);
                    const custoItem = itemSalvo ? custo?.itens.find((item) => item.origem === "ficha" && item.itemId === itemSalvo.id) : undefined;
                    return (

                      <li key={linha.fichaId} className="sd-dish">
                        <div className="min-w-0 text-sm"><ReceitaAberta key={auth.tenantId+linha.fichaId} auth={auth} id={linha.fichaId} nome={fichaNome}/><span className="block text-xs text-muted-foreground">
                          {previsaoAlterada || outroMenuAlterado ? "Custo atualizado após salvar" : custoItem?.apuracao && custoItem.apuracao !== "pendente"
                            ? `${formatarMoeda(custoItem.custoTotal)}${custoItem.apuracao === "parcial" ? " · parcial" : ""}` : "Custo não apurado"}
                        </span></div>

                        <div className="sd-fields">
                          <Campo label="Porções por pessoa">
                        <input aria-label={`Porções por pessoa de ${fichaNome}`} title="Porções por pessoa" type="number" min="0.001" max="20" step="0.001" className={inputClass} value={linha.porcoesPorPax} disabled={salvando} onChange={(e) => {
                          setAlterouMenu(true);
                          setLinhas((atuais) => atuais.map((item) => item.fichaId === linha.fichaId ? { ...item, porcoesPorPax: e.target.value } : item));
                        }} />

                          </Campo>
                          <Campo label={`Categoria de ${fichaNome}`} className="flex-1">
                            <select value={linha.categoria ?? "outro"} disabled={salvando} className={inputClass} onChange={(e) => {
                              const categoria = e.target.value as Linha["categoria"];
                              setAlterouMenu(true);
                              setLinhas((atuais) => atuais.map((item) => item.fichaId === linha.fichaId ? { ...item, categoria, percentualRateio: "" } : item));
                            }}><option value="outro">Outro / não classificado</option><option value="proteina">Proteína</option><option value="cereal">Cereal</option><option value="verdura">Verdura</option><option value="fruta">Fruta</option><option value="salada">Salada</option><option value="guarnicao">Guarnição</option><option value="acompanhamento">Acompanhamento</option></select>
                          </Campo>
                          {linha.categoria === "proteina" || linha.categoria === "acompanhamento" ? <Campo label="Rateio (%)" >
                            <input type="number" min="0.01" max="100" step="0.01" className={inputClass} value={linha.percentualRateio} disabled={salvando} onChange={(e) => {
                              setAlterouMenu(true);
                              setLinhas((atuais) => atuais.map((item) => item.fichaId === linha.fichaId ? { ...item, percentualRateio: e.target.value } : item));
                            }} />
                          </Campo> : null}

                        </div>
                        <div className="sd-row">
                          <button type="button" disabled={salvando || !porFicha.has(linha.fichaId)}
                            onClick={() => copiar(porFicha.get(linha.fichaId)!)}>Editar insumos em cópia</button>
                        <button type="button" aria-label={`Retirar ${fichaNome} do cardápio`} className={botaoClass} disabled={salvando} onClick={() => {
                          setAlterouMenu(true);
                          setLinhas((atuais) => atuais.filter((item) => item.fichaId !== linha.fichaId));
                        }}>Retirar</button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {linhas.length > 0 && <p className="text-xs text-muted-foreground">O rateio é opcional. Para usar porções por pessoa, deixe os percentuais da categoria em branco.</p>}

            </>}
            {aba === "Modelo semanal" && <>
              <RefeicoesInternas key={data} auth={auth} data={data} atualizar={()=>{setVersaoCusto(v=>v+1);aoSalvar();}}/>
              {!matrizes.length && !erroMatriz && <p>Nenhum modelo disponível para este serviço.</p>}
                {erroMatriz ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{erroMatriz}</p> : null}
                {matrizes.length ? (
                  <details open className="rounded-lg border p-3">
                    <summary className="cursor-pointer font-medium">Modelo semanal · alterações afetam outras datas</summary>
                    <div className="mt-2 space-y-2">
                      <Campo label="Modelo confirmado">
                        <select className={inputClass} value={matrizId} disabled={salvando||programacaoPendente} onChange={(e) => { setPratosMatriz(null); setEdicaoMatriz(null); setMatrizId(e.target.value); }}>
                          {matrizes.map((matriz) => <option key={matriz.id} value={matriz.id}>{matriz.nome}</option>)}
                        </select>
                      </Campo>
                      {matrizId && <ProgramacaoMatriz pendencia={protegerPrograma} key={matrizId+data} auth={auth} matrizId={matrizId} servico={servico} data={data} atualizar={()=>{setVersaoCusto(v=>v+1);aoSalvar();}}/>}
                      {matrizId && !salvando && <RepetirSemana key={matrizId+data} auth={auth} matrizId={matrizId} data={data} atualizar={()=>{setVersaoCusto(v=>v+1);aoSalvar();}}/>}
                      {matrizId && <AdicionarItem auth={auth} data={data} servico={servico} matrizId={matrizId} disabled={salvando}
                        modelo={matrizes.find(m=>m.id===matrizId)?.nome ?? rotulo}
                        abrir={item=>{setEdicaoMatriz(item); setVersaoCusto(v=>v+1); aoSalvar();}}/>}
                      {sugestao ? (
                        <div className="overflow-x-auto">
                          <p className="mb-2 text-sm text-muted-foreground">Abra o grupo e toque no nome do item para definir a compra ou a receita.</p>
                          {gruposMatriz.map(({ chave, rotulo, itens }) => {
                            const aberto = gruposAbertos[chave] === true;
                            const pendentes = itens.filter(item => item.pendencias.length > 0 || item.custo == null || !!item.motivoCusto).length;
                            const apurados = itens.filter(item => item.custo != null);
                            const subtotal = apurados.reduce((total, item) => total + (item.custo ?? 0), 0);
                            return <section key={chave} className="mb-2 rounded-lg border">
                              <button type="button" className="flex w-full flex-wrap items-center gap-2 bg-muted/40 px-3 py-3 text-left" aria-expanded={aberto} onClick={() => {
                                setGruposAbertos(atual => ({ ...atual, [chave]: !aberto }));
                              }}>
                                <ChevronRight aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${aberto ? "rotate-90" : ""}`} />
                                <span className="font-semibold">{rotulo}</span>
                                <span className="text-xs text-muted-foreground">{itens.length} {itens.length === 1 ? "item" : "itens"}</span>
                                {pendentes ? <span className="text-xs text-amber-700 dark:text-amber-300">{pendentes} a conferir</span> : null}
                                <span className="ml-auto text-sm font-medium">{apurados.length ? `${pendentes > 0 ? "Parcial: " : ""}${formatarMoeda(subtotal)}` : "Não apurado"}</span>
                              </button>
                              {aberto ? <div className="overflow-x-auto px-2">
                                <table className="w-full text-sm">
                                  <thead><tr className="border-b text-left text-xs">
                                    <th className="py-2 pr-3">Preparação</th><th className="px-2">Origem</th><th className="px-2 text-right">Quantidade</th><th className="px-2 text-right">Custo estimado</th>
                                  </tr></thead>
                                  <tbody>{itens.map(item => <Fragment key={item.matrizItemId}>
                                    <tr className="border-b">
                                      <td className="py-2 pr-3"><button type="button" className="text-left text-primary underline" disabled={salvando}
                                        onClick={() => setEdicaoMatriz({matrizId, matrizItemId:item.matrizItemId, item:item.item, referencia:parametroCafe(item.matrizItemId)})}>{item.item}</button>
                                        {item.motivoCusto && <p className="text-xs text-muted-foreground">{item.motivoCusto}</p>}</td>
                                      <td className="px-2">{item.origem === "comprado" ? "Comprado / direto" : "Produção própria"}</td>
                                    <td className="px-2 text-right">{item.pendencias.length ? (() => {
                                      const ref=parametroCafe(item.matrizItemId);
                                      return ref?.fator!=null && baseBriefing!=null ? <span className="text-sm font-medium">{numeroCafe(totalCafe(ref.fator,ref.unidade,baseBriefing))} {ref.unidade}<small className="block">Referência · não salva</small></span> : "A conferir";
                                    })() : `${item.quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${item.medida}`}</td>
                                      <td className="px-2 text-right">{item.custo != null ? formatarMoeda(item.custo) : "Não apurado"}</td>
                                    </tr>
                                  </Fragment>)}</tbody>
                                </table>
                              </div> : null}
                            </section>;
                          })}
                          <div className="flex justify-between gap-2 border-t py-3 text-sm font-semibold"><span>{sugestao.custoParcial ? "Subtotal apurado (parcial)" : "Custo total sugerido"}</span><span>{sugestao.custoTotal != null ? formatarMoeda(sugestao.custoTotal) : "Não apurado"}</span></div>
                          {sugestao.avisos.map((aviso) => <p className="text-xs text-muted-foreground" key={aviso}>{aviso}</p>)}
                        </div>
                      ) : <p className="text-sm text-muted-foreground">{erroMatriz ? "Prévia indisponível." : "Carregando quantitativo…"}</p>}
                      {!menus.some(menu => menu.ativo) ? <button type="button" className={botaoPrimarioClass}
                        disabled={salvando || outroMenuAlterado || !pratosMatriz?.some((prato) => prato.fichaId)} onClick={() => void usarCardapioSemanal()}>
                        Usar cardápio semanal nesta data
                      </button> : null}
                      {pratosMatriz?.some((prato) => !prato.fichaId && !prato.comprado) ? <p className="text-sm text-muted-foreground">Pratos de produção sem ficha aparecem na prévia. Vincule as fichas na matriz para incluí-los no briefing e no custo.</p> : null}
                      {pratosMatriz?.some((prato) => prato.comprado) ? <p className="text-sm text-muted-foreground">Itens marcados como comprados de fornecedor não exigem ficha e ficam fora do briefing de produção.</p> : null}
                      <a href={`/hotelaria/restaurante/cardapios-matriz?${new URLSearchParams({ matriz: matrizId, data })}`} className="inline-block text-sm font-medium text-primary underline">Editar modelo semanal</a>
                    </div>
                  </details>
                ) : null}

            </>}
            {(aba === "Briefing" || (!usaOcupacao && aba === "Cardápio")) && <>
              <section className="rounded-xl border p-4">
                {usaOcupacao ? <div><strong>{pessoasSalvas} pessoas · ocupação do dia</strong>
                  <p>{baseSalva?.toLocaleString("pt-BR") ?? "—"} adultos equivalentes</p>
                  <a className="underline" href="/hotelaria/restaurante/ocupacao">Revisar ocupação</a></div> : <><h2 className="font-semibold">Previsão do serviço</h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Campo label="Adultos (13 anos ou mais)"><input type="number" min="0" max="100000" step="1" className={inputClass} value={adultos} disabled={salvando} onChange={(e) => setAdultos(e.target.value)} /></Campo>
                  <Campo label="Crianças de 0 a 6 anos"><input type="number" min="0" max="100000" step="1" className={inputClass} value={criancas06} disabled={salvando} onChange={(e) => setCriancas06(e.target.value)} /></Campo>
                  <Campo label="Crianças de 7 a 12 anos"><input type="number" min="0" max="100000" step="1" className={inputClass} value={criancas712} disabled={salvando} onChange={(e) => setCriancas712(e.target.value)} /></Campo>
                  <div className="rounded-md bg-muted/50 p-3 text-sm"><p><strong>{pessoasValidas ? total : pessoasSalvas ?? "—"}</strong> pessoas previstas</p><p className="text-muted-foreground">Base de produção: {baseBriefing?.toLocaleString("pt-BR", { maximumFractionDigits: 3 }) ?? "—"} adultos equivalentes</p><p className="text-xs text-muted-foreground">Consumo infantil configurado: 0–6 anos {Math.round(fatoresEtarios.criancas06 * 100)}% · 7–12 anos {Math.round(fatoresEtarios.criancas712 * 100)}%.</p></div>
                </div>
                {precisaClassificarFaixas ? <p className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm">A previsão disponível tem {pessoasSalvas} pessoas. Preencha as faixas etárias para atualizar a composição e recalcular a base.</p> : null}
                <button type="button" className={`mt-3 ${botaoPrimarioClass}`} disabled={!pessoasValidas || salvando || !previsaoAlterada} onClick={() => void salvarPessoas()}>Salvar previsão do serviço</button>
              </>}
              </section>

            </>}
            {aba === "Briefing" && <>
                {refsCafe.length>0 && <details><summary className="cursor-pointer text-sm">Simular outro público para o café</summary><PainelCafe key={data} itens={refsCafe} baseDia={baseBriefing} /></details>}

              <h2>Produção por prato</h2>
              {!linhas.length && <p>Adicione pratos ao cardápio para calcular a produção.</p>}
                {linhas.length ? <ul className="mt-2 divide-y">
                  {linhas.map((linha) => {
                    const ficha = porFicha.get(linha.fichaId);
                    const item = menus.find((menu) => menu.id === menuId)?.itens.find((prato) => prato.fichaId === linha.fichaId);
                    const custoItem = custo?.itens.find((prato) => prato.origem === "ficha" && prato.itemId === item?.id);
                    const nomePrato = ficha?.nome ?? item?.fichaNome ?? "Ficha indisponível";
                    const rateio = (linha.categoria === "proteina" || linha.categoria === "acompanhamento") && linha.percentualRateio !== "" ? Number(linha.percentualRateio) / 100 : 1;
                    const quantidade = baseBriefing === null ? null : baseBriefing * Number(linha.porcoesPorPax) * rateio;
                    return <li key={linha.fichaId} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                      <span>{nomePrato}{quantidade !== null && Number.isFinite(quantidade) && quantidade >= 0 ? ` · ${quantidade.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} porções` : ""}</span>
                      <span>{!previsaoAlterada && !outroMenuAlterado && custoItem?.apuracao && custoItem.apuracao !== "pendente"
                        ? `${formatarMoeda(custoItem.custoTotal)}${custoItem.apuracao === "parcial" ? " · parcial" : ""}`
                        : "Custo não apurado"}</span>
                    </li>;
                  })}
                </ul> : null}

              <p>A impressão usa os dados salvos do serviço.</p>
            </>}
            {aba === "Insumos" && <>
              {linhas.map(({fichaId}) => {
                const ficha = porFicha.get(fichaId);
                return ficha && <div className="sd-row" key={fichaId}>
                  <ReceitaAberta auth={auth} id={fichaId} nome={ficha.nome}/>
                  <button disabled={salvando} onClick={() => copiar(ficha)}>Editar insumos em cópia</button>
                </div>;
              })}
              <section className="rounded-xl border p-4">
                <h2 className="font-semibold">Insumos das fichas da data</h2>
                {baseBriefing !== null ? <p className="mt-1 text-sm text-muted-foreground">
                  Base de produção: {baseBriefing.toLocaleString("pt-BR")} adultos equivalentes{pessoasValidas ? "" : " · previsão disponível"}.
                </p> : <p className="mt-1 text-sm">A base de produção está pendente. Confira a previsão do serviço.</p>}
                {faltantes.length ? <p className="mt-1 text-sm text-amber-800 dark:text-amber-200">{faltantes.length} prato(s) com ficha ou ingredientes pendentes.</p> : null}
                {erroBriefing ? <p role="alert" className="mt-1 text-sm">{erroBriefing}</p> : null}
                {briefing?.consolidado.length ? <dl className="mt-2 divide-y">
                  {briefing.consolidado.map((insumo) => (
                    <div key={`${insumo.insumoId}:${insumo.unidade}`} className="flex justify-between gap-2 py-1.5 text-sm">
                      <dt>{insumo.insumoNome}</dt><dd className="shrink-0">{formatarQuantidade(insumo.quantidadeBase, insumo.unidade)}</dd>
                    </div>
                  ))}
                </dl> : <p className="mt-2 text-sm text-muted-foreground">Sem insumos calculados para este cardápio.</p>}
              </section>

            </>}
            {aba === "Custos" && <>
              <section className="rounded-xl border p-4">
                <h2 className="font-semibold">Custo {parcial ? "parcial" : "estimado"} do serviço salvo</h2>
                <p className="mt-2 text-2xl font-semibold">{custo?.itens.length && (custo.custoIngredientes > 0 || custo.pendenciasIngredientes.length === 0) ? formatarMoeda(custo.custoIngredientes) : "Não apurado"}</p>
                <p className="text-sm text-muted-foreground">Ingredientes das fichas + itens comprados desta refeição.</p>
                {custo?.itens.length && !parcial && custo.custoIngredientes > 0 && previsao && previsao.ocupacao > 0 ? (
                  <p className="mt-1 text-sm">{formatarMoeda(custo.custoIngredientes / previsao.ocupacao)} por pessoa · estimativa</p>
                ) : null}
                {previsaoAlterada || outroMenuAlterado ? <p className="mt-2 text-sm text-muted-foreground">O custo considera os dados salvos. Salve para recalcular.</p> : null}
                {erroCusto ? <p role="alert" className="mt-2 text-sm text-red-700">{erroCusto}</p> : null}
                {custo?.pendenciasIngredientes.length ? <ul className="mt-2 list-disc pl-5 text-sm">{custo.pendenciasIngredientes.map((item) => <li key={item}>{item}</li>)}</ul> : null}
                {custo?.itens.length ? <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-medium">Ver custo estimado por prato</summary>
                  <ul className="mt-2 divide-y">
                    {custo.itens.map((item, indice) => <li key={`${item.prato}:${indice}`} className="flex justify-between gap-2 py-1.5 text-sm">
                      <span>{item.prato} · {item.porcoes.toLocaleString("pt-BR")} {item.origem === "comprado" ? (item.unidade ?? "unidade") : "porções"}</span>
                      <span className="shrink-0">{item.custoTotal > 0 ? formatarMoeda(item.custoTotal) : "Sem custo apurado"}</span>
                    </li>)}
                  </ul>
                </details> : null}
              </section>
              {comprados.length ? (
                <section className="rounded-xl border p-4">
                  <h2 className="font-semibold">Itens comprados (comprar)</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Chegam prontos do fornecedor: entram na compra e no custo, não no briefing de produção.</p>
                  <ul className="mt-2 divide-y">
                    {comprados.map((item) => (
                      <li key={item.matrizItemId} className="flex justify-between gap-2 py-1.5 text-sm">
                        <span>
                          {item.item}
                          <span className="block text-xs text-muted-foreground">
                            {item.insumoNome ?? "Sem insumo vinculado"}
                            {item.insumoNome && item.medida ? ` · cardápio em ${item.medida}` : ""}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          {item.quantidade.toLocaleString("pt-BR")} {item.medida}
                          <span className="block text-xs text-muted-foreground">{item.custo !== null ? formatarMoeda(item.custo) : "Sem custo"}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  {pendenciasComprados.length ? (
                    <ul className="mt-2 list-disc pl-5 text-sm text-muted-foreground">
                      {pendenciasComprados.map((pendencia) => <li key={pendencia}>{pendencia}</li>)}
                    </ul>
                  ) : null}
                </section>
              ) : null}

            </>}
            </div>
            <footer>
              {pendente ? <span>Alterações pendentes</span> : <a target="_blank" rel="noreferrer" href={imprimir}>Imprimir briefing e cardápio</a>}
                <button type="button" className={botaoPrimarioClass} disabled={!nome.trim() || (menuAtivo && !linhas.length) || !outroMenuAlterado || salvando} onClick={() => void salvarMenu()}>
                  {salvando ? "Salvando…" : rascunho ? "Salvar rascunho" : "Salvar cardápio só nesta data"}
                </button>

            </footer>
          </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PainelCafe({itens,baseDia}:{itens:RefCafe[];baseDia:number|null}) {
  const [simular,setSimular]=useState(baseDia==null);
  const [campos,setCampos]=useState(["100","50","50"]);
  const [grupo,setGrupo]=useState("Estufa");
  const [busca,setBusca]=useState("");
  const [ajustes,setAjustes]=useState<Record<string,string>>({});
  const [unidades,setUnidades]=useState<Record<string,string>>({});
  const [fora,setFora]=useState<string[]>([]);
  const valido=campos.every((v,i)=>v.trim()!=="" && Number.isInteger(+v) && +v>=0 && +v<=(i===2?100:100000));
  const base=simular ? valido ? Number(campos[0])+Number(campos[1])*Number(campos[2])/100 : null : baseDia;
  const fator=(r:RefCafe)=>{
    const v=ajustes[r.nome];
    if(v===undefined)return r.fator;
    const n=Number(v.replace(",","."));
    return v.trim()!=="" && n>=0 && n<=1000 && Number.isFinite(n)?n:null;
  };
  const frutas=itens.filter(r=>r.grupo==="Frutas"&&!fora.includes(r.nome)).reduce((n,r)=>n+(fator(r)??0)*1000,0);
  const lista=itens.filter(r=>(grupo==="Todos"||grupo===r.grupo)&&chaveCafe(r.nome).includes(chaveCafe(busca)));
  return <section className="my-3 space-y-3 rounded-xl border p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Café da manhã · Quantidades de referência</h3>
      <strong className="rounded-md bg-muted px-3 py-2">{base==null?"Confira o público":numeroCafe(base)+" adultos equivalentes"}</strong>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={!simular?botaoPrimarioClass:botaoClass} disabled={baseDia==null} onClick={()=>setSimular(false)}>Previsão do dia</button>
      <button type="button" className={simular?botaoPrimarioClass:botaoClass} onClick={()=>{setCampos(["100","50","50"]);setSimular(true);}}>Simular 100 adultos + 50 crianças</button>
      <button type="button" className={botaoClass} onClick={()=>{setAjustes({});setFora([]);setUnidades({});}}>Restaurar parâmetros</button>
    </div>
    {simular && <div className="grid gap-2 sm:grid-cols-3">{["Adultos","Crianças","Consumo infantil (%)"].map((label,i)=><Campo key={label} label={label}>
      <input className={inputClass} type="number" min="0" max={i===2?100:100000} value={campos[i]} onChange={e=>setCampos(campos.map((v,j)=>i===j?e.target.value:v))}/>
    </Campo>)}</div>}
    <p className="text-xs text-muted-foreground">Simulação temporária. Não altera a ocupação, as compras nem o cardápio. Para gravar um parâmetro original, use Editar no modelo semanal.</p>
    <div className="flex flex-wrap gap-2">
      <select aria-label="Grupo de preparações" className={inputClass+" max-w-xs"} value={grupo} onChange={e=>setGrupo(e.target.value)}>
        {["Todos",...new Set(itens.map(r=>r.grupo))].map(g=><option key={g}>{g}</option>)}
      </select>
      <input aria-label="Buscar preparação" placeholder="Buscar em todos os grupos" className={inputClass+" max-w-xs"} value={busca} onChange={e=>{setBusca(e.target.value);setGrupo("Todos");}}/>
    </div>
    {(grupo==="Frutas"||grupo==="Todos") && <p className="rounded-md bg-muted p-2 text-sm">Frutas · Meta 180 g por equivalente · Seleção {numeroCafe(frutas)} g {base!=null && " · "+numeroCafe(frutas*base/1000)+" kg"} · Desmarque opções para ajustar.</p>}
    <div className="max-h-[48vh] overflow-auto"><table className="w-full text-sm"><thead className="sticky top-0 bg-card"><tr className="text-left"><th className="p-2">Servir</th><th>Preparação</th><th>Por equivalente</th><th>Medida</th><th className="text-right">Preparar</th></tr></thead>
    <tbody>{lista.map(r=>{
      const ativo=!fora.includes(r.nome),valor=fator(r),unidade=unidades[r.nome]??r.unidade;
      return <tr className="border-t" key={r.nome}>
        <td className="p-2"><input type="checkbox" aria-label={"Servir "+r.nome} checked={ativo} onChange={()=>setFora(ativo?[...fora,r.nome]:fora.filter(n=>n!==r.nome))}/></td>
        <td className="min-w-[160px] py-2 pr-2">{r.nome}</td>
        <td><input className="w-24 rounded border bg-background p-2" aria-label={"Parâmetro de "+r.nome} inputMode="decimal" disabled={!ativo||!unidade} value={ajustes[r.nome]??(r.fator==null?"":numeroCafe(r.fator))} onChange={e=>setAjustes({...ajustes,[r.nome]:e.target.value})}/></td>
        <td className="px-2">{r.unidade||<select className="rounded border bg-background p-1" aria-label={"Medida de "+r.nome} value={unidade} onChange={e=>setUnidades({...unidades,[r.nome]:e.target.value})}><option value="">A definir</option>{["unidade","kg","litro","fatia","porção"].map(u=><option key={u}>{u}</option>)}</select>}</td>
        <td className="text-right font-semibold tabular-nums">{!ativo?"—":valor==null||base==null||!unidade?"A definir":numeroCafe(totalCafe(valor,unidade,base))}</td>
      </tr>;
    })}</tbody></table>{!lista.length && <p className="p-3">Nenhum item encontrado.</p>}</div>
  </section>;
}

