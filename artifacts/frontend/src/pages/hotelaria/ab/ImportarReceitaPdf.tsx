import { useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { FileUp, Loader2, Save } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

/**
 * Importação de receita por PDF.
 *
 * A IA lê o documento e devolve uma proposta. Nada é gravado até o operador
 * revisar rendimento, insumos e modo de preparo e confirmar. Campo que a IA
 * não achou aparece vazio — nunca preenchido com zero.
 */

type Insumo = {
  nome: string;
  unidadeBase: "g" | "ml" | "un";
  quantidadePorPorcao: number | null;
  fatorCorrecao: number;
  observacao: string | null;
};

type Equipamento = { nome: string; programa?: string | null; temperaturaC?: number | null; tempoMin?: number | null };

type Receita = {
  codigo: string | null;
  nome: string;
  categoria: string | null;
  descricao: string | null;
  rendimentoPorcoes: number | null;
  pesoFinalG: number | null;
  pesoPorcaoG: number | null;
  modoPreparo: string;
  observacoes: string | null;
  ingredientes: Insumo[];
  equipamentos: Equipamento[];
};

type Previa = {
  receita: Receita;
  pendencias: string[];
  avisos: string[];
  meta: { confianca: number | null; tokensSaida?: number };
  origemHash: string;
  documentoOriginal: string;
};

function numeroOuNulo(valor: string): number | null {
  const limpo = valor.trim().replace(",", ".");
  if (!limpo) return null;
  const numero = Number(limpo);
  return Number.isFinite(numero) ? numero : null;
}

export default function ImportarReceitaPdf() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const entrada = useRef<HTMLInputElement>(null);

  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [fichaId, setFichaId] = useState<string | null>(null);
  const [sobrescrever, setSobrescrever] = useState(false);

  function atualizarReceita(mudanca: Partial<Receita>) {
    setPrevia((atual) => (atual ? { ...atual, receita: { ...atual.receita, ...mudanca } } : atual));
  }

  function atualizarInsumo(indice: number, mudanca: Partial<Insumo>) {
    setPrevia((atual) => {
      if (!atual) return atual;
      const ingredientes = atual.receita.ingredientes.map((item, i) => (i === indice ? { ...item, ...mudanca } : item));
      return { ...atual, receita: { ...atual.receita, ingredientes } };
    });
  }

  async function ler() {
    if (!arquivo) return;
    setErro(null);
    setAviso(null);
    setFichaId(null);
    setCarregando(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
        reader.readAsDataURL(arquivo);
      });
      const resposta = await abFetch<Previa>(auth, "/receitas/importar-pdf/previa", {
        method: "POST",
        body: JSON.stringify({ arquivoBase64: base64, nomeArquivo: arquivo.name }),
      });
      setPrevia(resposta);
      setAviso("PDF lido. Revise os campos e as pendências antes de gravar. Nada foi salvo ainda.");
    } catch (falha) {
      setErro(mensagemApi(falha));
      setPrevia(null);
    } finally {
      setCarregando(false);
    }
  }

  async function gravar() {
    if (!previa) return;
    setErro(null);
    setAviso(null);
    const semQuantidade = previa.receita.ingredientes.filter((item) => !item.quantidadePorPorcao || item.quantidadePorPorcao <= 0);
    if (semQuantidade.length > 0) {
      setErro(`Preencha a quantidade por porção de: ${semQuantidade.map((item) => item.nome).join(", ")}.`);
      return;
    }
    if (!previa.receita.rendimentoPorcoes || previa.receita.rendimentoPorcoes <= 0) {
      setErro("Informe o rendimento em porções.");
      return;
    }
    setSalvando(true);
    try {
      const resposta = await abFetch<{ fichaId: string; criada: boolean; pendencias: string[] }>(auth, "/receitas/importar-pdf", {
        method: "POST",
        body: JSON.stringify({
          receita: {
            ...previa.receita,
            ingredientes: previa.receita.ingredientes.map((item) => ({
              nome: item.nome,
              unidadeBase: item.unidadeBase,
              quantidadePorPorcao: item.quantidadePorPorcao,
              fatorCorrecao: item.fatorCorrecao || 1,
              observacao: item.observacao,
            })),
          },
          documentoOriginal: previa.documentoOriginal,
          origemHash: previa.origemHash,
          sobrescreverValidada: sobrescrever,
        }),
      });
      setFichaId(resposta.fichaId);
      setAviso(`${resposta.criada ? "Ficha criada" : "Ficha atualizada"} como PENDENTE. ${resposta.pendencias.length ? resposta.pendencias.join(" ") : "Revise e valide na ficha técnica."}`);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <AbPage
      titulo="Importar receita por PDF"
      descricao="A IA lê o documento e propõe a ficha técnica. A gravação só acontece após sua revisão; a ficha nasce pendente e não gera compra até validação técnica."
      erro={erro}
      aviso={aviso}
      carregando={carregando && !previa}
      acoes={<Link href="/hotelaria/restaurante/catalogo" className={botaoClass}>Catálogo 04–40</Link>}
    >
      <Card titulo="1. Selecionar o PDF" descricao="Aceita PDF digital ou digitalizado. Limite de 12 MB.">
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="Arquivo PDF">
            <input
              ref={entrada}
              type="file"
              accept="application/pdf,.pdf"
              className={inputClass}
              onChange={(evento) => {
                setArquivo(evento.target.files?.[0] ?? null);
                setPrevia(null);
                setFichaId(null);
                setErro(null);
                setAviso(null);
              }}
            />
          </Campo>
          <button type="button" className={botaoPrimarioClass} disabled={!arquivo || carregando} onClick={() => void ler()}>
            {carregando ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <FileUp className="mr-1 inline h-4 w-4" />}
            {carregando ? "Lendo PDF…" : "Ler e interpretar"}
          </button>
          {arquivo ? <p className="pb-2 text-xs text-muted-foreground">{arquivo.name} · {(arquivo.size / 1024).toFixed(0)} KB</p> : null}
        </div>
      </Card>

      {previa ? (
        <>
          <Card
            titulo="2. Revisar a leitura"
            descricao={`Confiança da leitura: ${previa.meta.confianca === null ? "não informada" : `${Math.round(previa.meta.confianca * 100)}%`}. Corrija o que estiver divergente do documento.`}
            acoes={
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={sobrescrever} onChange={(evento) => setSobrescrever(evento.target.checked)} />
                  Sobrescrever ficha validada
                </label>
                <button type="button" className={botaoPrimarioClass} disabled={salvando} onClick={() => void gravar()}>
                  <Save className="mr-1 inline h-4 w-4" /> {salvando ? "Gravando…" : "Confirmar e gravar"}
                </button>
              </div>
            }
          >
            {previa.pendencias.length > 0 ? (
              <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-medium">Pendências apontadas — não serão preenchidas automaticamente:</p>
                <ul className="mt-1 list-disc pl-5">{previa.pendencias.map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
            ) : null}
            {previa.avisos.length > 0 ? (
              <ul className="mb-4 list-disc rounded-lg border bg-muted/30 p-3 pl-8 text-sm text-muted-foreground">
                {previa.avisos.map((item) => <li key={item}>{item}</li>)}
              </ul>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Campo label="Código"><input className={inputClass} value={previa.receita.codigo ?? ""} onChange={(e) => atualizarReceita({ codigo: e.target.value || null })} /></Campo>
              <Campo label="Nome"><input className={inputClass} value={previa.receita.nome} onChange={(e) => atualizarReceita({ nome: e.target.value })} /></Campo>
              <Campo label="Categoria"><input className={inputClass} value={previa.receita.categoria ?? ""} onChange={(e) => atualizarReceita({ categoria: e.target.value || null })} /></Campo>
              <Campo label="Rendimento (porções)"><input type="number" min={1} className={inputClass} value={previa.receita.rendimentoPorcoes ?? ""} onChange={(e) => atualizarReceita({ rendimentoPorcoes: numeroOuNulo(e.target.value) })} /></Campo>
              <Campo label="Peso final (g)"><input type="number" min={0} className={inputClass} value={previa.receita.pesoFinalG ?? ""} onChange={(e) => atualizarReceita({ pesoFinalG: numeroOuNulo(e.target.value) })} /></Campo>
              <Campo label="Peso por porção (g)"><input type="number" min={0} className={inputClass} value={previa.receita.pesoPorcaoG ?? ""} onChange={(e) => atualizarReceita({ pesoPorcaoG: numeroOuNulo(e.target.value) })} /></Campo>
            </div>

            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-medium">Ingredientes (quantidade por porção)</h3>
                <button type="button" className={botaoClass} onClick={() => atualizarReceita({ ingredientes: [...previa.receita.ingredientes, { nome: "", unidadeBase: "g", quantidadePorPorcao: null, fatorCorrecao: 1, observacao: null }] })}>Adicionar</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-sm">
                  <thead className="text-left text-muted-foreground">
                    <tr><th className="p-2">Ingrediente</th><th className="p-2">Qtd/porção</th><th className="p-2">Unidade</th><th className="p-2">Fator</th><th className="p-2">Observação do documento</th><th className="p-2"></th></tr>
                  </thead>
                  <tbody>
                    {previa.receita.ingredientes.length === 0 ? <TabelaVazia colunas={6} mensagem="Nenhum ingrediente lido. Adicione manualmente o que está no PDF." /> : previa.receita.ingredientes.map((item, indice) => (
                      <tr key={`${indice}-${item.nome}`} className="border-t align-top">
                        <td className="p-2"><input className={inputClass} value={item.nome} onChange={(e) => atualizarInsumo(indice, { nome: e.target.value })} /></td>
                        <td className="p-2"><input type="number" min={0} step="any" className={`${inputClass} w-28`} value={item.quantidadePorPorcao ?? ""} onChange={(e) => atualizarInsumo(indice, { quantidadePorPorcao: numeroOuNulo(e.target.value) })} /></td>
                        <td className="p-2">
                          <select className={inputClass} value={item.unidadeBase} onChange={(e) => atualizarInsumo(indice, { unidadeBase: e.target.value as Insumo["unidadeBase"] })}>
                            <option value="g">g</option><option value="ml">ml</option><option value="un">un</option>
                          </select>
                        </td>
                        <td className="p-2"><input type="number" min={1} step="any" className={`${inputClass} w-24`} value={item.fatorCorrecao} onChange={(e) => atualizarInsumo(indice, { fatorCorrecao: numeroOuNulo(e.target.value) ?? 1 })} /></td>
                        <td className="p-2 text-xs text-muted-foreground">{item.observacao ?? "—"}</td>
                        <td className="p-2"><button type="button" className="text-sm text-red-600" onClick={() => atualizarReceita({ ingredientes: previa.receita.ingredientes.filter((_, i) => i !== indice) })}>Remover</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              <Campo label="Modo de preparo" dica="Preserve as etapas do documento; ajuste apenas o que estiver ilegível.">
                <textarea className={`${inputClass} min-h-[220px]`} value={previa.receita.modoPreparo} onChange={(e) => atualizarReceita({ modoPreparo: e.target.value })} />
              </Campo>
              <div className="space-y-3">
                <Campo label="Observações / alergênicos / conservação">
                  <textarea className={`${inputClass} min-h-[140px]`} value={previa.receita.observacoes ?? ""} onChange={(e) => atualizarReceita({ observacoes: e.target.value || null })} />
                </Campo>
                <div className="rounded-lg border p-3 text-sm">
                  <p className="font-medium">Equipamentos citados</p>
                  {previa.receita.equipamentos.length === 0 ? <p className="text-muted-foreground">Nenhum equipamento citado.</p> : (
                    <ul className="mt-1 list-disc pl-5">
                      {previa.receita.equipamentos.map((item) => (
                        <li key={item.nome}>{item.nome}{item.programa ? ` · ${item.programa}` : ""}{item.temperaturaC ? ` · ${item.temperaturaC} °C` : ""}{item.tempoMin ? ` · ${item.tempoMin} min` : ""}</li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-2 text-xs text-muted-foreground">Só equipamentos já cadastrados serão vinculados; os demais ficam como pendência.</p>
                </div>
              </div>
            </div>
          </Card>

          {fichaId ? (
            <Card titulo="3. Ficha gravada" descricao="A ficha está pendente. Revise ingredientes, rendimento e modo de preparo e valide como responsável técnico.">
              <Link href={`/hotelaria/restaurante/receitas?ficha=${fichaId}`} className={botaoPrimarioClass}>Abrir ficha técnica</Link>
            </Card>
          ) : null}
        </>
      ) : null}
    </AbPage>
  );
}
