import { useEffect, useMemo, useState } from "react";
import { Link, useSearch } from "wouter";
import { ArrowLeft, Printer } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  listarCardapios,
  listarFichas,
  listarPrevisoesBriffing,
  mensagemDoErro,
  type AbAuth,
  type BriffingPrevisao,
  type Cardapio,
  type CardapioServico,
  type FichaTecnica,
} from "@/lib/ab/client";
import { formatarDataBR, hojeISO } from "@/lib/ab/datas";
import { nomeRefeicao, useServicosRefeicao } from "@/lib/ab/servicos";

type Etapa = { numero: number; tipo: "Preparo" | "Cocção" | "Montagem/Serviço"; texto: string };

function etapasDoModo(modo: string | null): Etapa[] {
  if (!modo) return [];
  const texto = modo.replace(/\r/g, "").trim();
  const numeradas = texto.split(/\n(?=\s*\d+[.)]\s)/).map((item) => item.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean);
  const partes = numeradas.length > 1 ? numeradas : texto.split(/\n+/).map((item) => item.trim()).filter((item) => item.length > 15);
  return partes.map((item, indice) => {
    const minusculo = item.toLowerCase();
    const tipo = /(temper|marin|cort|descasc|picar|reserv|descongel|porcion|higieniz)/.test(minusculo)
      ? "Preparo"
      : /(assa|assar|grelh|cozinh|refog|frit|dourad|coz|salte|empan|pururuc)/.test(minusculo)
        ? "Cocção"
        : /(sirva|monte|montar|decore|finaliz|embal|distribu)/.test(minusculo)
          ? "Montagem/Serviço"
          : "Preparo";
    return { numero: indice + 1, tipo, texto: item };
  });
}

export default function BriefingCozimento() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const search = useSearch();
  const [data, setData] = useState(new URLSearchParams(search).get("data") || hojeISO());
  const { servicos: refeicoes } = useServicosRefeicao(auth);
  const [previsoes, setPrevisoes] = useState<BriffingPrevisao[]>([]);
  const [cardapios, setCardapios] = useState<Cardapio[]>([]);
  const [fichas, setFichas] = useState<FichaTecnica[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [selecionados, setSelecionados] = useState<string[] | null>(null);

  useEffect(() => {
    if (!tenantId || !token) return;
    let cancelado = false;
    setCarregando(true);
    setErro(null);
    void Promise.all([
      listarPrevisoesBriffing(auth, { de: data, ate: data }),
      listarCardapios(auth, { data }),
      listarFichas(auth),
    ])
      .then(([p, c, f]) => { if (!cancelado) { setPrevisoes(p); setCardapios(c); setFichas(f); } })
      .catch((falha) => { if (!cancelado) setErro(mensagemDoErro(falha)); })
      .finally(() => { if (!cancelado) setCarregando(false); });
    return () => { cancelado = true; };
  }, [auth, data, tenantId, token]);

  const grupos = useMemo(() => {
    const fichaPorId = new Map(fichas.map((ficha) => [ficha.id, ficha]));
    return cardapios.flatMap((menu) => {
      const previsao = previsoes.find((item) => item.servico === menu.servico);
      const pessoas = previsao?.ocupacao ?? 0;
      const configurado = refeicoes.find((item) => item.chave === menu.servico);
      const itens = menu.itens.flatMap((item) => {
        const porcoes = Math.round(pessoas * (Number(item.porcoesPorPax) || 1));
        const ficha = fichaPorId.get(item.fichaId);
        if (!ficha) return [{
          id: item.id,
          nome: item.fichaNome,
          porcoes,
          pessoas,
          etapas: [],
          pendente: true,
        }];
        return [{
          id: item.id,
          nome: ficha.nome,
          porcoes,
          pessoas,
          etapas: etapasDoModo(ficha.modoPreparo),
          pendente: false,
        }];
      });
      return [{
        servico: menu.servico,
        label: configurado ? configurado.rotulo : menu.servico,
        pessoas,
        menuNome: menu.nome,
        itens,
      }];
    }).filter((grupo) => grupo.itens.length > 0);
  }, [cardapios, fichas, previsoes, refeicoes]);

  const ativos = selecionados ?? grupos.map((grupo) => grupo.servico);
  const visiveis = grupos.filter((grupo) => ativos.includes(grupo.servico));

  function alternar(servico: string) {
    setSelecionados((atual) => {
      const base = atual ?? grupos.map((grupo) => grupo.servico);
      return base.includes(servico) ? base.filter((item) => item !== servico) : [...base, servico];
    });
  }

  return (
    <main className="mx-auto max-w-5xl bg-card p-6 text-foreground print:max-w-none print:p-0">
      <style>{`@media print { .no-print { display:none !important; } body { background:#fff; } .print-break { break-before: page; } @page { margin: 12mm; } }`}</style>
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-2">
        <Link href="/hotelaria/restaurante/briffing/imprimir?data=" className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted/40">
          <ArrowLeft className="h-4 w-4" /> Voltar ao briefing
        </Link>
        <div className="flex items-center gap-2">
          <input type="date" className="rounded-md border px-2 py-2 text-sm" value={data} onChange={(e) => setData(e.target.value)} />
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm font-semibold text-white">
            <Printer className="h-4 w-4" /> Imprimir / Salvar PDF
          </button>
        </div>
      </div>
      <header className="border-b pb-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Briefing de cozimento</p>
        <h1 className="mt-1 text-2xl font-bold">{formatarDataBR(data)}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Cada dia, cada serviço e cada etapa de preparo — com a quantidade de porções.</p>
      </header>

      {carregando && <p className="mt-6 text-sm text-muted-foreground">Carregando...</p>}
      {erro && <p className="mt-6 rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-800">{erro}</p>}
      {!carregando && !erro && grupos.length === 0 && (
        <p className="mt-6 rounded border border-dashed p-6 text-sm text-muted-foreground">Nenhum cardápio com ficha para esta data.</p>
      )}

      {grupos.length > 0 ? (
        <section className="no-print mt-4 rounded-lg border p-3">
          <p className="text-sm font-semibold">Serviços nesta impressão</p>
          <div className="mt-2 flex flex-wrap gap-3">
            {grupos.map((grupo) => (
              <label key={grupo.servico} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={ativos.includes(grupo.servico)} onChange={() => alternar(grupo.servico)} />
                {grupo.label}
              </label>
            ))}
          </div>
        </section>
      ) : null}

      {visiveis.map((grupo) => (
        <section key={grupo.servico} className="mt-6 print-break">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b pb-2">
            <h2 className="text-lg font-bold uppercase tracking-wide">{grupo.label}</h2>
            <p className="text-sm text-muted-foreground">{grupo.pessoas} hóspede(s) · {grupo.menuNome} · {grupo.itens.filter((item) => item.pendente).length} prato(s) sem ficha</p>
          </div>
          {grupo.itens.map((item) => (
            <div key={item.id} className="mt-3 rounded border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{item.nome}</h3>
                <p className="text-sm font-medium">{item.porcoes} porção(ões)</p>
              </div>
              {item.pendente ? (
                <p className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
                  Prato sem ficha/receita vinculada. Não é possível gerar as etapas de cozimento até cadastrar a receita.
                </p>
              ) : item.etapas.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">Ficha sem modo de preparo cadastrado.</p>
              ) : (
                <table className="mt-2 w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                      <th className="py-1">Etapa</th><th className="py-1">Tipo</th><th className="py-1">O que fazer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {item.etapas.map((etapa) => (
                      <tr key={etapa.numero} className="border-b border-border align-top">
                        <td className="py-1 pr-2 font-mono">{etapa.numero}</td>
                        <td className="py-1 pr-2">{etapa.tipo}</td>
                        <td className="py-1">{etapa.texto}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </section>
      ))}

      <footer className="mt-8 border-t pt-3 text-xs text-muted-foreground">Gerado pelo Vendor.ai · {new Date().toLocaleString("pt-BR")}</footer>
    </main>
  );
}
