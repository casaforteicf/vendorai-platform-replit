import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

type Equipamento = {
  id: string;
  nome: string;
  tipo: string;
  marca: string | null;
  modelo: string | null;
  localizacao: string | null;
  capacidadePorCiclo: string | null;
  minutosPorCiclo: number | null;
  minutosHigienizacao: number;
  gn: number | null;
  status: string;
  ativo: boolean;
  programas: string[];
  restricoes: string | null;
};

const TIPOS = [
  ["forno_combinado", "Forno combinado (Rational)"],
  ["fogao_industrial", "Fogão industrial"],
  ["forno_convencional", "Forno convencional"],
  ["fritadeira", "Fritadeira"],
  ["churrasqueira", "Churrasqueira"],
  ["camara_fria", "Câmara fria"],
  ["freezer", "Freezer"],
  ["refrigerador", "Refrigerador"],
  ["batedeira", "Batedeira"],
  ["masseira", "Masseira"],
  ["confeitaria", "Equipamento de confeitaria"],
  ["outro", "Outro"],
] as const;

export default function Equipamentos() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);
  const [equipamentos, setEquipamentos] = useState<Equipamento[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [form, setForm] = useState({
    nome: "",
    tipo: "forno_combinado",
    marca: "",
    modelo: "",
    localizacao: "",
    capacidadePorCiclo: "",
    minutosPorCiclo: "",
    minutosHigienizacao: "20",
    gn: "",
    programas: "",
    restricoes: "",
  });

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const dados = await abFetch<{ equipamentos: Equipamento[] }>(auth, "/equipamentos");
      setEquipamentos(dados.equipamentos);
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

  async function salvar() {
    setErro(null);
    setAviso(null);
    try {
      await abFetch(auth, "/equipamentos", {
        method: "POST",
        body: JSON.stringify({
          nome: form.nome,
          tipo: form.tipo,
          marca: form.marca || null,
          modelo: form.modelo || null,
          localizacao: form.localizacao || null,
          capacidadePorCiclo: form.capacidadePorCiclo ? Number(form.capacidadePorCiclo) : null,
          minutosPorCiclo: form.minutosPorCiclo ? Number(form.minutosPorCiclo) : null,
          minutosHigienizacao: Number(form.minutosHigienizacao || 0),
          gn: form.gn ? Number(form.gn) : null,
          programas: form.programas ? form.programas.split(",").map((item) => item.trim()).filter(Boolean) : [],
          restricoes: form.restricoes || null,
        }),
      });
      setAviso("Equipamento cadastrado. Associe-o à ficha técnica para a programação usar a capacidade.");
      setForm((atual) => ({ ...atual, nome: "", marca: "", modelo: "", capacidadePorCiclo: "", minutosPorCiclo: "", programas: "", restricoes: "" }));
      await carregar();
    } catch (falha) {
      setErro(mensagemApi(falha));
    }
  }

  return (
    <AbPage titulo="Equipamentos e capacidade" descricao="Cadastro real dos equipamentos do hotel. Não presumimos inventário: o que não foi cadastrado não entra na programação." erro={erro} aviso={aviso} carregando={carregando && equipamentos.length === 0}>
      <Card titulo="Novo equipamento" descricao="Capacidade por ciclo é o que permite calcular lotes. Sem ela, a produção fica sem número de ciclos (e o sistema avisa).">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Campo label="Nome"><input className={inputClass} value={form.nome} onChange={(event) => setForm({ ...form, nome: event.target.value })} /></Campo>
          <Campo label="Tipo">
            <select className={inputClass} value={form.tipo} onChange={(event) => setForm({ ...form, tipo: event.target.value })}>
              {TIPOS.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
            </select>
          </Campo>
          <Campo label="Marca"><input className={inputClass} value={form.marca} onChange={(event) => setForm({ ...form, marca: event.target.value })} /></Campo>
          <Campo label="Modelo"><input className={inputClass} value={form.modelo} onChange={(event) => setForm({ ...form, modelo: event.target.value })} /></Campo>
          <Campo label="Localização"><input className={inputClass} value={form.localizacao} onChange={(event) => setForm({ ...form, localizacao: event.target.value })} /></Campo>
          <Campo label="Programas (separados por vírgula)"><input className={inputClass} value={form.programas} onChange={(event) => setForm({ ...form, programas: event.target.value })} placeholder="Assar, Vapor, Combinado" /></Campo>
          <Campo label="Capacidade por ciclo (porções)"><input type="number" min={0} className={inputClass} value={form.capacidadePorCiclo} onChange={(event) => setForm({ ...form, capacidadePorCiclo: event.target.value })} /></Campo>
          <Campo label="Minutos por ciclo"><input type="number" min={0} className={inputClass} value={form.minutosPorCiclo} onChange={(event) => setForm({ ...form, minutosPorCiclo: event.target.value })} /></Campo>
          <Campo label="Minutos de higienização"><input type="number" min={0} className={inputClass} value={form.minutosHigienizacao} onChange={(event) => setForm({ ...form, minutosHigienizacao: event.target.value })} /></Campo>
          <Campo label="GN"><input type="number" min={0} max={200} className={inputClass} value={form.gn} onChange={(event) => setForm({ ...form, gn: event.target.value })} /></Campo>
          <Campo label="Restrições" className="sm:col-span-2"><input className={inputClass} value={form.restricoes} onChange={(event) => setForm({ ...form, restricoes: event.target.value })} /></Campo>
        </div>
        <button type="button" className={`${botaoPrimarioClass} mt-3`} onClick={() => void salvar()} disabled={!form.nome.trim()}>Cadastrar equipamento</button>
      </Card>

      <Card titulo="Equipamentos cadastrados" descricao="Status operacional e capacidade declarada.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="p-2">Nome</th><th className="p-2">Tipo</th><th className="p-2">Local</th><th className="p-2">Capacidade/ciclo</th><th className="p-2">Ciclo</th><th className="p-2">Higienização</th><th className="p-2">GN</th><th className="p-2">Status</th></tr></thead>
            <tbody>
              {equipamentos.map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="p-2 font-medium">{item.nome}<span className="block text-xs text-muted-foreground">{[item.marca, item.modelo].filter(Boolean).join(" · ") || "—"}</span></td>
                  <td className="p-2">{item.tipo}</td>
                  <td className="p-2">{item.localizacao ?? "—"}</td>
                  <td className="p-2 tabular-nums">{item.capacidadePorCiclo ?? "Não informada"}</td>
                  <td className="p-2 tabular-nums">{item.minutosPorCiclo ?? "—"}</td>
                  <td className="p-2 tabular-nums">{item.minutosHigienizacao} min</td>
                  <td className="p-2 tabular-nums">{item.gn ?? "—"}</td>
                  <td className="p-2">{item.status}{item.ativo ? "" : " (inativo)"}</td>
                </tr>
              ))}
              {equipamentos.length === 0 && <TabelaVazia colunas={8} mensagem="Nenhum equipamento cadastrado." />}
            </tbody>
          </table>
        </div>
      </Card>
    </AbPage>
  );
}
