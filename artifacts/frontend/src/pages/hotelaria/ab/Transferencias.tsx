import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarHorario, formatarMoeda, formatarNumero, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Posicao = { id: string; name: string; active: boolean };
type Insumo = { id: string; nome: string; unidade: string };
type Movimento = { id: string; insumoId: string; locationId: string; tipo: string; direcao: string; quantidade: string; unidade: string; valor: string | null; transferenciaId: string | null; createdAt: string; motivo: string | null };
type Linha = { insumoId: string; quantidade: string };

export default function Transferencias() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [posicoes, setPosicoes] = useState<Posicao[]>([]);
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [movimentos, setMovimentos] = useState<Movimento[]>([]);
  const [origem, setOrigem] = useState("");
  const [destino, setDestino] = useState("");
  const [motivo, setMotivo] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>([{ insumoId: "", quantidade: "" }]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const [pos, saldos, movs] = await Promise.all([
        abFetch<{ posicoes: Posicao[] }>(auth, "/estoque/posicoes"),
        abFetch<{ saldos: Array<{ insumoId: string; insumoNome: string; unidade: string }> }>(auth, "/estoque/saldos"),
        abFetch<{ movimentos: Movimento[] }>(auth, "/estoque/movimentos?limite=200"),
      ]);
      setPosicoes(pos.posicoes.filter((item) => item.active));
      const unicos = new Map<string, Insumo>();
      for (const saldo of saldos.saldos) unicos.set(saldo.insumoId, { id: saldo.insumoId, nome: saldo.insumoNome, unidade: saldo.unidade });
      setInsumos([...unicos.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
      setMovimentos(movs.movimentos.filter((item) => item.tipo.startsWith("transferencia")));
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

  async function transferir() {
    setErro(null);
    setAviso(null);
    setEnviando(true);
    try {
      const itens = linhas
        .filter((linha) => linha.insumoId && Number(linha.quantidade) > 0)
        .map((linha) => ({ insumoId: linha.insumoId, quantidade: Number(linha.quantidade) }));
      if (itens.length === 0) throw new Error("Informe ao menos um insumo e quantidade.");
      const resultado = await abFetch<{ transferenciaId: string; valorTotal: number }>(auth, "/estoque/transferencias", {
        method: "POST",
        body: JSON.stringify({ origemId: origem, destinoId: destino, motivo: motivo || null, itens }),
      });
      setAviso(`Transferência registrada (${resultado.transferenciaId.slice(0, 8)}): valor ${formatarMoeda(resultado.valorTotal)} preservado entre posições.`);
      setLinhas([{ insumoId: "", quantidade: "" }]);
      setMotivo("");
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <AbPage
      titulo="Transferências entre posições"
      descricao="Movimento atômico: sai da origem, entra no destino, quantidade e valor consolidados não mudam. Transferência não é consumo nem despesa."
      erro={erro}
      aviso={aviso}
      carregando={carregando && movimentos.length === 0}
      acoes={<button type="button" className={botaoClass} onClick={() => void carregar()} disabled={carregando}>Atualizar</button>}
    >
      <Card titulo="Nova transferência" descricao="A baixa usa lock da linha; saldo insuficiente retorna erro e nenhuma ponta é gravada.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Campo label="Origem">
            <select className={inputClass} value={origem} onChange={(event) => setOrigem(event.target.value)}>
              <option value="">Selecione</option>
              {posicoes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </Campo>
          <Campo label="Destino">
            <select className={inputClass} value={destino} onChange={(event) => setDestino(event.target.value)}>
              <option value="">Selecione</option>
              {posicoes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </Campo>
          <Campo label="Motivo" className="sm:col-span-2"><input className={inputClass} value={motivo} onChange={(event) => setMotivo(event.target.value)} placeholder="Reposição da cozinha, evento..." /></Campo>
        </div>

        <div className="mt-3 space-y-2">
          {linhas.map((linha, indice) => (
            <div key={indice} className="flex flex-wrap items-end gap-2">
              <Campo label={`Insumo ${indice + 1}`} className="min-w-56 flex-1">
                <select className={inputClass} value={linha.insumoId} onChange={(event) => setLinhas((lista) => lista.map((item, i) => i === indice ? { ...item, insumoId: event.target.value } : item))}>
                  <option value="">Selecione</option>
                  {insumos.map((item) => <option key={item.id} value={item.id}>{item.nome} ({item.unidade})</option>)}
                </select>
              </Campo>
              <Campo label="Quantidade" className="w-40">
                <input type="number" min={0} step="0.001" className={inputClass} value={linha.quantidade} onChange={(event) => setLinhas((lista) => lista.map((item, i) => i === indice ? { ...item, quantidade: event.target.value } : item))} />
              </Campo>
              <button type="button" className={botaoClass} onClick={() => setLinhas((lista) => lista.filter((_, i) => i !== indice))} disabled={linhas.length === 1}>Remover</button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={botaoClass} onClick={() => setLinhas((lista) => [...lista, { insumoId: "", quantidade: "" }])}>Adicionar insumo</button>
          <button type="button" className={botaoPrimarioClass} onClick={() => void transferir()} disabled={enviando || !origem || !destino || origem === destino}>Confirmar transferência</button>
        </div>
      </Card>

      <Card titulo="Transferências recentes" descricao="Cada transferência tem duas pontas no razão; o total consolidado é zero.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Data/hora</th><th className="p-2">Tipo</th><th className="p-2">Quantidade</th><th className="p-2">Valor</th><th className="p-2">Grupo</th></tr></thead>
            <tbody>
              {movimentos.map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="p-2">{formatarHorario(item.createdAt)}</td>
                  <td className="p-2">{item.tipo === "transferencia_saida" ? "Saída" : "Entrada"}</td>
                  <td className="p-2 tabular-nums">{formatarNumero(Number(item.quantidade), 3)} {item.unidade}</td>
                  <td className="p-2 tabular-nums">{formatarMoeda(item.valor === null ? null : Number(item.valor))}</td>
                  <td className="p-2 text-xs text-muted-foreground">{item.transferenciaId?.slice(0, 8) ?? "—"}</td>
                </tr>
              ))}
              {movimentos.length === 0 && <TabelaVazia colunas={5} mensagem="Nenhuma transferência registrada." />}
            </tbody>
          </table>
        </div>
      </Card>
    </AbPage>
  );
}
