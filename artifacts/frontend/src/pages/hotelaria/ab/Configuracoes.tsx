import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarMoeda, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Definicao = {
  chave: string;
  grupo: string;
  tipo: "numero" | "texto" | "booleano";
  descricao: string;
  unidade?: string;
  min?: number;
  max?: number;
  padrao: number | string | boolean | null;
  porServico: boolean;
};

type Resposta = {
  catalogo: Definicao[];
  parametros: { valores: Record<string, number | string | boolean | null>; porServico: Record<string, Record<string, number | string | boolean | null>>; pendencias: string[] };
  linhas: Array<{ chave: string; servico: string | null; valor: unknown; atualizadoEm: string }>;
  centrosCusto: Array<{ id: string; nome: string; tipo: string; ativo: boolean }>;
  receitaAtribuicao: Array<{ id: string; pensionamento: string; valorPessoaDia: string; vigenciaInicio: string; vigenciaFim: string | null; ativo: boolean }>;
  moduloHabilitado: boolean;
};

const SERVICOS = [
  ["cafe_manha", "Café da manhã"],
  ["almoco", "Almoço"],
  ["jantar", "Jantar"],
  ["lanche_manha", "Lanche da manhã"],
  ["lanche_tarde", "Lanche da tarde"],
  ["refeitorio", "Refeitório"],
  ["evento", "Eventos"],
] as const;

const TIPOS_CENTRO = ["cozinha", "restaurante", "cafe_manha", "almoco", "jantar", "lanches", "refeitorio", "confeitaria", "bar", "quiosque", "eventos", "operacional", "outro"] as const;

export default function Configuracoes({ grupos, titulo, descricao }: { grupos?: string[]; titulo?: string; descricao?: string }) {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const [dados, setDados] = useState<Resposta | null>(null);
  const [servico, setServico] = useState("");
  const [rascunho, setRascunho] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [centro, setCentro] = useState({ nome: "", tipo: "cozinha" });
  const [receita, setReceita] = useState({ pensionamento: "", valorPessoaDia: "", vigenciaInicio: new Date().toISOString().slice(0, 10) });

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await abFetch<Resposta>(auth, "/configuracoes"));
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId]);

  function valorAtual(chave: string): string {
    if (rascunho[`${servico}|${chave}`] !== undefined) return rascunho[`${servico}|${chave}`]!;
    const porServico = servico ? dados?.parametros.porServico[servico]?.[chave] : undefined;
    const valor = porServico !== undefined ? porServico : dados?.parametros.valores[chave];
    return valor === null || valor === undefined ? "" : String(valor);
  }

  async function salvar(chave: string, valorBruto: string, tipo: Definicao["tipo"]) {
    setErro(null);
    setAviso(null);
    try {
      let valor: number | string | boolean = valorBruto;
      if (tipo === "numero") {
        if (valorBruto.trim() === "") throw new Error("Informe um número.");
        valor = Number(valorBruto.replace(",", "."));
      }
      if (tipo === "booleano") valor = valorBruto === "true";
      await abFetch(auth, "/configuracoes/parametros", {
        method: "PUT",
        body: JSON.stringify({ chave, servico: servico || null, valor }),
      });
      setAviso(`Parâmetro ${chave} salvo${servico ? ` para ${servico}` : ""}. Alteração registrada no histórico.`);
      setRascunho((atual) => {
        const copia = { ...atual };
        delete copia[`${servico}|${chave}`];
        return copia;
      });
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function adicionarCentro() {
    setErro(null);
    try {
      await abFetch(auth, "/centros-custo", { method: "POST", body: JSON.stringify(centro) });
      setCentro({ nome: "", tipo: "cozinha" });
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function adicionarReceita() {
    setErro(null);
    try {
      await abFetch(auth, "/receita-atribuicao", {
        method: "POST",
        body: JSON.stringify({ pensionamento: receita.pensionamento, valorPessoaDia: Number(receita.valorPessoaDia), vigenciaInicio: receita.vigenciaInicio }),
      });
      setAviso("Valor de alimentação por pensionamento registrado com vigência.");
      setReceita({ pensionamento: "", valorPessoaDia: "", vigenciaInicio: new Date().toISOString().slice(0, 10) });
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function alternarModulo(habilitado: boolean) {
    setErro(null);
    try {
      await abFetch(auth, "/modulo", { method: "PUT", body: JSON.stringify({ habilitado }) });
      setAviso(habilitado ? "Módulo habilitado para este hotel." : "Módulo desabilitado para este hotel (dados preservados).");
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  const definicoes = (dados?.catalogo ?? []).filter((item) => !grupos || grupos.includes(item.grupo));

  return (
    <AbPage
      titulo={titulo ?? "Parâmetros e metas do restaurante"}
      descricao={descricao ?? "Cada parâmetro é salvo por hotel (e por serviço quando aplicável), com histórico de alterações. O motor usa exatamente estes valores."}
      erro={erro}
      aviso={aviso}
      carregando={carregando && !dados}
    >
      <Card titulo="Escopo" descricao="Sem serviço selecionado, o valor vale para o hotel todo; com serviço, sobrescreve apenas aquele serviço.">
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="Serviço">
            <select className={inputClass} value={servico} onChange={(event) => setServico(event.target.value)}>
              <option value="">Hotel (padrão)</option>
              {SERVICOS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
            </select>
          </Campo>
          {dados && !dados.moduloHabilitado && <p className="text-sm text-amber-700 dark:text-amber-300">Módulo desabilitado para o hotel.</p>}
        </div>
        {dados && dados.parametros.pendencias.length > 0 && (
          <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
            <p className="font-medium">Pendências de configuração</p>
            <ul className="mt-1 list-disc pl-5">{dados.parametros.pendencias.slice(0, 10).map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        )}
      </Card>

      {Object.entries(
        definicoes.reduce<Record<string, Definicao[]>>((acc, item) => ({ ...acc, [item.grupo]: [...(acc[item.grupo] ?? []), item] }), {}),
      ).map(([grupo, itens]) => (
        <Card key={grupo} titulo={grupo.charAt(0).toUpperCase() + grupo.slice(1)} descricao="Valor vazio significa “não configurado” — o motor não presume número.">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {itens.map((item) => {
              const desabilitado = servico !== "" && !item.porServico;
              const valor = valorAtual(item.chave);
              return (
                <div key={item.chave} className={`rounded-lg border p-3 ${desabilitado ? "opacity-60" : ""}`}>
                  <p className="text-sm font-medium">{item.descricao}</p>
                  <p className="text-xs text-muted-foreground">{item.chave}{item.unidade ? ` · ${item.unidade}` : ""}{item.padrao !== null ? ` · padrão ${String(item.padrao)}` : " · sem padrão"}</p>
                  <div className="mt-2 flex gap-2">
                    {item.tipo === "booleano" ? (
                      <select
                        className={inputClass}
                        value={valor || String(item.padrao ?? "")}
                        disabled={desabilitado}
                        onChange={(event) => setRascunho((atual) => ({ ...atual, [`${servico}|${item.chave}`]: event.target.value }))}
                      >
                        <option value="true">Sim</option>
                        <option value="false">Não</option>
                      </select>
                    ) : (
                      <input
                        type={item.tipo === "numero" ? "number" : "text"}
                        min={item.min}
                        max={item.max}
                        step={item.tipo === "numero" ? "any" : undefined}
                        className={inputClass}
                        value={valor}
                        disabled={desabilitado}
                        placeholder={item.padrao === null ? "Não configurado" : String(item.padrao)}
                        onChange={(event) => setRascunho((atual) => ({ ...atual, [`${servico}|${item.chave}`]: event.target.value }))}
                      />
                    )}
                    <button type="button" className={botaoClass} disabled={desabilitado || valor === ""} onClick={() => void salvar(item.chave, valor, item.tipo)}>Salvar</button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ))}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card titulo="Centros de custo" descricao="Centro de custo diz quem paga; posição de estoque diz onde está.">
          <div className="flex flex-wrap items-end gap-2">
            <Campo label="Nome" className="min-w-40 flex-1"><input className={inputClass} value={centro.nome} onChange={(event) => setCentro({ ...centro, nome: event.target.value })} /></Campo>
            <Campo label="Tipo">
              <select className={inputClass} value={centro.tipo} onChange={(event) => setCentro({ ...centro, tipo: event.target.value })}>
                {TIPOS_CENTRO.map((tipo) => <option key={tipo} value={tipo}>{tipo}</option>)}
              </select>
            </Campo>
            <button type="button" className={botaoPrimarioClass} onClick={() => void adicionarCentro()} disabled={!centro.nome.trim()}>Adicionar</button>
          </div>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Nome</th><th className="p-2">Tipo</th><th className="p-2">Ativo</th></tr></thead>
            <tbody>
              {(dados?.centrosCusto ?? []).map((item) => <tr key={item.id} className="border-t"><td className="p-2">{item.nome}</td><td className="p-2">{item.tipo}</td><td className="p-2">{item.ativo ? "Sim" : "Não"}</td></tr>)}
              {(dados?.centrosCusto ?? []).length === 0 && <TabelaVazia colunas={3} mensagem="Nenhum centro de custo cadastrado." />}
            </tbody>
          </table>
        </Card>

        <Card titulo="Receita atribuível à alimentação" descricao="Parcela da diária por pensionamento. Nunca usamos o valor cheio da diária como receita do restaurante.">
          <div className="grid gap-2 sm:grid-cols-4">
            <Campo label="Pensionamento" className="sm:col-span-2"><input className={inputClass} value={receita.pensionamento} onChange={(event) => setReceita({ ...receita, pensionamento: event.target.value })} placeholder="pensao_completa" /></Campo>
            <Campo label="R$/pessoa-dia"><input type="number" min={0} step="0.01" className={inputClass} value={receita.valorPessoaDia} onChange={(event) => setReceita({ ...receita, valorPessoaDia: event.target.value })} /></Campo>
            <Campo label="Vigência"><input type="date" className={inputClass} value={receita.vigenciaInicio} onChange={(event) => setReceita({ ...receita, vigenciaInicio: event.target.value })} /></Campo>
          </div>
          <button type="button" className={`${botaoPrimarioClass} mt-2`} onClick={() => void adicionarReceita()} disabled={!receita.pensionamento || !receita.valorPessoaDia}>Registrar valor</button>
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Pensionamento</th><th className="p-2">Valor</th><th className="p-2">Vigência</th><th className="p-2">Ativo</th></tr></thead>
            <tbody>
              {(dados?.receitaAtribuicao ?? []).map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="p-2">{item.pensionamento}</td>
                  <td className="p-2 tabular-nums">{formatarMoeda(Number(item.valorPessoaDia))}</td>
                  <td className="p-2">{formatarDataBR(item.vigenciaInicio)}{item.vigenciaFim ? ` a ${formatarDataBR(item.vigenciaFim)}` : ""}</td>
                  <td className="p-2">{item.ativo ? "Sim" : "Não"}</td>
                </tr>
              ))}
              {(dados?.receitaAtribuicao ?? []).length === 0 && <TabelaVazia colunas={4} mensagem="Sem valor configurado: CMV% fica não apurado." />}
            </tbody>
          </table>
        </Card>
      </div>

      <Card titulo="Disponibilidade do módulo" descricao="Superadministrador ou administrador do hotel pode habilitar/desabilitar sem apagar dados.">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">Situação atual: <strong>{dados?.moduloHabilitado ? "habilitado" : "desabilitado"}</strong></p>
          <button type="button" className={botaoClass} onClick={() => void alternarModulo(!dados?.moduloHabilitado)}>Alternar disponibilidade</button>
        </div>
      </Card>
    </AbPage>
  );
}
