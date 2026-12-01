import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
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
  resumo: { itens: number; vinculados: number; buffet: number; churrasco: number; saladas: number; refeitorio: number };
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
  ["evento", "Evento"],
] as const;

const SECOES = [
  ["buffet", "Buffet"],
  ["churrasco", "Churrasco"],
  ["saladas", "Saladas"],
  ["refeitorio", "Refeitório"],
] as const;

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

  const [texto, setTexto] = useState("");
  const [nome, setNome] = useState("Matriz semanal");
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [matrizes, setMatrizes] = useState<MatrizResumo[]>([]);
  const [detalhe, setDetalhe] = useState<MatrizDetalhe | null>(null);
  const [fichas, setFichas] = useState<Ficha[]>([]);
  const [secao, setSecao] = useState<(typeof SECOES)[number][0]>("buffet");
  const [servico, setServico] = useState<string>("almoco");
  const [servicoDuplicar, setServicoDuplicar] = useState<string>("jantar");
  const [nomeDuplicar, setNomeDuplicar] = useState<string>("");
  const [dataGeracao, setDataGeracao] = useState("");
  const [novoDia, setNovoDia] = useState(1);
  const [novoPosicao, setNovoPosicao] = useState("");
  const [novoTipo, setNovoTipo] = useState("");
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
    ]).finally(() => setCarregando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId]);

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

  async function abrir(id: string) {
    setErro(null);
    setAviso(null);
    try {
      const resposta = await abFetch<MatrizDetalhe>(auth, `/cardapios/matrizes/${id}`);
      setDetalhe(resposta);
      setSecao("buffet");
      if (resposta.servico !== "outro") setServico(resposta.servico);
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
      setAviso(`Finalidade confirmada como ${SERVICOS.find(([valor]) => valor === servico)?.[1] ?? servico}.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setProcessando(false);
    }
  }

  async function vincular(item: ItemMatriz, fichaId: string) {
    if (!detalhe || !item.id) return;
    setErro(null);
    setAviso(null);
    try {
      const resposta = await abFetch<{ ficha: Ficha | null; aviso: string | null }>(
        auth,
        `/cardapios/matrizes/${detalhe.id}/itens/${item.id}`,
        { method: "PATCH", body: JSON.stringify({ fichaId: fichaId || null }) },
      );
      setDetalhe({
        ...detalhe,
        itens: detalhe.itens.map((atual) => (atual.id === item.id ? { ...atual, fichaId: fichaId || null } : atual)),
      });
      setAviso(resposta.aviso ?? (fichaId ? `Ficha vinculada a "${item.item}".` : "Vínculo removido."));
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
    if (!window.confirm(`Remover "${item.item}" desta matriz?`)) return;
    setErro(null);
    try {
      await abFetch(auth, `/cardapios/matrizes/${detalhe.id}/itens/${item.id}`, { method: "DELETE" });
      setDetalhe({ ...detalhe, itens: detalhe.itens.filter((atual) => atual.id !== item.id) });
      setAviso(`"${item.item}" removido da matriz.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function adicionarItem() {
    if (!detalhe || !novoItem.trim() || !novoTipo.trim()) return;
    setErro(null);
    try {
      const resposta = await abFetch<{ item: ItemMatriz }>(auth, `/cardapios/matrizes/${detalhe.id}/itens`, {
        method: "POST",
        body: JSON.stringify({
          secao,
          diaSemana: novoDia,
          posicao: novoPosicao.trim() || null,
          tipo: novoTipo.trim(),
          item: novoItem.trim(),
        }),
      });
      setDetalhe({ ...detalhe, itens: [...detalhe.itens, resposta.item] });
      setNovoItem("");
      setAviso(`"${resposta.item.item}" adicionado à matriz.`);
    } catch (falha) {
      setErro(mensagemApi(falha));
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

  return (
    <AbPage
      titulo="Matriz semanal de cardápio"
      descricao="Importe a planilha do hotel preservando o texto original. A matriz nasce como rascunho e não presume se é almoço, jantar ou semana alternada."
      erro={erro}
      aviso={aviso}
      carregando={carregando}
    >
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

      <Card titulo="Matrizes cadastradas" descricao="Rascunho não gera cardápio nem compra. Confirme a finalidade para liberar a geração.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th className="p-2">Nome</th><th className="p-2">Origem</th><th className="p-2">Serviço</th><th className="p-2">Status</th><th className="p-2">Itens</th><th className="p-2">Fichas vinculadas</th><th className="p-2">Criada em</th><th className="p-2">Ação</th></tr>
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
                  <td className="p-2 tabular-nums">{matriz.resumo.vinculados}/{matriz.resumo.itens}</td>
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
          titulo={`3. ${detalhe.nome}`}
          descricao="Vincule cada prato à ficha técnica aprovada. Item sem ficha fica pendente e não entra no cardápio gerado."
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
          <div className="mb-3 flex flex-wrap gap-2">
            {SECOES.map(([valor, rotulo]) => (
              <button key={valor} type="button" className={`${botaoClass} ${secao === valor ? "bg-primary text-primary-foreground" : ""}`} onClick={() => setSecao(valor)}>
                {rotulo}
              </button>
            ))}
          </div>

          <div className="mb-3 grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-[110px_90px_1fr_1fr_auto] sm:items-end">
            <label className="text-xs font-medium">Dia
              <select className={inputClass} value={novoDia} onChange={(e) => setNovoDia(Number(e.target.value))}>
                {DIAS.map((dia) => <option key={dia.dia} value={dia.dia}>{dia.nome}</option>)}
              </select>
            </label>
            <label className="text-xs font-medium">Posição
              <input className={inputClass} value={novoPosicao} onChange={(e) => setNovoPosicao(e.target.value)} placeholder="1" />
            </label>
            <label className="text-xs font-medium">Tipo
              <input className={inputClass} value={novoTipo} onChange={(e) => setNovoTipo(e.target.value)} placeholder="PROTEÍNA" />
            </label>
            <label className="text-xs font-medium">Prato
              <input className={inputClass} value={novoItem} onChange={(e) => setNovoItem(e.target.value)} placeholder="Novo prato" />
            </label>
            <button type="button" className={botaoClass} disabled={processando || !novoItem.trim() || !novoTipo.trim()} onClick={() => void adicionarItem()}>Adicionar</button>
          </div>

          {secao === "buffet" || secao === "refeitorio" ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1200px] text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr><th className="p-2">Dia</th><th className="p-2">Pos.</th><th className="p-2">Tipo</th><th className="p-2">Prato no documento</th><th className="p-2">Ficha vinculada</th><th className="p-2">Ações</th></tr>
                </thead>
                <tbody>
                  {detalhe.itens.filter((item) => item.secao === secao).map((item) => (
                    <tr key={item.id ?? `${item.diaSemana}-${item.posicao}-${item.item}`} className="border-t align-top">
                      <td className="p-2">{DIAS.find((dia) => dia.dia === item.diaSemana)?.nome ?? "—"}</td>
                      <td className="p-2 font-mono">{item.posicao ?? "—"}</td>
                      <td className="p-2 text-muted-foreground">{item.tipo}</td>
                      <td className="p-2">
                        <input className={inputClass} defaultValue={item.item} onBlur={(evento) => void editarItem(item, evento.target.value)} />
                      </td>
                      <td className="p-2">
                        <select className={inputClass} value={item.fichaId ?? ""} onChange={(evento) => void vincular(item, evento.target.value)}>
                          <option value="">— Sem ficha —</option>
                          {fichasOrdenadas.map((ficha) => (
                            <option key={ficha.id} value={ficha.id}>{ficha.nome}{ficha.status !== "validada" ? ` (${ficha.status})` : ""}</option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2">
                        <button type="button" className="rounded-md border px-2 py-1 text-xs text-destructive" onClick={() => void removerItem(item)}>Remover</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <MatrizTabela itens={detalhe.itens} secao={secao} />
          )}

          <div className="mt-5 rounded-lg border border-dashed p-3">
            <p className="text-sm font-medium">Duplicar esta matriz para outro serviço</p>
            <p className="mt-1 text-xs text-muted-foreground">Use quando o mesmo cardápio semanal serve para almoço e jantar (ou café). A cópia é independente: editar uma não altera a outra.</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_200px_auto] sm:items-end">
              <Campo label="Nome da cópia">
                <input className={inputClass} value={nomeDuplicar} onChange={(evento) => setNomeDuplicar(evento.target.value)} placeholder={`${detalhe.nome} — ${SERVICOS.find(([valor]) => valor === servicoDuplicar)?.[1] ?? ""}`} />
              </Campo>
              <Campo label="Serviço da cópia">
                <select className={inputClass} value={servicoDuplicar} onChange={(evento) => setServicoDuplicar(evento.target.value)}>
                  {SERVICOS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                </select>
              </Campo>
              <button type="button" className={botaoClass} disabled={processando} onClick={() => void duplicarMatriz()}>Duplicar matriz</button>
            </div>
          </div>
        </Card>
      ) : null}
    </AbPage>
  );
}
