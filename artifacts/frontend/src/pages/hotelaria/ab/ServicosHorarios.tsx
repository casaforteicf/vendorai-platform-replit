import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Card, inputClass } from "@/components/ab/AbPage";
import {
  salvarServicosRefeicao,
  servicosRefeicaoPadrao,
  useServicosRefeicao,
  type ServicoRefeicaoConfig,
} from "@/lib/ab/servicos";

export default function ServicosHorarios() {
  const { user, token } = useAuth();
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId: user?.tenantId ?? "" }), [token, user?.tenantId]);
  return <EditorServicos key={auth.tenantId} auth={auth} />;
}

function EditorServicos({ auth }: { auth: AbAuth }) {
  const { servicos, carregado, erro: erroCarga, recarregar } = useServicosRefeicao(auth);
  const [rascunho, setRascunho] = useState<ServicoRefeicaoConfig[] | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (carregado && !erroCarga && rascunho === null) setRascunho(servicos.map((item) => ({ ...item })));
  }, [carregado, erroCarga, servicos, rascunho]);

  const lista = rascunho ?? servicos;

  function editar(chave: ServicoRefeicaoConfig["chave"], parcial: Partial<ServicoRefeicaoConfig>) {
    setRascunho((atual) => (atual ?? servicos).map((item) => item.chave === chave ? { ...item, ...parcial } : item));
  }

  const bloqueado = !carregado || !!erroCarga || salvando || !auth.token || !auth.tenantId;
  async function salvar() {
    if (bloqueado) return;
    setErro(null);
    setAviso(null);
    if (lista.every((item) => !item.ativo)) { setErro("Mantenha ao menos um serviço ativo."); return; }
    if (lista.some((item) => !item.rotulo.trim())) { setErro("Todo serviço precisa de um nome."); return; }
    setSalvando(true);
    try {
      const resposta = await salvarServicosRefeicao(auth, lista);
      setRascunho(resposta.servicos);
      setAviso("Nomes e horários salvos. O dashboard e as telas passam a usar estes rótulos.");
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <AbPage
      titulo="Serviços e horários"
      descricao="Renomeie os serviços (ex.: Lanche da manhã → Temático 11h) e ajuste o horário. A chave técnica não muda; só o nome exibido."
      erro={erro ?? erroCarga}
      carregando={!carregado}
      acoes={
        <div className="flex gap-2">
          {erroCarga && <button type="button" className={botaoClass} onClick={recarregar}>Tentar novamente</button>}
          <button type="button" disabled={bloqueado} className={botaoClass} onClick={() => setRascunho(servicosRefeicaoPadrao())}>Restaurar padrão</button>
          <button type="button" className={botaoPrimarioClass} disabled={bloqueado} onClick={() => void salvar()}>{salvando ? "Salvando…" : "Salvar"}</button>
        </div>
      }
    >
      {aviso ? <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{aviso}</div> : null}
      {carregado && !erroCarga && <fieldset disabled={salvando}>
      <Card titulo="Nomes exibidos" descricao="Vale para dashboard, demanda, produção e planejamento que consultam a configuração.">
        <div className="grid gap-3">
          {lista.map((item) => (
            <div key={item.chave} className="grid items-end gap-2 rounded-lg border p-3 sm:grid-cols-[140px_1fr_120px_90px]">
              <div>
                <p className="text-xs text-muted-foreground">Chave</p>
                <p className="font-mono text-xs">{item.chave}</p>
              </div>
              <label className="text-sm font-medium">Nome exibido
                <input className={inputClass} value={item.rotulo} onChange={(e) => editar(item.chave, { rotulo: e.target.value })} />
              </label>
              <label className="text-sm font-medium">Horário
                <input className={inputClass} type="time" value={item.horario ?? ""} onChange={(e) => editar(item.chave, { horario: e.target.value || null })} />
              </label>
              <label className="flex items-center gap-2 pb-2 text-sm">
                <input type="checkbox" checked={item.ativo} onChange={(e) => editar(item.chave, { ativo: e.target.checked })} />
                Ativo
              </label>
            </div>
          ))}
        </div>
      </Card>
      </fieldset>}
    </AbPage>
  );
}
