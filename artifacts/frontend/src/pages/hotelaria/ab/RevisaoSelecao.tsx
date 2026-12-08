import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import {
  calcularNecessidadesSelecao,
  gerarOrdemDaNecessidade,
  mensagemDoErro,
  type AbAuth,
  type NecessidadeSelecao,
} from "@/lib/ab/client";
import { abFetch, formatarDataBR, formatarNumero, mensagemApi } from "@/lib/ab/http";
import { AbPage } from "@/components/ab/AbPage";
import { Button } from "@/components/ui/button";

/**
 * Revisão de datas e serviços (briefing §"Revisão de datas e compras").
 *
 * O calendário marca DATAS; aqui o operador escolhe quais refeições/eventos de
 * cada data entram na compra e na impressão. A seleção é enviada ao servidor
 * como pares (data, serviço) — não como intervalo — para permitir incluir a
 * ceia de 24/12 e o almoço de 25/12 deixando o café da manhã de fora.
 *
 * A necessidade é calculada no servidor com o mesmo motor do planejamento e da
 * geração de ordem (`/planejamento/necessidades-selecao`).
 */

type Celula = { menu: string | null; pessoas: number | null; equivalentes: number | null };
type Dia = { data: string; servicos: Record<string, Celula> };
type RespostaCalendario = { inicio: string; dias: number; days: Dia[] };

const CHAVE_SELECAO = "ab:selecao-compra";

const SERVICOS: Array<{ chave: string; rotulo: string }> = [
  { chave: "cafe_manha", rotulo: "Café da manhã" },
  { chave: "lanche_manha", rotulo: "Lanche temático" },
  { chave: "almoco", rotulo: "Almoço" },
  { chave: "lanche_tarde", rotulo: "Temática" },
  { chave: "jantar", rotulo: "Jantar" },
  { chave: "refeitorio", rotulo: "Refeitório" },
  { chave: "evento", rotulo: "Evento" },
];

function lerSelecao(): string[] {
  try {
    const bruto = window.sessionStorage.getItem(CHAVE_SELECAO);
    if (!bruto) return [];
    const dados = JSON.parse(bruto) as { datas?: unknown };
    if (!Array.isArray(dados.datas)) return [];
    return dados.datas.filter((item): item is string => typeof item === "string").sort();
  } catch {
    return [];
  }
}

export default function RevisaoSelecao() {
  const { user, token } = useAuth();
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId: user?.tenantId ?? "" }), [token, user?.tenantId]);

  const [datas, setDatas] = useState<string[]>(() => lerSelecao());
  const [calendario, setCalendario] = useState<Dia[]>([]);
  const [escolhidos, setEscolhidos] = useState<Record<string, boolean>>({});
  const [necessidade, setNecessidade] = useState<NecessidadeSelecao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [gerando, setGerando] = useState(false);

  const carregar = useCallback(async () => {
    if (!token || datas.length === 0) return;
    setCarregando(true);
    setErro(null);
    try {
      const inicio = datas[0]!;
      const fim = datas.at(-1)!;
      const dias =
        Math.round((new Date(`${fim}T12:00:00Z`).getTime() - new Date(`${inicio}T12:00:00Z`).getTime()) / 86_400_000) + 1;
      const dados = await abFetch<RespostaCalendario>(
        auth,
        `/calendario?inicio=${encodeURIComponent(inicio)}&dias=${Math.min(Math.max(dias, 1), 31)}`,
      );
      setCalendario(dados.days ?? []);

      // Pré-seleciona o que tem cardápio; o operador desmarca o que não entra.
      setEscolhidos((atual) => {
        const proximo = { ...atual };
        for (const dia of dados.days ?? []) {
          for (const servico of SERVICOS) {
            const chave = `${dia.data}|${servico.chave}`;
            const celula = dia.servicos[servico.chave];
            if (proximo[chave] === undefined) proximo[chave] = Boolean(celula?.menu);
          }
        }
        return proximo;
      });
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }, [auth, datas, token]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const ocorrencias = useMemo(() => {
    const lista: Array<{ data: string; servico: string }> = [];
    for (const dia of calendario) {
      for (const servico of SERVICOS) {
        if (escolhidos[`${dia.data}|${servico.chave}`] && dia.servicos[servico.chave]) {
          lista.push({ data: dia.data, servico: servico.chave });
        }
      }
    }
    return lista;
  }, [calendario, escolhidos]);

  const calcular = useCallback(async () => {
    if (ocorrencias.length === 0) {
      setNecessidade(null);
      return;
    }
    setCarregando(true);
    setErro(null);
    try {
      setNecessidade(await calcularNecessidadesSelecao(auth, ocorrencias));
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setCarregando(false);
    }
  }, [auth, ocorrencias]);

  useEffect(() => {
    void calcular();
  }, [calcular]);

  /**
   * Impressão em lote: leva a seleção explícita para a tela de impressão.
   * Sem o parâmetro `sel`, a impressão mostraria todos os serviços do dia.
   */
  function imprimirSelecao() {
    if (ocorrencias.length === 0) {
      setErro("Selecione pelo menos uma refeição ou evento.");
      return;
    }
    const datas = [...new Set(ocorrencias.map((item) => item.data))].sort();
    const sel = ocorrencias.map((item) => `${item.data}:${item.servico}`).join(",");
    window.open(
      `/hotelaria/restaurante/briffing/imprimir?dias=${datas.join(",")}&sel=${encodeURIComponent(sel)}`,
      "_blank",
    );
  }

  async function gerarOrdem() {
    setErro(null);
    setAviso(null);
    if (ocorrencias.length === 0) {
      setErro("Selecione pelo menos uma refeição ou evento.");
      return;
    }
    setGerando(true);
    try {
      const resultado = await gerarOrdemDaNecessidade(auth, { ocorrencias });
      setAviso(
        [
          resultado.reutilizada
            ? "Ordem já existente para esta seleção — reaproveitada."
            : "Ordem sugerida criada a partir da seleção.",
          `${resultado.calculo.itensAComprar} insumo(s) a comprar.`,
          ...resultado.avisos,
        ].join(" "),
      );
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setGerando(false);
    }
  }

  const aComprar = (necessidade?.necessidades ?? []).filter((item) => item.comprar > 0);
  const semDados = datas.length === 0;

  return (
    <AbPage
      titulo="Revisar datas e serviços"
      descricao="Confira as datas e refeições selecionadas antes de gerar as fichas e a ordem de compras."
      erro={erro}
      aviso={aviso}
      carregando={carregando && calendario.length === 0}
      acoes={
        <Link href="/hotelaria/restaurante/calendario" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">
          ← Voltar ao calendário
        </Link>
      }
    >
      {semDados ? (
        <section className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          <p>Nenhuma data marcada.</p>
          <p className="mt-1">
            Marque as datas no{" "}
            <Link href="/hotelaria/restaurante/calendario" className="font-medium text-primary underline">
              calendário do restaurante
            </Link>{" "}
            e clique em “Revisar seleção”.
          </p>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
          <section className="space-y-3 rounded-lg border p-4">
            <h2 className="font-semibold">Datas e serviços selecionados</h2>
            <p className="text-xs text-muted-foreground">
              Desmarque o que não entra na compra nem na impressão.
            </p>
            {calendario
              .filter((dia) => datas.includes(dia.data))
              .map((dia) => (
                <div key={dia.data} className="rounded-md border p-3">
                  <p className="text-sm font-medium">{formatarDataBR(dia.data)}</p>
                  <div className="mt-2 space-y-1">
                    {SERVICOS.map((servico) => {
                      const celula = dia.servicos[servico.chave];
                      if (!celula) return null;
                      const chave = `${dia.data}|${servico.chave}`;
                      return (
                        <label key={chave} className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={Boolean(escolhidos[chave])}
                            onChange={(event) =>
                              setEscolhidos((atual) => ({ ...atual, [chave]: event.target.checked }))
                            }
                            aria-label={`${servico.rotulo} de ${formatarDataBR(dia.data)}`}
                          />
                          <span className="flex-1">{servico.rotulo}</span>
                          <span className="text-xs text-muted-foreground">
                            {celula.menu ? `${formatarNumero(celula.pessoas ?? 0)} pax` : "sem cardápio"}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
          </section>

          <section className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">Compras da seleção</h2>
              <span className="text-xs text-muted-foreground">
                {ocorrencias.length} ocorrência(s) · {necessidade?.dias.length ?? 0} com cardápio
              </span>
            </div>

            {(necessidade?.avisos.length ?? 0) > 0 && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                <p className="font-medium">Cálculo com pendências</p>
                <ul className="mt-1 list-disc pl-5">
                  {(necessidade?.avisos ?? []).map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2">Insumo</th>
                    <th className="p-2 text-right">Necessário</th>
                    <th className="p-2 text-right">Estoque</th>
                    <th className="p-2 text-right">A comprar</th>
                  </tr>
                </thead>
                <tbody>
                  {(necessidade?.necessidades ?? []).map((item) => (
                    <tr key={`${item.insumoId}-${item.unidade}`} className="border-t">
                      <td className="p-2">
                        {item.insumoNome}{" "}
                        <span className="text-xs text-muted-foreground">({item.unidade})</span>
                      </td>
                      <td className="p-2 text-right tabular-nums">{formatarNumero(item.necessario)}</td>
                      <td className="p-2 text-right tabular-nums">{formatarNumero(item.disponivel)}</td>
                      <td className="p-2 text-right font-medium tabular-nums">
                        {item.comprar > 0 ? formatarNumero(item.comprar) : "—"}
                      </td>
                    </tr>
                  ))}
                  {(necessidade?.necessidades.length ?? 0) === 0 && (
                    <tr>
                      <td colSpan={4} className="p-4 text-center text-muted-foreground">
                        {ocorrencias.length === 0
                          ? "Selecione ao menos uma refeição."
                          : "Nenhum insumo calculado — confira fichas e porções."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <p className="text-xs text-muted-foreground">
                {aComprar.length > 0
                  ? `${aComprar.length} insumo(s) com falta. A ordem nasce sugerida e não é enviada ao fornecedor.`
                  : "Sem falta de insumo para a seleção."}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={ocorrencias.length === 0}
                  onClick={imprimirSelecao}
                >
                  Imprimir selecionadas
                </Button>
                <Button
                  type="button"
                  disabled={gerando || ocorrencias.length === 0}
                  onClick={() => void gerarOrdem()}
                >
                  {gerando ? "Gerando…" : "Revisar ordem sugerida"}
                </Button>
              </div>
            </div>
          </section>
        </div>
      )}
    </AbPage>
  );
}
