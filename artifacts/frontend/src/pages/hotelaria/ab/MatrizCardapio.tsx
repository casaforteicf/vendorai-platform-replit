import { ReceitaAberta } from "./ReceitaAberta";
import { confirmar } from "@/components/ab/Confirmar";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearch } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { listarInsumos, type AbAuth, type InsumoCatalogo } from "@/lib/ab/client";
import { abFetch, formatarMoeda, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

/**
 * Importação da matriz semanal de cardápio (documento original).
 *
 * A tela mostra EXATAMENTE o que o parser reconheceu antes de gravar: se um
 * prato ou uma coluna ficou de fora, o operador vê na prévia. A finalidade
 * (almoço/jantar/semana alternada) começa pendente e só é confirmada por ação
 * humana — o sistema não adivinha.
 */

type ItemMatriz = {
  id?: string;
  secao: "buffet" | "churrasco" | "saladas" | "refeitorio";
  posicao: string | null;
  tipo: string;
  diaSemana: number | null;
  item: string;
  destinoSobra: string | null;
  fichaId?: string | null;
  /** Comprado pronto do fornecedor: sem ficha de produção. */
  comprado?: boolean;
  /** Insumo de compra (catálogo) — preço por unidade base. */
  insumoId?: string | null;
  porcentagem?: string | number | null;
  quantidadePorPax?: string | number | null;
  medida?: string | null;
  diasProducao?: string | null;
  ativo?: boolean;
};

/**
 * Quantitativo calculado do dia. Vem da API já em gramas e com o pax usado —
 * a tela não recalcula nada, para não divergir do briefing.
 */
type Quantitativo = {
  data: string;
  servico: string;
  diaSemana: number;
  pax: { hospedes: number; refeitorio: number };
  itens: Array<{
    matrizItemId: string;
    item: string;
    secao: string;
    posicao: string | null;
    diaSemana: number | null;
    grupo: string;
    porcentagem: number | null;
    quantidadePorPax: number | null;
    gramaturaG: number | null;
    base: number;
    quantidade: number;
    quantidadeG: number | null;
    medida: string;
    pendencias: string[];
  }>;
  grupos: Array<{ grupo: string; gramatura: number | null; base: number; percentualTotal: number; totalG: number }>;
  totais: { gramas: number; porGrupo: Record<string, number> };
  avisos: string[];
  snapshot: { geradoEm: string } | null;
  sobras: Record<string, number>;
};

type Sugestao = {
  matrizItemId: string;
  item: string;
  secao: string;
  posicao: string | null;
  diaSemana: number | null;
  status: "sugestao" | "estavel" | "dados_insuficientes" | "sem_percentual" | "sem_gramatura";
  porcentagemAtual: number | null;
  porcentagemSugerida: number | null;
  variacaoPct: number | null;
  ocorrencias: number;
  paxMedio: number | null;
  consumoPorPaxG: number | null;
  percentualObservado: number | null;
  confianca: "alta" | "media" | "baixa";
  evidencias: string[];
  descartadas: string[];
};

type Previa = {
  itens: ItemMatriz[];
  resumo: {
    buffet: number;
    churrasco: number;
    saladas: number;
    refeitorio: number;
    pratosDistintos: number;
    diasCobertos: number;
    posicoesBuffet: number;
  };
  avisos: string[];
  origemHash: string;
  gravado: false;
};

type MatrizResumo = {
  id: string;
  nome: string;
  origem: string;
  origemNomeArquivo: string | null;
  servico: string;
  finalidadeConfirmada: boolean;
  status: string;
  observacao: string | null;
  createdAt: string;
  confirmadoEm: string | null;
  resumo: { itens: number; vinculados: number; comprados: number; buffet: number; churrasco: number; saladas: number; refeitorio: number };
};

type MatrizDetalhe = Omit<MatrizResumo, "resumo"> & { versao: number; itens: ItemMatriz[] };

type Ficha = { id: string; nome: string; status: string };

const DIAS = [
  { dia: 1, nome: "Segunda" },
  { dia: 2, nome: "Terça" },
  { dia: 3, nome: "Quarta" },
  { dia: 4, nome: "Quinta" },
  { dia: 5, nome: "Sexta" },
  { dia: 6, nome: "Sábado" },
  { dia: 7, nome: "Domingo" },
];

const SERVICOS = [
  ["cafe_manha", "Café da manhã"],
  ["lanche_manha", "Lanche da manhã"],
  ["almoco", "Almoço"],
  ["lanche_tarde", "Lanche da tarde"],
  ["jantar", "Jantar"],
  ["refeitorio", "Refeitório dos colaboradores"],
  ["refeitorio_noite", "Refeitório à noite"],
  ["evento", "Evento"],
] as const;

const SECOES = [
  ["buffet", "Buffet"],
  ["churrasco", "Churrasco"],
  ["saladas", "Saladas"],
  ["refeitorio", "Refeitório"],
] as const;

/** Valor sentinela do seletor de ficha para "comprado de fornecedor". */
const COMPRADO = "__comprado";

const ROTULOS_GRUPO: Record<string, string> = {
  proteina: "Proteína",
  frios_embutidos: "Frios e embutidos",
  sobremesas: "Doces e sobremesas",
  cereais: "Cereais e grãos",
  leguminosas: "Feijões e leguminosas",
  massas: "Massas e massas recheadas",
  raizes_tuberculos: "Raízes e tubérculos",
  hortalicas: "Legumes e hortaliças",
  folhas: "Folhas e verduras",
  frutas: "Frutas",
  laticinios_ovos: "Laticínios e ovos",
  acompanhamento: "Acompanhamento",
  salada: "Salada",
  refeitorio_proteina: "Proteína (refeitório)",
  refeitorio_acompanhamento: "Acompanhamento (refeitório)",
  refeitorio_salada: "Salada (refeitório)",
  porcao_por_pax: "Porção por hóspede",
  comprado: "Comprado de fornecedor",
  sem_gramatura: "Sem gramatura",
};

const CLASSIFICACOES_MANUAIS = [
  "Automático",
  "Proteína",
  "Frios e embutidos",
  "Sobremesas",
  "Cereais e grãos",
  "Leguminosas",
  "Massas",
  "Raízes e tubérculos",
  "Legumes e hortaliças",
  "Folhas",
  "Frutas",
  "Laticínios e ovos",
  "Acompanhamento",
  "Salada",
] as const;

/** Próxima data (hoje incluso) que cai no dia da semana ISO 1..7. */
function proximaData(diaSemana: number): string {
  const hoje = new Date();
  const alvo = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const atual = alvo.getDay() || 7;
  alvo.setDate(alvo.getDate() + ((diaSemana - atual + 7) % 7));
  const mes = String(alvo.getMonth() + 1).padStart(2, "0");
  const dia = String(alvo.getDate()).padStart(2, "0");
  return `${alvo.getFullYear()}-${mes}-${dia}`;
}

function diaSemanaDaData(data: string): number {
  return new Date(`${data}T12:00:00`).getDay() || 7;
}

function quilo(gramas: number | null): string {
  if (gramas === null) return "—";
  return `${(gramas / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;
}

function MatrizTabela({ itens, secao }: { itens: ItemMatriz[]; secao: (typeof SECOES)[number][0] }) {
  const doSecao = itens.filter((item) => item.secao === secao);
  if (doSecao.length === 0) return <p className="text-sm text-muted-foreground">Nenhum item nesta seção.</p>;

  if (secao === "churrasco") {
    return (
      <ul className="grid gap-1 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {doSecao.map((item, indice) => (
          <li key={`${item.item}-${indice}`} className="rounded-md border bg-muted/30 px-3 py-2">{item.item}</li>
        ))}
      </ul>
    );
  }

  if (secao === "saladas") {
    return (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-muted-foreground">
            <tr><th className="p-2">#</th><th className="p-2">Salada</th><th className="p-2">Destino sugerido da sobra</th></tr>
          </thead>
          <tbody>
            {doSecao.map((item, indice) => (
              <tr key={`${item.posicao}-${indice}`} className="border-t align-top">
                <td className="p-2 font-mono">{item.posicao ?? "—"}</td>
                <td className="p-2">{item.item}</td>
                <td className="p-2 text-muted-foreground">{item.destinoSobra ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">
          O destino é a sugestão do documento original. Ele não é autorização sanitária automática.
        </p>
      </div>
    );
  }

  // buffet e refeitório: linhas = posição, colunas = dias.
  const posicoes = [...new Set(doSecao.map((item) => item.posicao ?? "—"))];
  const porChave = new Map(doSecao.map((item) => [`${item.posicao ?? "—"}|${item.diaSemana}`, item.item]));
  const tipoPorPosicao = new Map(doSecao.map((item) => [item.posicao ?? "—", item.tipo]));

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1100px] text-sm">
        <thead className="text-left text-muted-foreground">
          <tr>
            <th className="p-2">#</th>
            <th className="p-2">Tipo</th>
            {DIAS.map((dia) => <th key={dia.dia} className="p-2">{dia.nome}</th>)}
          </tr>
        </thead>
        <tbody>
          {posicoes.map((posicao) => (
            <tr key={posicao} className="border-t align-top">
              <td className="p-2 font-mono">{posicao}</td>
              <td className="p-2 font-medium">{tipoPorPosicao.get(posicao) ?? "—"}</td>
              {DIAS.map((dia) => (
                <td key={dia.dia} className="p-2">{porChave.get(`${posicao}|${dia.dia}`) ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function MatrizCardapioPage() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);

  const busca = useSearch();
  const contexto = new URLSearchParams(busca);
  const matrizInicial = contexto.get("matriz");
  const dataSolicitada = contexto.get("data") ?? "";
  const dataInicial = /^\d{4}-\d{2}-\d{2}$/.test(dataSolicitada)
    && Number.isFinite(Date.parse(dataSolicitada)) && new Date(dataSolicitada).toISOString().slice(0, 10) === dataSolicitada
    ? dataSolicitada : new Date().toISOString().slice(0, 10);

  const [texto, setTexto] = useState("");
  const [nome, setNome] = useState("Matriz semanal");
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [matrizes, setMatrizes] = useState<MatrizResumo[]>([]);
  const [detalhe, setDetalhe] = useState<MatrizDetalhe | null>(null);
  const [fichas, setFichas] = useState<Ficha[]>([]);
  const [insumos, setInsumos] = useState<InsumoCatalogo[]>([]);
  const [secao, setSecao] = useState<(typeof SECOES)[number][0]>("buffet");
  const [servico, setServico] = useState<string>("almoco");
  const [servicoDuplicar, setServicoDuplicar] = useState<string>("jantar");
  const [nomeDuplicar, setNomeDuplicar] = useState<string>("");
  const [dataGeracao, setDataGeracao] = useState(matrizInicial ? dataInicial : "");
  const [dataCalc, setDataCalc] = useState(dataInicial);
  const [diaAtivo, setDiaAtivo] = useState(1);
  const [novaSecao, setNovaSecao] = useState<"buffet" | "churrasco" | "saladas" | "refeitorio">("buffet");
  const [quantitativo, setQuantitativo] = useState<Quantitativo | null>(null);
  const [sugestoes, setSugestoes] = useState<{ sugestoes: Sugestao[]; estaveis: number; semDados: number; janelaDias: number } | null>(null);
  const [sobraDraft, setSobraDraft] = useState<Record<string, string>>({});
  const [novoDia, setNovoDia] = useState(1);
  const [novoPosicao, setNovoPosicao] = useState("");
  const [novoTipo, setNovoTipo] = useState("");
  const [tituloNovo,setTituloNovo]=useState("");
  const [turnoNovo,setTurnoNovo]=useState("almoco");
  const [receitaNova,setReceitaNova]=useState("");
  const [novoItem, setNovoItem] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [processando, setProcessando] = useState(false);
  const entradaArquivo = useRef<HTMLInputElement>(null);

  async function carregarLista() {
    try {
      const resposta = await abFetch<{ matrizes: MatrizResumo[] }>(auth, "/cardapios/matrizes");
      setMatrizes(resposta.matrizes);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  useEffect(() => {
    setCarregando(true);
    void Promise.all([
      carregarLista(),
      abFetch<{ fichas: Ficha[] }>(auth, "/fichas-tecnicas")
        .then((resposta) => setFichas(resposta.fichas))
        .catch(() => setFichas([])),
      listarInsumos(auth).then(setInsumos).catch(() => setInsumos([])),
    ]).finally(() => setCarregando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId]);

  useEffect(() => {
    if (!matrizInicial || !auth.token || !auth.tenantId) return;
    setDataCalc(dataInicial);
    setDataGeracao(dataInicial);
    void abrir(matrizInicial, dataInicial);
    // A abertura automática acompanha o endereço e a sessão, não a edição da tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matrizInicial, dataInicial, auth.token, auth.tenantId]);

  async function lerArquivo(file: File) {
    setErro(null);
    setAviso(null);
    setPrevia(null);
    try {
      const conteudo = await file.text();
      setTexto(conteudo);
      setArquivo(file.name);
      if (!nome.trim()) setNome(file.name.replace(/\.[^.]+$/, ""));
    } catch {
      setErro("Não foi possível ler o arquivo. Use .md, .txt ou .csv exportado da planilha.");
    }
  }

  async function gerarPrevia() {
    setErro(null);
    setAviso(null);
    setProcessando(true);
    try {
      const resposta = await abFetch<Previa>(auth, "/cardapios/matrizes/previa", {
        method: "POST",
        body: JSON.stringify({ texto, nome: nome.trim() || "Matriz semanal", origem: arquivo ? "upload_markdown" : "colagem", origemNomeArquivo: arquivo }),
      });
      setPrevia(resposta);
      setAviso(`Prévia gerada: ${resposta.resumo.buffet + resposta.resumo.churrasco + resposta.resumo.saladas + resposta.resumo.refeitorio} itens reconhecidos. Nada foi gravado ainda.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setProcessando(false);
    }
  }

  async function gravar() {
    if (!previa) return;
    setErro(null);
    setAviso(null);
    setProcessando(true);
    try {
      const resposta = await abFetch<{ matriz: MatrizDetalhe; reutilizada: boolean }>(auth, "/cardapios/matrizes", {
        method: "POST",
        body: JSON.stringify({ texto, nome: nome.trim() || "Matriz semanal", origem: arquivo ? "upload_markdown" : "colagem", origemNomeArquivo: arquivo }),
      });
      setDetalhe(resposta.matriz);
      setPrevia(null);
      setTexto("");
      setArquivo(null);
      await carregarLista();
      setAviso(resposta.reutilizada
        ? "Esta matriz já estava cadastrada (mesmo conteúdo). Nada foi duplicado."
        : "Matriz gravada como RASCUNHO. A finalidade continua pendente até confirmação.");
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setProcessando(false);
    }
  }

  async function abrir(id: string, dataReferencia = dataCalc) {
    setErro(null);
    setAviso(null);
    try {
      const resposta = await abFetch<MatrizDetalhe>(auth, `/cardapios/matrizes/${encodeURIComponent(id)}`);
      setDetalhe(resposta);
      setReceitaNova(""); setNovoItem("");
      setSecao("buffet");
      setQuantitativo(null);
      setSugestoes(null);
      if (resposta.servico !== "outro") {
        setServico(resposta.servico);
        setServicoDuplicar(resposta.servico);
      }
      setDiaAtivo(diaSemanaDaData(dataReferencia));
      setNovoDia(diaSemanaDaData(dataReferencia));
      void carregarQuantitativo(id, dataReferencia);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function confirmarFinalidade() {
    if (!detalhe) return;
    setErro(null);
    setAviso(null);
    setProcessando(true);
    try {
      const resposta = await abFetch<{ matriz: MatrizDetalhe }>(auth, `/cardapios/matrizes/${detalhe.id}`, {
        method: "PATCH",
        body: JSON.stringify({ servico, finalidadeConfirmada: true, status: "confirmada" }),
      });
      setDetalhe(resposta.matriz);
      await carregarLista();
      void carregarQuantitativo(resposta.matriz.id, dataCalc);
      setAviso(`Finalidade confirmada como ${SERVICOS.find(([valor]) => valor === servico)?.[1] ?? servico}.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setProcessando(false);
    }
  }

  async function vincular(item: ItemMatriz, valor: string) {
    if (!detalhe || !item.id) return;
    // O seletor tem três estados: sem ficha, comprado de fornecedor ou ficha.
    const comprado = valor === COMPRADO;
    const fichaId = comprado || valor === "" ? null : valor;
    setErro(null);
    setAviso(null);
    try {
      const resposta = await abFetch<{ ficha: Ficha | null; aviso: string | null }>(
        auth,
        `/cardapios/matrizes/${detalhe.id}/itens/${item.id}`,
        { method: "PATCH", body: JSON.stringify(comprado ? { comprado: true } : { fichaId, comprado: false }) },
      );
      setDetalhe({
        ...detalhe,
        itens: detalhe.itens.map((atual) => (atual.id === item.id ? { ...atual, fichaId, comprado } : atual)),
      });
      // Comprado muda o grupo do cálculo (porção por hóspede) e o resumo da
      // lista; o quantitativo do dia precisa ser recalculado na hora.
      void carregarQuantitativo(detalhe.id, dataCalc);
      void carregarLista();
      setAviso(resposta.aviso ?? (comprado
        ? `"${item.item}" marcado como comprado de fornecedor.`
        : fichaId ? `Ficha vinculada a "${item.item}".` : "Vínculo removido."));
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function vincularInsumo(item: ItemMatriz, insumoId: string) {
    if (!detalhe || !item.id) return;
    setErro(null);
    setAviso(null);
    try {
      const resposta = await abFetch<{ item: ItemMatriz; aviso: string | null }>(
        auth,
        `/cardapios/matrizes/${detalhe.id}/itens/${item.id}`,
        { method: "PATCH", body: JSON.stringify({ insumoId: insumoId || null }) },
      );
      setDetalhe({
        ...detalhe,
        itens: detalhe.itens.map((atual) => (atual.id === item.id ? { ...atual, insumoId: insumoId || null } : atual)),
      });
      if (resposta.aviso) setAviso(resposta.aviso);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function editarClassificacao(item: ItemMatriz, tipo: string) {
    if (!detalhe || !item.id || tipo === item.tipo) return;
    setErro(null);
    try {
      const resposta = await abFetch<{ item: ItemMatriz }>(
        auth,
        `/cardapios/matrizes/${detalhe.id}/itens/${item.id}`,
        { method: "PATCH", body: JSON.stringify({ tipo }) },
      );
      setDetalhe({
        ...detalhe,
        itens: detalhe.itens.map((atual) => (atual.id === item.id ? resposta.item : atual)),
      });
      await carregarQuantitativo(detalhe.id, dataCalc);
      setAviso(`Classificação de "${item.item}" atualizada.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function editarItem(item: ItemMatriz, texto: string) {
    if (!detalhe || !item.id || !texto.trim() || texto.trim() === item.item) return;
    setErro(null);
    try {
      const resposta = await abFetch<{ item: ItemMatriz }>(auth, `/cardapios/matrizes/${detalhe.id}/itens/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ item: texto.trim() }),
      });
      setDetalhe({ ...detalhe, itens: detalhe.itens.map((atual) => (atual.id === item.id ? resposta.item : atual)) });
      setAviso(`Item atualizado para "${resposta.item.item}".`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function removerItem(item: ItemMatriz) {
    if (!detalhe || !item.id) return;
    if (!(await confirmar(`Remover "${item.item}" desta matriz?`))) return;
    setErro(null);
    try {
      await abFetch(auth, `/cardapios/matrizes/${detalhe.id}/itens/${item.id}`, { method: "DELETE" });
      setDetalhe({ ...detalhe, itens: detalhe.itens.filter((atual) => atual.id !== item.id) });
      setAviso(`"${item.item}" removido da matriz.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function iniciarSemana(){
    setProcessando(true); setErro(null);
    try{
      const {id}=await abFetch<{id:string}>(auth,"/cardapios/matrizes/manual",{method:"POST",body:JSON.stringify({nome:tituloNovo,servico:turnoNovo})});
      await carregarLista();
      await abrir(id);
      setTituloNovo("");
    }catch(e){setErro(mensagemApi(e));}finally{setProcessando(false);}
  }

  async function adicionarItem() {
    if (!detalhe || !novoItem.trim() || !novoTipo.trim()) return;
    setErro(null); setProcessando(true);
    try {
      const resposta = await abFetch<{ item: ItemMatriz }>(auth, `/cardapios/matrizes/${detalhe.id}/itens`, {
        method: "POST",
        body: JSON.stringify({
          secao: novaSecao,
          diaSemana: novaSecao === "churrasco" || novaSecao === "saladas" ? null : diaAtivo,
          posicao: novaSecao === "churrasco" ? null : novoPosicao.trim() || null,
          tipo: novoTipo.trim(),
          item: novoItem.trim(), fichaId: receitaNova || null,
        }),
      });
      setDetalhe({ ...detalhe, itens: [...detalhe.itens, resposta.item] });
      setNovoItem(""); setReceitaNova("");
      if(detalhe.finalidadeConfirmada)void carregarQuantitativo(detalhe.id,dataCalc);
      setAviso(`"${resposta.item.item}" adicionado à matriz.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {setProcessando(false);}
  }

  function selecionarDia(dia: number) {
    setDiaAtivo(dia);
    const data = proximaData(dia);
    setDataCalc(data);
    setDataGeracao(data);
    if (detalhe) void carregarQuantitativo(detalhe.id, data);
  }

  async function carregarQuantitativo(matrizId: string, data: string) {
    if (!matrizId || !data) return;
    try {
      const resposta = await abFetch<Quantitativo>(auth, `/cardapios/matrizes/${matrizId}/quantitativo?data=${data}`);
      setQuantitativo(resposta);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  /** Edita o modelo e reflete o novo quantitativo na hora. */
  async function editarCalculo(item: ItemMatriz, dados: Partial<Pick<ItemMatriz, "porcentagem" | "quantidadePorPax" | "medida">>) {
    if (!detalhe || !item.id) return;
    setErro(null);
    try {
      const corpo: Record<string, unknown> = {};
      if (dados.porcentagem !== undefined) corpo.porcentagem = dados.porcentagem === null || dados.porcentagem === "" ? null : Number(dados.porcentagem);
      if (dados.quantidadePorPax !== undefined) corpo.quantidadePorPax = dados.quantidadePorPax === null || dados.quantidadePorPax === "" ? null : Number(dados.quantidadePorPax);
      if (dados.medida !== undefined) corpo.medida = dados.medida;
      const resposta = await abFetch<{ item: ItemMatriz; aviso: string | null }>(
        auth,
        `/cardapios/matrizes/${detalhe.id}/itens/${item.id}`,
        { method: "PATCH", body: JSON.stringify(corpo) },
      );
      setDetalhe({
        ...detalhe,
        itens: detalhe.itens.map((atual) => (atual.id === item.id ? { ...atual, ...resposta.item } : atual)),
      });
      if (resposta.aviso) setAviso(resposta.aviso);
      if (detalhe) await carregarQuantitativo(detalhe.id, dataCalc);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  /**
   * Pesa a sobra do PRATO (não do insumo). É esse vínculo que permite a
   * sugestão de percentual saber de qual item o excesso veio.
   */
  async function registrarSobra(linha: Quantitativo["itens"][number]) {
    const valor = sobraDraft[linha.matrizItemId];
    const peso = Number(String(valor ?? "").replace(",", "."));
    if (!detalhe || !Number.isFinite(peso) || peso <= 0) {
      setErro("Informe o peso da sobra em kg (maior que zero).");
      return;
    }
    setErro(null);
    try {
      await abFetch(auth, "/sobras", {
        method: "POST",
        body: JSON.stringify({
          data: dataCalc,
          insumoNome: linha.item,
          pesoKg: peso,
          motivo: "sobra_buffet",
          matrizId: detalhe.id,
          matrizItemId: linha.matrizItemId,
          secao: linha.secao,
          posicao: linha.posicao,
          servico: detalhe.servico,
        }),
      });
      setSobraDraft((atual) => ({ ...atual, [linha.matrizItemId]: "" }));
      setAviso(`Sobra de ${peso} kg registrada em "${linha.item}".`);
      await carregarQuantitativo(detalhe.id, dataCalc);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function carregarSugestoes() {
    if (!detalhe) return;
    setErro(null);
    try {
      const resposta = await abFetch<{ sugestoes: Sugestao[]; estaveis: number; semDados: number; janelaDias: number }>(
        auth,
        `/cardapios/matrizes/${detalhe.id}/sugestoes`,
      );
      setSugestoes(resposta);
      setAviso(resposta.sugestoes.length === 0
        ? `Nenhum ajuste sugerido na janela de ${resposta.janelaDias} dias (${resposta.estaveis} item(ns) estáveis).`
        : `${resposta.sugestoes.length} item(ns) com ajuste sugerido. Nada foi alterado ainda.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function aplicarSugestoes(itens: Array<{ matrizItemId: string; porcentagem: number }>, normalizar=false) {
    if (!detalhe || itens.length === 0) return;
    setErro(null);
    setAviso(null);
    setProcessando(true);
    try {
      const resposta = await abFetch<{ matriz: MatrizDetalhe; aplicados: number; ajustados: number; avisos: string[] }>(
        auth,
        `/cardapios/matrizes/${detalhe.id}/sugestoes/aplicar`,
        { method: "POST", body: JSON.stringify({ itens, normalizar:normalizar||undefined }) },
      );
      setDetalhe(resposta.matriz);
      setSugestoes(null);
      await Promise.all([carregarLista(), carregarQuantitativo(detalhe.id, dataCalc)]);
      setAviso(
        [
          normalizar ? "Percentuais redistribuídos para 100%." : `${resposta.aplicados} percentual(is) aplicado(s) ao modelo; ${resposta.ajustados} irmão(s) do grupo absorveram a diferença.`,
          ...(resposta.avisos ?? []),
        ].join(" "),
      );
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setProcessando(false);
    }
  }

  async function duplicarMatriz() {
    if (!detalhe) return;
    setErro(null);
    setAviso(null);
    setProcessando(true);
    try {
      const rotulo = SERVICOS.find(([valor]) => valor === servicoDuplicar)?.[1] ?? servicoDuplicar;
      const resposta = await abFetch<{ matriz: MatrizDetalhe }>(auth, `/cardapios/matrizes/${detalhe.id}/duplicar`, {
        method: "POST",
        body: JSON.stringify({
          nome: nomeDuplicar.trim() || `${detalhe.nome} — ${rotulo}`,
          servico: servicoDuplicar,
        }),
      });
      setDetalhe(resposta.matriz);
      setNomeDuplicar("");
      await carregarLista();
      setAviso(`Matriz duplicada para ${rotulo}. Ajuste os itens e vincule as fichas dessa cópia.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setProcessando(false);
    }
  }

  async function gerarCardapio() {
    if (!detalhe) return;
    if (!dataGeracao) {
      setErro("Informe a data do cardápio.");
      return;
    }
    setErro(null);
    setAviso(null);
    setProcessando(true);
    try {
      const resposta = await abFetch<{ cardapioId: string; criados: number; pendentes: Array<{ item: string }> }>(
        auth,
        `/cardapios/matrizes/${detalhe.id}/gerar-cardapio`,
        { method: "POST", body: JSON.stringify({ data: dataGeracao }) },
      );
      setAviso(`Cardápio gerado com ${resposta.criados} prato(s) com ficha. ${resposta.pendentes.length} item(ns) do dia ficaram pendentes de ficha.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setProcessando(false);
    }
  }

  const fichasOrdenadas = [...fichas].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const insumosOrdenados = [...insumos].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  const linhasDoDia = useMemo(() => {
    const ordemSecao = (secao: string) => {
      const indice = SECOES.findIndex(([valor]) => valor === secao);
      return indice < 0 ? 99 : indice;
    };
    return [...(quantitativo?.itens ?? [])].sort((a, b) =>
      ordemSecao(a.secao) - ordemSecao(b.secao) || String(a.posicao ?? "").localeCompare(String(b.posicao ?? ""), "pt-BR"),
    );
  }, [quantitativo]);

  return (
    <AbPage
      titulo="Cardápio semanal"
      descricao="Escolha o serviço e o dia da semana. Adicione receitas, confira as porções e confirme o modelo para gerar os cardápios."
      erro={erro}
      aviso={aviso}
      carregando={carregando}
    >
      <nav className="flex flex-wrap gap-3 text-sm font-medium text-primary">
        <a href="/hotelaria/restaurante/receitas">Escrever receita</a>
        <a href="/hotelaria/restaurante/receitas/importar">Importar PDF</a>
        <a href="/hotelaria/restaurante/calendario">Serviços e impressão</a>
        <a href="/hotelaria/restaurante/compras">Compras do período</a>
      </nav>
      <Card titulo="Começar um cardápio" descricao="Crie um modelo semanal por serviço. Um nome já usado nesse serviço reabre o modelo.">
        <div className="flex flex-wrap gap-2">
          <input className={inputClass} aria-label="Nome do cardápio" placeholder="Ex. Semana de verão" value={tituloNovo} onChange={e=>setTituloNovo(e.target.value)}/>
          <select className={inputClass} aria-label="Serviço do cardápio" value={turnoNovo} onChange={e=>setTurnoNovo(e.target.value)}>
            {SERVICOS.map(([v,l])=><option key={v} value={v}>{l}</option>)}
          </select>
          <button type="button" className={botaoPrimarioClass} disabled={processando||tituloNovo.trim().length<2} onClick={()=>void iniciarSemana()}>Abrir semana</button>
        </div>
      </Card>
      <details open={!!previa}><summary className="cursor-pointer">Importar cardápio existente</summary>
      <Card
        titulo="1. Receber o documento"
        descricao="Aceita a tabela colada ou arquivo .md/.txt/.csv. Formatos de imagem dependem do serviço de IA oficial e de revisão humana."
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <Campo label="Nome da matriz">
              <input className={inputClass} value={nome} onChange={(evento) => setNome(evento.target.value)} maxLength={120} />
            </Campo>
            <Campo label="Arquivo" dica="O mesmo arquivo não é importado duas vezes (hash do conteúdo).">
              <input
                ref={entradaArquivo}
                type="file"
                accept=".md,.txt,.csv,text/plain,text/markdown,text/csv"
                className={inputClass}
                onChange={(evento) => {
                  const file = evento.target.files?.[0];
                  if (file) void lerArquivo(file);
                }}
              />
            </Campo>
            <p className="text-xs text-muted-foreground">{arquivo ? `Arquivo selecionado: ${arquivo}` : "Nenhum arquivo selecionado — cole o conteúdo ao lado."}</p>
          </div>
          <Campo label="Conteúdo da matriz" dica="Cole a tabela Markdown/CSV exatamente como recebida.">
            <textarea
              className={`${inputClass} min-h-[180px] font-mono text-xs`}
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
              placeholder="| Quantidade | Tipo | SEGUNDA | TERÇA | ..."
            />
          </Campo>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={botaoPrimarioClass} disabled={!texto.trim() || processando} onClick={() => void gerarPrevia()}>
            Gerar prévia
          </button>
          <button type="button" className={botaoClass} disabled={processando} onClick={() => { setTexto(""); setArquivo(null); setPrevia(null); setErro(null); setAviso(null); }}>
            Limpar
          </button>
        </div>
      </Card>

      {previa ? (
        <Card
          titulo="2. Revisar a prévia"
          descricao={`${previa.resumo.pratosDistintos} pratos distintos · ${previa.resumo.diasCobertos} dias · ${previa.resumo.posicoesBuffet} posições de buffet. Nada foi gravado.`}
          acoes={<button type="button" className={botaoPrimarioClass} disabled={processando} onClick={() => void gravar()}>Confirmar e gravar como rascunho</button>}
        >
          <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
            {[
              ["Buffet", previa.resumo.buffet],
              ["Churrasco", previa.resumo.churrasco],
              ["Saladas", previa.resumo.saladas],
              ["Refeitório", previa.resumo.refeitorio],
              ["Dias", previa.resumo.diasCobertos],
              ["Posições", previa.resumo.posicoesBuffet],
            ].map(([rotulo, valor]) => (
              <div key={String(rotulo)} className="rounded-lg border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">{rotulo}</p>
                <p className="text-xl font-semibold tabular-nums">{valor}</p>
              </div>
            ))}
          </div>
          {previa.avisos.length > 0 ? (
            <ul className="mb-3 list-disc space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 pl-6 text-sm text-amber-900 dark:text-amber-200">
              {previa.avisos.map((item) => <li key={item}>{item}</li>)}
            </ul>
          ) : null}
          <div className="mb-3 flex flex-wrap gap-2">
            {SECOES.map(([valor, rotulo]) => (
              <button key={valor} type="button" className={`${botaoClass} ${secao === valor ? "bg-primary text-primary-foreground" : ""}`} onClick={() => setSecao(valor)}>
                {rotulo}
              </button>
            ))}
          </div>
          <MatrizTabela itens={previa.itens} secao={secao} />
        </Card>
      ) : null}

      </details>
      <Card titulo="Cardápios cadastrados" descricao="Rascunho não gera cardápio nem compra. Confirme a finalidade para liberar a geração.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th className="p-2">Nome</th><th className="p-2">Origem</th><th className="p-2">Serviço</th><th className="p-2">Status</th><th className="p-2">Itens</th><th className="p-2">Fichas / comprados</th><th className="p-2">Criada em</th><th className="p-2">Ação</th></tr>
            </thead>
            <tbody>
              {matrizes.length === 0 ? <TabelaVazia colunas={8} mensagem="Nenhuma matriz importada ainda." /> : matrizes.map((matriz) => (
                <tr key={matriz.id} className="border-t align-top">
                  <td className="p-2 font-medium">{matriz.nome}</td>
                  <td className="p-2 text-xs text-muted-foreground">{matriz.origemNomeArquivo ?? matriz.origem}</td>
                  <td className="p-2">{matriz.finalidadeConfirmada ? (SERVICOS.find(([valor]) => valor === matriz.servico)?.[1] ?? matriz.servico) : "Não confirmado"}</td>
                  <td className="p-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${matriz.status === "confirmada" ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300" : "bg-amber-500/10 text-amber-800 dark:text-amber-300"}`}>
                      {matriz.status}
                    </span>
                  </td>
                  <td className="p-2 tabular-nums">{matriz.resumo.itens}</td>
                  <td className="p-2 tabular-nums">
                    {matriz.resumo.vinculados}/{matriz.resumo.itens}
                    {matriz.resumo.comprados > 0 ? <span className="block text-xs text-muted-foreground">{matriz.resumo.comprados} comprado(s)</span> : null}
                  </td>
                  <td className="p-2 text-xs">{new Date(matriz.createdAt).toLocaleString("pt-BR")}</td>
                  <td className="p-2"><button type="button" className={botaoClass} onClick={() => void abrir(matriz.id)}>Abrir</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {detalhe ? (
        <Card
          titulo={detalhe.nome}
          descricao="Modelo fixo aberto por dia. Escolha o dia: abre o cardápio completo daquele dia — buffet, churrasco, saladas e refeitório — com o quilo calculado pela ocupação."
          acoes={
            detalhe.finalidadeConfirmada ? (
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-sm">
                  <span className="block font-medium">Data do cardápio</span>
                  <input type="date" className={inputClass} value={dataGeracao} onChange={(evento) => setDataGeracao(evento.target.value)} />
                </label>
                <button type="button" className={botaoPrimarioClass} disabled={processando} onClick={() => void gerarCardapio()}>Gerar cardápio do dia</button>
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-sm">
                  <span className="block font-medium">Finalidade da matriz</span>
                  <select className={inputClass} value={servico} onChange={(evento) => setServico(evento.target.value)}>
                    {SERVICOS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                  </select>
                </label>
                <button type="button" className={botaoPrimarioClass} disabled={processando} onClick={() => void confirmarFinalidade()}>Confirmar finalidade</button>
              </div>
            )
          }
        >
          <div className="mb-4 flex flex-wrap gap-2">
            {DIAS.map((dia) => (
              <button
                key={dia.dia}
                type="button"
                className={`${botaoClass} ${diaAtivo === dia.dia ? "bg-primary text-primary-foreground" : ""}`}
                onClick={() => selecionarDia(dia.dia)}
              >
                {dia.nome}
              </button>
            ))}
          </div>

          <section className="mb-4 rounded-lg border p-4">
            <h3 className="font-semibold">{DIAS.find(d=>d.dia===diaAtivo)?.nome} · {SERVICOS.find(([v])=>v===servico)?.[1]}</h3>
            <ul className="my-3 divide-y">{detalhe.itens.filter(i=>i.ativo!==false && (i.diaSemana===null||i.diaSemana===diaAtivo)).map((i,n)=>
              <li className="py-2" key={i.id??n}>{i.fichaId?<ReceitaAberta key={auth.tenantId+i.fichaId} auth={auth} id={i.fichaId} nome={i.item}/>:i.item+(i.comprado?" · comprado":" · sem receita")}</li>)}</ul>
            <label className="text-sm">Incluir receita neste dia
              <select className={inputClass} value={receitaNova} onChange={e=>{
                const f=fichas.find(i=>i.id===e.target.value);
                setReceitaNova(f?.id??"");setNovoItem(f?.nome??"");setNovoTipo("Prato");
                setNovaSecao(servico.startsWith("refeitorio")?"refeitorio":"buffet");setNovoPosicao("");
              }}><option value="">Selecione a receita</option>{fichasOrdenadas.map(f=><option key={f.id} value={f.id}>{f.nome}</option>)}</select>
            </label>
            <button type="button" className={botaoClass} disabled={!receitaNova||processando} onClick={()=>void adicionarItem()}>Adicionar receita</button>
          </section>
          {!detalhe.finalidadeConfirmada ? (
            <p className="text-sm text-muted-foreground">
              Confirme a finalidade acima para o sistema calcular o quantitativo e mostrar o dia completo.
            </p>
          ) : !quantitativo ? (
            <p className="text-sm text-muted-foreground">
              Sem quantitativo para {dataCalc}. Confira a ocupação do dia em Ocupação — sem pax não há cálculo.
            </p>
          ) : (
            <>
              <div className="mb-3 grid gap-2 sm:grid-cols-4">
                {[
                  ["Pax hóspedes", quantitativo.pax.hospedes.toLocaleString("pt-BR", { maximumFractionDigits: 1 })],
                  ["Pax refeitório", quantitativo.pax.refeitorio.toLocaleString("pt-BR")],
                  ["Total do dia", quilo(quantitativo.totais.gramas)],
                  ["Quantitativo gravado", quantitativo.snapshot ? new Date(quantitativo.snapshot.geradoEm).toLocaleDateString("pt-BR") : "não"],
                ].map(([rotulo, valor]) => (
                  <div key={String(rotulo)} className="rounded-lg border bg-muted/20 p-3">
                    <p className="text-xs text-muted-foreground">{rotulo}</p>
                    <p className="text-lg font-semibold tabular-nums">{valor}</p>
                  </div>
                ))}
              </div>

              {quantitativo.avisos.length > 0 ? (
                <ul className="mb-3 list-disc space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 pl-6 text-sm text-amber-900 dark:text-amber-200">
                  {quantitativo.avisos.map((aviso) => <li key={aviso}>{aviso}</li>)}
                </ul>
              ) : null}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[1240px] text-sm">
                  <thead className="text-left text-muted-foreground">
                    <tr>
                      <th className="p-2">Prato do dia</th>
                      <th className="p-2">Seção</th>
                      <th className="p-2">% / porção</th>
                      <th className="p-2">Kg do dia</th>
                      <th className="p-2">Ficha</th>
                      <th className="p-2">Sobra pesada</th>
                      <th className="p-2">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linhasDoDia.map((linha) => {
                      const item: ItemMatriz = detalhe.itens.find((atual) => atual.id === linha.matrizItemId) ?? {
                        id: linha.matrizItemId,
                        secao: linha.secao as ItemMatriz["secao"],
                        posicao: linha.posicao,
                        tipo: "",
                        diaSemana: linha.diaSemana,
                        item: linha.item,
                        destinoSobra: null,
                      };
                      // Comprado também é dimensionado por porção por hóspede:
                      // a quantidade é a da compra, não a da produção.
                      const porcao = linha.grupo === "porcao_por_pax" || linha.grupo === "comprado";
                      const pesado = quantitativo.sobras[linha.matrizItemId];
                      return (
                        <tr key={linha.matrizItemId} className="border-t align-top">
                          <td className="p-2">
                            <input aria-label="Editar nome no cardápio" className={inputClass} defaultValue={linha.item} onBlur={(evento) => void editarItem(item, evento.target.value)} />
                            {item.comprado ? (
                              <span className="mt-1 inline-block rounded-full border px-2 py-0.5 text-xs text-muted-foreground">Comprado de fornecedor</span>
                            ) : null}
                            {linha.pendencias.length > 0 ? (
                              <span className="mt-1 block text-xs text-amber-700 dark:text-amber-300">{linha.pendencias[0]}</span>
                            ) : null}
                          </td>
                          <td className="p-2 text-xs text-muted-foreground">
                            <span>{ROTULOS_GRUPO[linha.grupo] ?? linha.grupo}</span>
                            <select
                              aria-label={`Classificação alimentar de ${linha.item}`}
                              className={`${inputClass} mt-1 min-w-[190px] text-xs`}
                              value={item.tipo}
                              onChange={(evento) => void editarClassificacao(item, evento.target.value)}
                            >
                              {!CLASSIFICACOES_MANUAIS.includes(item.tipo as typeof CLASSIFICACOES_MANUAIS[number])
                                ? <option value={item.tipo}>Automática · {item.tipo || "tipo original"}</option>
                                : null}
                              {CLASSIFICACOES_MANUAIS.map((classificacao) => (
                                <option key={classificacao} value={classificacao}>{classificacao}</option>
                              ))}
                            </select>
                            {linha.posicao ? ` · pos. ${linha.posicao}` : ""}
                            {linha.diaSemana === null ? " · todos os dias" : ""}
                          </td>
                          <td className="p-2">
                            {linha.grupo === "sem_gramatura" ? (
                              <span className="text-xs text-muted-foreground">—</span>
                            ) : porcao ? (
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                className={`${inputClass} w-24`}
                                defaultValue={linha.quantidadePorPax ?? ""}
                                onBlur={(evento) => {
                                  if (evento.target.value !== String(linha.quantidadePorPax ?? "")) {
                                    void editarCalculo(item, { quantidadePorPax: evento.target.value });
                                  }
                                }}
                              />
                            ) : (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.01"
                                  className={`${inputClass} w-20`}
                                  defaultValue={linha.porcentagem ?? ""}
                                  onBlur={(evento) => {
                                    if (evento.target.value !== String(linha.porcentagem ?? "")) {
                                      void editarCalculo(item, { porcentagem: evento.target.value });
                                    }
                                  }}
                                />
                                <span className="text-xs text-muted-foreground">%</span>
                              </div>
                            )}
                          </td>
                          <td className="p-2 tabular-nums">
                            {porcao ? (
                              <div className="min-w-24 space-y-1">
                                <p>{linha.quantidade} {linha.medida}</p>
                                <select
                                  aria-label={`Unidade de produção de ${linha.item}`}
                                  className={inputClass}
                                  value={item.medida ?? ""}
                                  disabled={!item.id}
                                  onChange={(evento) => void editarCalculo(item, { medida: evento.target.value || null })}
                                >
                                  <option value="">Usar unidade padrão</option>
                                  <option value="g">Gramas</option>
                                  <option value="kg">Quilos</option>
                                  <option value="unidade">Unidades</option>
                                  <option value="fatia">Fatias</option>
                                  <option value="porcao">Porções</option>
                                  <option value="litro">Litros</option>
                                  <option value="inteira">Peças inteiras</option>
                                </select>
                              </div>
                            ) : quilo(linha.quantidadeG)}
                          </td>
                          <td className="p-2">
                            <div className="min-w-[200px] space-y-1">
                              <select
                                className={inputClass}
                                value={item.comprado ? COMPRADO : item.fichaId ?? ""}
                                onChange={(evento) => void vincular(item, evento.target.value)}
                              >
                                <option value="">— Sem ficha —</option>
                                <option value={COMPRADO}>— Comprado de fornecedor (sem ficha) —</option>
                                {fichasOrdenadas.map((ficha) => (
                                  <option key={ficha.id} value={ficha.id}>{ficha.nome}{ficha.status !== "validada" ? ` (${ficha.status})` : ""}</option>
                                ))}
                              </select>
                              {item.comprado ? (
                                <>
                                  <select
                                    className={`${inputClass} text-xs`}
                                    value={item.insumoId ?? ""}
                                    onChange={(evento) => void vincularInsumo(item, evento.target.value)}
                                  >
                                    <option value="">— Sem insumo de compra —</option>
                                    {insumosOrdenados.map((insumo) => {
                                      const preco = insumo.precoUnitario === null || insumo.precoUnitario === undefined ? null : Number(insumo.precoUnitario);
                                      return (
                                        <option key={insumo.id} value={insumo.id}>
                                          {insumo.nome}{preco !== null && Number.isFinite(preco) ? ` · ${formatarMoeda(preco)}/${insumo.unidade}` : ""}
                                        </option>
                                      );
                                    })}
                                  </select>
                                  {!item.insumoId ? <span className="block text-xs text-muted-foreground">Sem insumo: a compra fica fora do custo.</span> : null}
                                </>
                              ) : null}
                            </div>
                          </td>
                          <td className="p-2">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min="0"
                                step="0.001"
                                placeholder="kg"
                                className={`${inputClass} w-20`}
                                value={sobraDraft[linha.matrizItemId] ?? ""}
                                onChange={(evento) => setSobraDraft((atual) => ({ ...atual, [linha.matrizItemId]: evento.target.value }))}
                              />
                              <button type="button" className={botaoClass} onClick={() => void registrarSobra(linha)}>Pesar</button>
                            </div>
                            {pesado ? <span className="mt-1 block text-xs text-muted-foreground">registrada: {pesado} kg</span> : null}
                          </td>
                          <td className="p-2">
                            <button type="button" className="rounded-md border px-2 py-1 text-xs text-destructive" onClick={() => void removerItem(item)}>Remover</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                {quantitativo.grupos.map((grupo) => (
                  <span
                    key={grupo.grupo}
                    className={`rounded-full border px-2 py-0.5 ${Math.abs(grupo.percentualTotal - 100) > 0.01 ? "border-amber-500/40 text-amber-700 dark:text-amber-300" : ""}`}
                  >
                    {ROTULOS_GRUPO[grupo.grupo] ?? grupo.grupo}: {grupo.percentualTotal.toLocaleString("pt-BR")}% · {quilo(grupo.totalG)}
                  {grupo.percentualTotal>0 && Math.abs(grupo.percentualTotal-100)>0.01 &&
                     !["comprado","porcao_por_pax","sem_gramatura"].includes(grupo.grupo) && (
                      <button type="button" className="ml-2 underline" disabled={processando} onClick={()=>{
                        const fatias=quantitativo.itens.filter(i=>i.grupo===grupo.grupo);
                        if(fatias.some(i=>i.porcentagem==null) || new Set(fatias.map(i=>i.secao+"|"+i.diaSemana)).size!==1){
                          setErro("Revise percentuais ausentes ou dias e seções diferentes antes de redistribuir.");
                          return;
                        }
                        if(window.confirm("Redistribuir proporcionalmente "+grupo.percentualTotal+"% para 100% em "+fatias.length+" pratos deste modelo? A alteração vale para as repetições do grupo.")){
                          void aplicarSugestoes(fatias.map(i=>({matrizItemId:i.matrizItemId,porcentagem:i.porcentagem!})),true);
                        }
                      }}>Redistribuir para 100%</button>
                    )}
                  </span>
                ))}
              </div>
            </>
          )}

          <div className="mt-4 grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-[130px_80px_1fr_1fr_auto] sm:items-end">
            <label className="text-xs font-medium">Seção
              <select className={inputClass} value={novaSecao} onChange={(evento) => setNovaSecao(evento.target.value as typeof novaSecao)}>
                {SECOES.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium">Posição
              <input className={inputClass} value={novoPosicao} onChange={(evento) => setNovoPosicao(evento.target.value)} placeholder="1" />
            </label>
            <label className="text-xs font-medium">Tipo
              <input className={inputClass} value={novoTipo} onChange={(evento) => setNovoTipo(evento.target.value)} placeholder="PROTEÍNA" />
            </label>
            <label className="text-xs font-medium">Prato
              <input className={inputClass} value={novoItem} onChange={(evento) => {setReceitaNova("");setNovoItem(evento.target.value);}} placeholder="Novo prato" />
            </label>
            <button type="button" className={botaoClass} disabled={processando || !novoItem.trim() || !novoTipo.trim()} onClick={() => void adicionarItem()}>Adicionar ao dia</button>
            <p className="text-xs text-muted-foreground sm:col-span-5">
              Entra em {DIAS.find((dia) => dia.dia === diaAtivo)?.nome}. Churrasco e saladas valem para todos os dias.
            </p>
          </div>

          <div className="mt-5 rounded-lg border border-dashed p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-medium">Ajuste sugerido pelo peso das sobras</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Compara o consumo real por hóspede com a gramatura do grupo, na janela de {sugestoes?.janelaDias ?? 60} dias.
                  A sugestão é do modelo inteiro, não só deste dia.
                </p>
              </div>
              <button type="button" className={botaoClass} onClick={() => void carregarSugestoes()}>Analisar sobras</button>
            </div>
            {sugestoes ? (
              <>
                {sugestoes.sugestoes.some((sugestao) => sugestao.status === "sugestao") ? (
                  <button
                    type="button"
                    className={`${botaoPrimarioClass} mt-3`}
                    disabled={processando}
                    onClick={() => void aplicarSugestoes(
                      sugestoes.sugestoes
                        .filter((sugestao) => sugestao.status === "sugestao" && sugestao.porcentagemSugerida !== null)
                        .map((sugestao) => ({ matrizItemId: sugestao.matrizItemId, porcentagem: sugestao.porcentagemSugerida as number })),
                    )}
                  >
                    Aplicar todas
                  </button>
                ) : null}
                <ul className="mt-3 space-y-2">
                  {sugestoes.sugestoes.slice(0, 40).map((sugestao) => (
                    <li key={sugestao.matrizItemId} className="rounded-md border p-2 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{sugestao.item}</span>
                        <span className="text-xs text-muted-foreground">
                          {sugestao.ocorrencias} pesagem(ns) · confiança {sugestao.confianca}
                        </span>
                      </div>
                      {sugestao.status === "sugestao" && sugestao.porcentagemSugerida !== null ? (
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span className="tabular-nums">{sugestao.porcentagemAtual}% → <strong>{sugestao.porcentagemSugerida}%</strong></span>
                          <button
                            type="button"
                            className={botaoClass}
                            disabled={processando}
                            onClick={() => void aplicarSugestoes([{ matrizItemId: sugestao.matrizItemId, porcentagem: sugestao.porcentagemSugerida as number }])}
                          >
                            Aplicar
                          </button>
                        </div>
                      ) : (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {sugestao.status === "dados_insuficientes"
                            ? "Faltam pesagens para sugerir."
                            : sugestao.status === "sem_gramatura"
                              ? "Grupo sem gramatura configurada."
                              : sugestao.status === "sem_percentual"
                                ? "Item sem percentual no modelo."
                                : "Dentro da faixa atual."}
                        </p>
                      )}
                      {sugestao.evidencias.length > 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">{sugestao.evidencias[0]}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>

          <div className="mt-5 rounded-lg border border-dashed p-3">
            <p className="text-sm font-medium">Criar um modelo novo a partir deste</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Copia os 7 dias, as seções, os percentuais e as fichas. Serve para a semana seguinte, para outro serviço
              (almoço → jantar) ou para uma variação sazonal. A cópia é independente: editar uma não altera a outra.
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_200px_auto] sm:items-end">
              <Campo label="Nome da cópia">
                <input className={inputClass} value={nomeDuplicar} onChange={(evento) => setNomeDuplicar(evento.target.value)} placeholder={`${detalhe.nome} — ${SERVICOS.find(([valor]) => valor === servicoDuplicar)?.[1] ?? ""}`} />
              </Campo>
              <Campo label="Serviço da cópia">
                <select className={inputClass} value={servicoDuplicar} onChange={(evento) => setServicoDuplicar(evento.target.value)}>
                  {SERVICOS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                </select>
              </Campo>
              <button type="button" className={botaoClass} disabled={processando} onClick={() => void duplicarMatriz()}>Criar modelo</button>
            </div>
          </div>
        </Card>
      ) : null}

    </AbPage>
  );
}

