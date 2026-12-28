import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { alinharPrevisoes, usaOcupacaoDoDia, doHotel } from "../lib/ab/ocupacao-aj.js";
import { Router, type IRouter } from "express";
import { and, eq, gte, lte } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abBriffingPrevisoesTable,
  abOcupacaoDiariaTable,
  abParametrosTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { entradaDemandaDoServico } from "../lib/ab/quantitativo-cardapio.js";
import { dataBaseOcupacao, diaAnterior } from "../lib/ab/ocupacao-servico.js";
import {
  SERVICOS_ALIMENTACAO,
  calcularDemandaServico,
  composicaoPrevista,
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
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({ dataInicio: dataISO, dataFim: dataISO.optional() }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Período inválido", fields: camposInvalidos(filtro.error) });
  const inicio = filtro.data.dataInicio;
  const fim = filtro.data.dataFim ?? inicio;
  if (fim < inicio) return res.status(422).json({ error: "Data final menor que a inicial" });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const aj = await usaOcupacaoDoDia(tx, tenantId);
      const config = await carregarConfig(tx, tenantId);
      const ocupacoes = await tx
        .select()
        .from(abOcupacaoDiariaTable)
        .where(and(
          eq(abOcupacaoDiariaTable.tenantId, tenantId),
          gte(abOcupacaoDiariaTable.data, diaAnterior(inicio)),
          lte(abOcupacaoDiariaTable.data, fim),
        ));
      const salvas = await tx
        .select()
        .from(abBriffingPrevisoesTable)
        .where(and(
          eq(abBriffingPrevisoesTable.tenantId, tenantId),
          gte(abBriffingPrevisoesTable.data, inicio),
          lte(abBriffingPrevisoesTable.data, fim),
        ));
      const previsoes = await alinharPrevisoes(tx, tenantId, salvas, aj);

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
          const ocupacaoServico = ocupacaoPorData.get(aj ? data : dataBaseOcupacao(data, servico));
          const base = entradaDemandaDoServico(ocupacaoServico, servico, config, data);
          if (!base) {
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
          const demanda = calcularDemandaServico(base, { ...parametrosDemanda(config, servico), ...(aj && doHotel(servico) ? { adesao: 1, margemSeguranca: 0 } : {}) });

          servicos[servico] = {
            demanda,
            sugestaoPessoas: demanda.pessoasPrevistas === null ? null : Math.ceil(demanda.pessoasPrevistas),
            sugestaoEquivalentes: demanda.pessoasPrevistas === null ? null : (() => { const valor = composicaoPrevista(base, demanda, Math.ceil(demanda.pessoasPrevistas)).equivalentes; return valor == null ? null : Number(valor); })(),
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
          const baseEquivalentes = item.previsao ? item.previsao.equivalentes ?? 0 : item.sugestaoEquivalentes ?? 0;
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
        ocupacaoDoDia: aj, periodo: { inicio, fim },
        dias,
        resumo,
        servicos: SERVICOS,
        pendencias,
        metodo:
          "Hóspedes conforme diária; refeitório e eventos usam somente os respectivos participantes; " +
          "atendimentos = (pessoas + colaboradores em refeição) × adesão × (1 + margem). Adesão padrão de 100% quando não configurada.",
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
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoConfirmar.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Confirmação inválida", fields: camposInvalidos(entrada.error) });
  if (entrada.data.dataFim < entrada.data.dataInicio) return res.status(422).json({ error: "Data final menor que a inicial" });
  if (diasEntre(entrada.data.dataInicio, entrada.data.dataFim).length > 62) {
    return res.status(422).json({ error: "Período máximo de 62 dias por confirmação" });
  }

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const aj = await usaOcupacaoDoDia(tx, tenantId);
      const config = await carregarConfig(tx, tenantId);
      const datas = diasEntre(entrada.data.dataInicio, entrada.data.dataFim);
      const ocupacoes = await tx
        .select()
        .from(abOcupacaoDiariaTable)
        .where(and(
          eq(abOcupacaoDiariaTable.tenantId, tenantId),
          gte(abOcupacaoDiariaTable.data, diaAnterior(entrada.data.dataInicio)),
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
        for (const servico of entrada.data.servicos) {
          const existente = previsaoPorChave.get(`${data}|${servico}`);
          if (existente && !entrada.data.sobrescrever) {
            preservadas += 1;
            continue;
          }
          const base = entradaDemandaDoServico(ocupacaoPorData.get(aj ? data : dataBaseOcupacao(data, servico)), servico, config, data);
          if (!base) {
            semDados.push(data);
            continue;
          }
          const demanda = calcularDemandaServico(base, { ...parametrosDemanda(config, servico), ...(aj && doHotel(servico) ? { adesao: 1, margemSeguranca: 0 } : {}) });

          if (demanda.pessoasPrevistas === null) continue;
          const pessoas = Math.round(demanda.pessoasPrevistas);
          const { equivalentes, adultosPrevistos, criancas06Previstas, criancas712Previstas } = composicaoPrevista(base, demanda, pessoas);

          if (existente) {
            await tx.update(abBriffingPrevisoesTable)
              .set({ ocupacao: pessoas, adultosEquivalentes: equivalentes, adultosPrevistos, criancas06Previstas, criancas712Previstas, updatedAt: new Date() })
              .where(eq(abBriffingPrevisoesTable.id, existente.id));
          } else {
            await tx.insert(abBriffingPrevisoesTable).values({
              tenantId,
              data,
              servico,
              ocupacao: pessoas,
              adultosEquivalentes: equivalentes,
              adultosPrevistos, criancas06Previstas, criancas712Previstas,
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
