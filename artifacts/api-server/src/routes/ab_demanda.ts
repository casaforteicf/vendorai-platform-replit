import { Router, type IRouter } from "express";
import { and, eq, gte, lte } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abBriffingPrevisoesTable,
  abOcupacaoDiariaTable,
  abParametrosTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { dataBaseOcupacao, diaAnterior } from "../lib/ab/ocupacao-servico.js";
import {
  SERVICOS_ALIMENTACAO,
  calcularDemandaServico,
  type DemandaServico,
} from "../lib/ab/demanda.js";
import {
  consolidarConfiguracao,
  numeroParametro,
  percentualParaFracao,
  type ConfiguracaoRestaurante,
} from "../lib/ab/parametros.js";

const router: IRouter = Router();

const dataISO = z.iso.date();
const SERVICOS = SERVICOS_ALIMENTACAO;

/**
 * Demanda por serviço a partir da ocupação diária e dos parâmetros do hotel.
 *
 * Leitura: calcula o que a operação precisa para cada data/serviço e mostra o
 * que está confirmado (previsão persistida) versus o que é sugestão.
 *
 * Escrita: só grava previsão com revisão explícita. `sobrescrever=false` (o
 * padrão) preenche apenas datas sem previsão — a mesma regra da tela de
 * ocupação, para nenhum fluxo derrubar um número aprovado.
 */

type Config = ConfiguracaoRestaurante;

function parametrosDemanda(config: Config, servico: string) {
  // Adesão não configurada usa 100% — a MESMA regra do briefing automático.
  // Sem isso, o serviço sem adesão devolvia "sem previsão" e a tela ficava
  // zerada, como se não houvesse ocupação (era o caso de almoço e jantar).
  return {
    servico: servico as (typeof SERVICOS)[number],
    adesao: percentualParaFracao(numeroParametro(config, "demanda.adesao", servico)) ?? 1,
    equivalenciaInfantil: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil", servico)),
    equivalenciaInfantil06: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_0_6", servico)),
    equivalenciaInfantil712: percentualParaFracao(numeroParametro(config, "demanda.equivalencia_infantil_7_12", servico)),
    margemSeguranca: percentualParaFracao(numeroParametro(config, "demanda.margem_seguranca", servico)),
  };
}

async function carregarConfig(tx: Parameters<Parameters<typeof withTenantTx>[1]>[0], tenantId: string): Promise<Config> {
  const linhas = await tx
    .select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
    .from(abParametrosTable)
    .where(eq(abParametrosTable.tenantId, tenantId));
  return consolidarConfiguracao(linhas);
}

function diasEntre(inicio: string, fim: string): string[] {
  const dias: string[] = [];
  const cursor = new Date(`${inicio}T12:00:00Z`);
  const limite = new Date(`${fim}T12:00:00Z`);
  if (limite < cursor) return dias;
  while (cursor <= limite && dias.length < 93) {
    dias.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dias;
}

router.get("/tenants/:tenantId/ab/demanda", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({ dataInicio: dataISO, dataFim: dataISO.optional() }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Período inválido", fields: camposInvalidos(filtro.error) });
  const inicio = filtro.data.dataInicio;
  const fim = filtro.data.dataFim ?? inicio;
  if (fim < inicio) return res.status(422).json({ error: "Data final menor que a inicial" });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const config = await carregarConfig(tx, tenantId);
      const ocupacoes = await tx
        .select()
        .from(abOcupacaoDiariaTable)
        .where(and(
          eq(abOcupacaoDiariaTable.tenantId, tenantId),
          gte(abOcupacaoDiariaTable.data, diaAnterior(inicio)),
          lte(abOcupacaoDiariaTable.data, fim),
        ));
      const previsoes = await tx
        .select()
        .from(abBriffingPrevisoesTable)
        .where(and(
          eq(abBriffingPrevisoesTable.tenantId, tenantId),
          gte(abBriffingPrevisoesTable.data, inicio),
          lte(abBriffingPrevisoesTable.data, fim),
        ));

      const ocupacaoPorData = new Map(ocupacoes.map((item) => [item.data, item]));
      const previsaoPorChave = new Map(previsoes.map((item) => [`${item.data}|${item.servico}`, item]));
      const pendencias: string[] = [];

      const dias = diasEntre(inicio, fim).map((data) => {
        const ocupacao = ocupacaoPorData.get(data);
        const servicos: Record<string, {
          demanda: DemandaServico | null;
          sugestaoPessoas: number | null;
          sugestaoEquivalentes: number | null;
          previsao: { id: string; pessoas: number; equivalentes: number | null } | null;
          origem: "calculada" | "confirmada" | "sem_dados";
        }> = {};

        for (const servico of SERVICOS) {
          const previsao = previsaoPorChave.get(`${data}|${servico}`);
          // Café, lanche da manhã e almoço são dimensionados por quem dormiu na
          // véspera: a diária só vale depois das 15h.
          const ocupacaoServico = ocupacaoPorData.get(dataBaseOcupacao(data, servico));
          if (!ocupacaoServico) {
            servicos[servico] = {
              demanda: null,
              sugestaoPessoas: null,
              sugestaoEquivalentes: null,
              previsao: previsao
                ? { id: previsao.id, pessoas: previsao.ocupacao, equivalentes: previsao.adultosEquivalentes === null ? null : Number(previsao.adultosEquivalentes) }
                : null,
              origem: previsao ? "confirmada" : "sem_dados",
            };
            continue;
          }
          const incluirFuncionarios = config.valores["demanda.aplicar_funcionarios"] === true
            || config.porServico[servico]?.["demanda.aplicar_funcionarios"] === true;
          const parametros = parametrosDemanda(config, servico);
          const demanda = calcularDemandaServico({
            adultos: ocupacaoServico.adultos ?? ocupacaoServico.previsaoAdultos ?? 0,
            criancas: ocupacaoServico.criancas ?? ocupacaoServico.previsaoCriancas ?? 0,
            criancas06: ocupacaoServico.criancas06 ?? null,
            criancas712: ocupacaoServico.criancas712 ?? null,
            eventos: ocupacaoServico.eventos ?? 0,
            visitantes: ocupacaoServico.visitantes ?? (numeroParametro(config, "demanda.visitantes_padrao") ?? 0),
            funcionarios: incluirFuncionarios || servico === "refeitorio"
              ? ocupacaoServico.funcionarios ?? (numeroParametro(config, "demanda.funcionarios_refeicao") ?? 0)
              : 0,
          }, parametros);

          servicos[servico] = {
            demanda,
            sugestaoPessoas: demanda.pessoasPrevistas === null ? null : Math.round(demanda.pessoasPrevistas),
            sugestaoEquivalentes: demanda.equivalentesPrevistos,
            previsao: previsao
              ? { id: previsao.id, pessoas: previsao.ocupacao, equivalentes: previsao.adultosEquivalentes === null ? null : Number(previsao.adultosEquivalentes) }
              : null,
            origem: previsao ? "confirmada" : "calculada",
          };
          for (const pendencia of demanda.pendencias) {
            const texto = `${data} · ${servico}: ${pendencia}`;
            if (!pendencias.includes(texto)) pendencias.push(texto);
          }
        }

        return {
          data,
          ocupacao: ocupacao
            ? {
                adultos: ocupacao.adultos,
                criancas: ocupacao.criancas,
                criancas06: ocupacao.criancas06,
                criancas712: ocupacao.criancas712,
                uh: ocupacao.uh,
                chegadas: ocupacao.chegadas,
                saidas: ocupacao.saidas,
                funcionarios: ocupacao.funcionarios,
                eventos: ocupacao.eventos,
              }
            : null,
          servicos,
        };
      });

      const resumo = SERVICOS.map((servico) => {
        let pessoas = 0;
        let equivalentes = 0;
        let confirmados = 0;
        let calculados = 0;
        let semDados = 0;
        for (const dia of dias) {
          const item = dia.servicos[servico]!;
          if (item.origem === "sem_dados") semDados += 1;
          else if (item.origem === "confirmada") confirmados += 1;
          else calculados += 1;
          const basePessoas = item.previsao?.pessoas ?? item.sugestaoPessoas ?? 0;
          const baseEquivalentes = item.previsao?.equivalentes ?? item.sugestaoEquivalentes ?? 0;
          pessoas += basePessoas;
          equivalentes += baseEquivalentes;
        }
        return {
          servico,
          pessoas: Math.round(pessoas),
          equivalentes: Math.round(equivalentes * 1000) / 1000,
          diasConfirmados: confirmados,
          diasCalculados: calculados,
          diasSemDados: semDados,
        };
      });

      return {
        periodo: { inicio, fim },
        dias,
        resumo,
        servicos: SERVICOS,
        pendencias,
        metodo:
          "pessoas reais = adultos + crianças + visitantes + eventos; adultos equivalentes = adultos + crianças × equivalência; " +
          "atendimentos = (pessoas + colaboradores em refeição) × adesão × (1 + margem). Nenhum percentual é presumido.",
      };
    });

    return res.json(resultado);
  } catch (error) {
    console.error("[ab-demanda] get", error);
    return res.status(500).json({ error: "Não foi possível calcular a demanda" });
  }
});

const corpoConfirmar = z.object({
  dataInicio: dataISO,
  dataFim: dataISO,
  servicos: z.array(z.enum(SERVICOS)).min(1),
  /** Só sobrescreve previsão existente quando verdadeiro e explícito. */
  sobrescrever: z.boolean().default(false),
}).strict();

router.post("/tenants/:tenantId/ab/demanda/confirmar", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoConfirmar.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Confirmação inválida", fields: camposInvalidos(entrada.error) });
  if (entrada.data.dataFim < entrada.data.dataInicio) return res.status(422).json({ error: "Data final menor que a inicial" });
  if (diasEntre(entrada.data.dataInicio, entrada.data.dataFim).length > 62) {
    return res.status(422).json({ error: "Período máximo de 62 dias por confirmação" });
  }

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const config = await carregarConfig(tx, tenantId);
      const datas = diasEntre(entrada.data.dataInicio, entrada.data.dataFim);
      const ocupacoes = await tx
        .select()
        .from(abOcupacaoDiariaTable)
        .where(and(
          eq(abOcupacaoDiariaTable.tenantId, tenantId),
          gte(abOcupacaoDiariaTable.data, entrada.data.dataInicio),
          lte(abOcupacaoDiariaTable.data, entrada.data.dataFim),
        ));
      const ocupacaoPorData = new Map(ocupacoes.map((item) => [item.data, item]));
      const previsoes = await tx
        .select()
        .from(abBriffingPrevisoesTable)
        .where(and(
          eq(abBriffingPrevisoesTable.tenantId, tenantId),
          gte(abBriffingPrevisoesTable.data, entrada.data.dataInicio),
          lte(abBriffingPrevisoesTable.data, entrada.data.dataFim),
        ));
      const previsaoPorChave = new Map(previsoes.map((item) => [`${item.data}|${item.servico}`, item]));

      let gravadas = 0;
      let preservadas = 0;
      const semDados: string[] = [];

      for (const data of datas) {
        const ocupacao = ocupacaoPorData.get(data);
        for (const servico of entrada.data.servicos) {
          const existente = previsaoPorChave.get(`${data}|${servico}`);
          if (existente && !entrada.data.sobrescrever) {
            preservadas += 1;
            continue;
          }
          if (!ocupacao) {
            semDados.push(data);
            continue;
          }
          const incluirFuncionarios = config.valores["demanda.aplicar_funcionarios"] === true
            || config.porServico[servico]?.["demanda.aplicar_funcionarios"] === true;
          const demanda = calcularDemandaServico({
            adultos: ocupacao.adultos ?? ocupacao.previsaoAdultos ?? 0,
            criancas: ocupacao.criancas ?? ocupacao.previsaoCriancas ?? 0,
            eventos: ocupacao.eventos ?? 0,
            visitantes: ocupacao.visitantes ?? (numeroParametro(config, "demanda.visitantes_padrao") ?? 0),
            funcionarios: incluirFuncionarios || servico === "refeitorio"
              ? ocupacao.funcionarios ?? (numeroParametro(config, "demanda.funcionarios_refeicao") ?? 0)
              : 0,
          }, parametrosDemanda(config, servico));

          if (demanda.pessoasPrevistas === null) continue;
          const pessoas = Math.round(demanda.pessoasPrevistas);
          const equivalentes = demanda.equivalentesPrevistos === null ? null : demanda.equivalentesPrevistos.toFixed(3);

          if (existente) {
            await tx.update(abBriffingPrevisoesTable)
              .set({ ocupacao: pessoas, adultosEquivalentes: equivalentes, updatedAt: new Date() })
              .where(eq(abBriffingPrevisoesTable.id, existente.id));
          } else {
            await tx.insert(abBriffingPrevisoesTable).values({
              tenantId,
              data,
              servico,
              ocupacao: pessoas,
              adultosEquivalentes: equivalentes,
              observacoes: "Confirmado pela central de demanda",
              createdBy: req.user?.sub ?? null,
            });
          }
          gravadas += 1;
        }
      }

      return { gravadas, preservadas, semDados: [...new Set(semDados)] };
    });

    return res.json(resultado);
  } catch (error) {
    console.error("[ab-demanda] confirmar", error);
    return res.status(500).json({ error: "Não foi possível confirmar a demanda" });
  }
});

export default router;
