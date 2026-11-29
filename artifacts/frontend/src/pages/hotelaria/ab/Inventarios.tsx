import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarMoeda, formatarNumero, hojeISO, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Inventario = { id: string; locationId: string; data: string; cego: boolean; status: string; responsavel: string | null };
type Item = { id: string; insumoId: string; insumoNome: string; unidade: string; saldoSistema: string | null; saldoContado: string | null; divergencia: string | null; custoUnitario: string | null };

export default function Inventarios() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [posicoes, setPosicoes] = useState<Array<{ id: string; name: string }>>([]);
  const [inventarios, setInventarios] = useState<Inventario[]>([]);
  const [selecionado, setSelecionado] = useState<Inventario | null>(null);
  const [itens, setItens] = useState<Item[]>([]);
  const [contagem, setContagem] = useState<Record<string, string>>({});
  const [locationId, setLocationId] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const [pos, inv] = await Promise.all([
        abFetch<{ posicoes: Array<{ id: string; name: string }> }>(auth, "/estoque/posicoes"),
        abFetch<{ inventarios: Inventario[] }>(auth, "/estoque/inventarios"),
      ]);
      setPosicoes(pos.posicoes);
      setInventarios(inv.inventarios);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  async function abrirDetalhe(inventario: Inventario) {
    setErro(null);
    try {
      const dados = await abFetch<{ inventario: Inventario; itens: Item[] }>(auth, `/estoque/inventarios/${inventario.id}`);
      setSelecionado(dados.inventario);
      setItens(dados.itens);
      setContagem(Object.fromEntries(dados.itens.map((item) => [item.insumoId, item.saldoContado ?? ""])));
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.token, auth.tenantId]);

  async function abrir() {
    setErro(null);
    setAviso(null);
    try {
      const inventario = await abFetch<Inventario>(auth, "/estoque/inventarios", {
        method: "POST",
        body: JSON.stringify({ locationId, data: hojeISO(), cego: true }),
      });
      setAviso("Inventário aberto (contagem cega). O saldo do sistema não aparece até a aprovação.");
      await carregar();
      await abrirDetalhe(inventario);
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function salvarContagem() {
    if (!selecionado) return;
    setErro(null);
    setAviso(null);
    try {
      const itensContados = Object.entries(contagem)
        .filter(([, valor]) => valor !== "")
        .map(([insumoId, valor]) => ({ insumoId, saldoContado: Number(valor) }));
      if (itensContados.length === 0) throw new Error("Informe ao menos uma contagem.");
      await abFetch(auth, `/estoque/inventarios/${selecionado.id}/contagem`, { method: "POST", body: JSON.stringify({ itens: itensContados }) });
      setAviso("Contagem salva. Revise as divergências e aprove para gerar os ajustes.");
      await abrirDetalhe({ ...selecionado, status: "contado" });
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function aprovar() {
    if (!selecionado) return;
    setErro(null);
    setAviso(null);
    try {
      const resultado = await abFetch<{ ajustes: number; valorAjuste: number }>(auth, `/estoque/inventarios/${selecionado.id}/aprovar`, { method: "POST", body: "{}" });
      setAviso(`Inventário aprovado: ${resultado.ajustes} ajuste(s), impacto de ${formatarMoeda(resultado.valorAjuste)} no estoque.`);
      await carregar();
      await abrirDetalhe({ ...selecionado, status: "aprovado" });
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  return (
    <AbPage
      titulo="Inventários"
      descricao="Contagem cega por posição. A aprovação gera movimentos de ajuste e um snapshot de avaliação do dia — é essa avaliação que fecha o CMV."
      erro={erro}
      aviso={aviso}
      carregando={carregando && inventarios.length === 0}
    >
      <Card titulo="Abrir novo inventário" descricao="O sistema pré-carrega o saldo para conferência interna, mas a tela não mostra o saldo enquanto a contagem está cega.">
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="Posição">
            <select className={inputClass} value={locationId} onChange={(event) => setLocationId(event.target.value)}>
              <option value="">Selecione</option>
              {posicoes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </Campo>
          <button type="button" className={botaoPrimarioClass} onClick={() => void abrir()} disabled={!locationId}>Abrir inventário cego</button>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card titulo="Inventários" descricao="Histórico por data e status.">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Data</th><th className="p-2">Status</th><th className="p-2">Cego</th><th className="p-2">Ação</th></tr></thead>
            <tbody>
              {inventarios.map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="p-2">{formatarDataBR(item.data)}</td>
                  <td className="p-2">{item.status}</td>
                  <td className="p-2">{item.cego ? "Sim" : "Não"}</td>
                  <td className="p-2"><button type="button" className={botaoClass} onClick={() => void abrirDetalhe(item)}>Abrir</button></td>
                </tr>
              ))}
              {inventarios.length === 0 && <TabelaVazia colunas={4} mensagem="Nenhum inventário registrado." />}
            </tbody>
          </table>
        </Card>

        <Card titulo={selecionado ? `Contagem de ${formatarDataBR(selecionado.data)}` : "Contagem"} descricao="Digite o saldo contado. A divergência só é aplicada após aprovação.">
          {!selecionado ? <p className="text-sm text-muted-foreground">Abra um inventário para contar.</p> : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-muted-foreground"><tr><th className="p-2">Insumo</th><th className="p-2">Sistema</th><th className="p-2">Contado</th><th className="p-2">Divergência</th></tr></thead>
                  <tbody>
                    {itens.map((item) => (
                      <tr key={item.id} className="border-t">
                        <td className="p-2">{item.insumoNome}</td>
                        <td className="p-2 tabular-nums">{item.saldoSistema === null ? "Oculto (cego)" : formatarNumero(Number(item.saldoSistema), 3)}</td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={0}
                            step="0.001"
                            className={inputClass}
                            value={contagem[item.insumoId] ?? ""}
                            disabled={selecionado.status !== "aberto"}
                            onChange={(event) => setContagem((atual) => ({ ...atual, [item.insumoId]: event.target.value }))}
                          />
                        </td>
                        <td className="p-2 tabular-nums">{item.divergencia === null ? "—" : formatarNumero(Number(item.divergencia), 3)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={botaoPrimarioClass} onClick={() => void salvarContagem()} disabled={selecionado.status !== "aberto"}>Salvar contagem</button>
                <button type="button" className={botaoClass} onClick={() => void aprovar()} disabled={selecionado.status !== "contado"}>Aprovar e ajustar</button>
              </div>
            </>
          )}
        </Card>
      </div>
    </AbPage>
  );
}
