import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Card, TabelaVazia } from "@/components/ab/AbPage";

type Item = {
  codigo: string;
  nome: string;
  categoria: string;
  fichaId: string | null;
  status: string;
  ingredientes: number;
  equipamentos: number;
  pesoPorcaoG: string | null;
  aptaParaCompra: boolean;
  pendencias: string[];
};

type Resposta = { total: number; cadastradas: number; validadas: number; aptasParaCompra: number; itens: Item[] };

export default function CatalogoReceitas() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const [dados, setDados] = useState<Resposta | null>(null);
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await abFetch<Resposta>(auth, "/catalogo/receitas"));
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

  async function importar() {
    setErro(null);
    setAviso(null);
    try {
      const resultado = await abFetch<{ total: number; criadas: number; atualizadas: number; preservadas: number }>(auth, "/catalogo/receitas/importar", {
        method: "POST",
        body: JSON.stringify({ sobrescreverNomes: false }),
      });
      setAviso(`${resultado.criadas} ficha(s) criada(s), ${resultado.atualizadas} atualizada(s), ${resultado.preservadas} preservada(s). Fichas novas ficam PENDENTES até a importação do documento e validação técnica.`);
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  async function validar(item: Item) {
    if (!item.fichaId) return;
    setErro(null);
    setAviso(null);
    try {
      await abFetch(auth, `/fichas-tecnicas/${item.fichaId}/validar`, { method: "POST", body: "{}" });
      setAviso(`"${item.nome}" validada. Agora pode gerar compra automática conforme a política do hotel.`);
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  return (
    <AbPage
      titulo="Catálogo das 37 receitas originais"
      descricao="Documentos 04 a 40. O catálogo registra a identificação; ingredientes, pesos e rendimento só entram com o documento original e validação do responsável técnico."
      erro={erro}
      aviso={aviso}
      carregando={carregando && !dados}
      acoes={<button type="button" className={botaoPrimarioClass} onClick={() => void importar()}>Importar identificação (04–40)</button>}
    >
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Documentos previstos", dados?.total ?? 37],
          ["Cadastrados", dados?.cadastradas ?? 0],
          ["Validados", dados?.validadas ?? 0],
          ["Aptos para compra", dados?.aptasParaCompra ?? 0],
        ].map(([rotulo, valor]) => (
          <div key={String(rotulo)} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{rotulo}</p>
            <p className="mt-2 text-3xl font-semibold tabular-nums">{String(valor)}</p>
          </div>
        ))}
      </div>

      <Card titulo="Fichas do catálogo" descricao="Ficha pendente NÃO gera compra automática. Cada pendência lista o que falta para validar.">
        <div className="mb-3 max-w-sm">
          <label className="text-xs text-muted-foreground" htmlFor="busca-catalogo">Buscar por código ou nome</label>
          <input
            id="busca-catalogo"
            value={busca}
            onChange={(event) => setBusca(event.target.value)}
            placeholder="Ex.: strogonoff"
            className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th className="p-2">Código</th><th className="p-2">Nome</th><th className="p-2">Categoria</th><th className="p-2">Status</th><th className="p-2">Ingredientes</th><th className="p-2">Equip.</th><th className="p-2">Peso/porção</th><th className="p-2">Pendências</th><th className="p-2">Ação</th></tr>
            </thead>
            <tbody>
              {(dados?.itens ?? []).filter((item) => {
                const termo = busca.trim().toLowerCase();
                if (!termo) return true;
                return `${item.codigo} ${item.nome}`.toLowerCase().includes(termo);
              }).map((item) => (
                <tr key={item.codigo} className="border-t align-top">
                  <td className="p-2 font-mono">{item.codigo}</td>
                  <td className="p-2 font-medium">{item.nome}</td>
                  <td className="p-2">{item.categoria}</td>
                  <td className="p-2">{item.status}</td>
                  <td className="p-2 tabular-nums">{item.ingredientes}</td>
                  <td className="p-2 tabular-nums">{item.equipamentos}</td>
                  <td className="p-2 tabular-nums">{item.pesoPorcaoG ? `${Number(item.pesoPorcaoG)} g` : "—"}</td>
                  <td className="p-2 text-xs text-muted-foreground">{item.pendencias.length === 0 ? "—" : item.pendencias.slice(0, 3).join(" · ")}</td>
                  <td className="p-2">
                    {item.fichaId ? (
                      <div className="flex flex-col gap-1">
                        <a className={botaoClass} href={`/hotelaria/restaurante/receitas?ficha=${item.fichaId}`}>Abrir ficha</a>
                        {item.status !== "validada" && <button type="button" className={botaoClass} onClick={() => void validar(item)}>Validar</button>}
                      </div>
                    ) : <span className="text-xs text-muted-foreground">Importar</span>}
                  </td>
                </tr>
              ))}
              {(!dados || dados.itens.length === 0) && <TabelaVazia colunas={9} mensagem="Catálogo ainda não carregado. Use “Importar identificação”." />}
            </tbody>
          </table>
        </div>
      </Card>

      <Card titulo="Por que não preenchemos os ingredientes automaticamente" descricao="Integridade do custo e da compra.">
        <p className="text-sm text-muted-foreground">
          Inventar gramatura, preço ou rendimento produziria CMV e compra errados — exatamente o que a missão proíbe. Os documentos originais
          entram pela Central de Importação (PDF/foto/planilha), com prévia editável, detecção de duplicidade e confirmação humana. Depois da
          importação, a ficha é revisada pelo responsável técnico e só então validada.
        </p>
      </Card>
    </AbPage>
  );
}
