import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, asc, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abBriffingPrevisoesTable,
  abExtrasConvocacoesTable,
  abExtrasTable,
  abProdutividadeFuncaoTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { custoExtras, dimensionarEquipe, type TipoDiaExtra } from "../lib/ab/equipe.js";

const router: IRouter = Router();

const dataISO = z.iso.date();
const SERVICOS = ["cafe_manha", "lanche_manha", "almoco", "lanche_tarde", "jantar", "refeitorio", "evento", "outro"] as const;

/**
 * Equipe extra e dimensionamento.
 *
 * - O cadastro de extras é próprio do A&B (não duplica colaborador CLT).
 * - O custo usa a tabela por tipo de dia (útil/sábado/domingo/feriado); não
 *   existe "valor único" nem fallback silencioso.
 * - O dimensionamento usa produtividade POR FUNÇÃO cadastrada pelo hotel e a
 *   escala real (`ab_equipe`) — sem índice único para toda a equipe.
 */

function hojeISO(): string {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function tipoDia(data: string): TipoDiaExtra {
  const dia = new Date(`${data}T12:00:00Z`).getUTCDay();
  if (dia === 0) return "domingo";
  if (dia === 6) return "sabado";
  return "util";
}

const corpoExtra = z.object({
  nome: z.string().trim().min(1).max(120),
  telefone: z.string().trim().max(40).nullable().optional(),
  whatsapp: z.string().trim().max(40).nullable().optional(),
  funcao: z.string().trim().min(1).max(80),
  experiencia: z.string().trim().max(1000).nullable().optional(),
  disponibilidade: z.array(z.string().trim().max(40)).max(20).optional(),
  valorDiaUtil: z.number().min(0).max(1_000_000).nullable().optional(),
  valorSabado: z.number().min(0).max(1_000_000).nullable().optional(),
  valorDomingo: z.number().min(0).max(1_000_000).nullable().optional(),
  valorFeriado: z.number().min(0).max(1_000_000).nullable().optional(),
  baseValor: z.enum(["dia", "hora"]).optional(),
  ativo: z.boolean().optional(),
}).strict();

router.get("/tenants/:tenantId/ab/extras", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const extras = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abExtrasTable)
      .where(eq(abExtrasTable.tenantId, tenantId))
      .orderBy(asc(abExtrasTable.nome)));
    return res.json({ extras });
  } catch (error) {
    console.error("[ab-extras] listar", error);
    return res.status(500).json({ error: "Não foi possível listar os extras" });
  }
});

router.post("/tenants/:tenantId/ab/extras", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoExtra.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Extra inválido", fields: camposInvalidos(entrada.error) });
  try {
    const [extra] = await withTenantTx(tenantId, async (tx) => tx.insert(abExtrasTable).values({
      tenantId,
      nome: entrada.data.nome,
      telefone: entrada.data.telefone ?? null,
      whatsapp: entrada.data.whatsapp ?? null,
      funcao: entrada.data.funcao,
      experiencia: entrada.data.experiencia ?? null,
      disponibilidade: entrada.data.disponibilidade ?? [],
      valorDiaUtil: entrada.data.valorDiaUtil === null || entrada.data.valorDiaUtil === undefined ? null : String(entrada.data.valorDiaUtil),
      valorSabado: entrada.data.valorSabado === null || entrada.data.valorSabado === undefined ? null : String(entrada.data.valorSabado),
      valorDomingo: entrada.data.valorDomingo === null || entrada.data.valorDomingo === undefined ? null : String(entrada.data.valorDomingo),
      valorFeriado: entrada.data.valorFeriado === null || entrada.data.valorFeriado === undefined ? null : String(entrada.data.valorFeriado),
      baseValor: entrada.data.baseValor ?? "dia",
      ativo: entrada.data.ativo ?? true,
    }).returning());
    return res.status(201).json(extra);
  } catch (error) {
    console.error("[ab-extras] criar", error);
    return res.status(500).json({ error: "Não foi possível cadastrar o extra" });
  }
});

router.patch("/tenants/:tenantId/ab/extras/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoExtra.partial().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Extra inválido", fields: camposInvalidos(entrada.error) });
  const { valorDiaUtil, valorSabado, valorDomingo, valorFeriado, ...resto } = entrada.data;
  try {
    const [extra] = await withTenantTx(tenantId, async (tx) => tx.update(abExtrasTable)
      .set({
        ...resto,
        ...(valorDiaUtil !== undefined ? { valorDiaUtil: valorDiaUtil === null ? null : String(valorDiaUtil) } : {}),
        ...(valorSabado !== undefined ? { valorSabado: valorSabado === null ? null : String(valorSabado) } : {}),
        ...(valorDomingo !== undefined ? { valorDomingo: valorDomingo === null ? null : String(valorDomingo) } : {}),
        ...(valorFeriado !== undefined ? { valorFeriado: valorFeriado === null ? null : String(valorFeriado) } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(abExtrasTable.tenantId, tenantId), eq(abExtrasTable.id, id)))
      .returning());
    if (!extra) return res.status(404).json({ error: "Extra não encontrado" });
    return res.json(extra);
  } catch (error) {
    console.error("[ab-extras] atualizar", error);
    return res.status(500).json({ error: "Não foi possível atualizar o extra" });
  }
});

// ─── Convocação com custo por tipo de dia ──────────────────────────────────

router.get("/tenants/:tenantId/ab/extras/convocacoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({ dataInicio: dataISO.optional(), dataFim: dataISO.optional() }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido" });
  const inicio = filtro.data.dataInicio ?? hojeISO();
  const fim = filtro.data.dataFim ?? inicio;
  try {
    const convocacoes = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abExtrasConvocacoesTable)
      .where(and(
        eq(abExtrasConvocacoesTable.tenantId, tenantId),
        gte(abExtrasConvocacoesTable.data, inicio),
        lte(abExtrasConvocacoesTable.data, fim),
      ))
      .orderBy(desc(abExtrasConvocacoesTable.data)));
    return res.json({ convocacoes });
  } catch (error) {
    console.error("[ab-extras] convocacoes", error);
    return res.status(500).json({ error: "Não foi possível listar as convocações" });
  }
});

router.post("/tenants/:tenantId/ab/extras/convocacoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    extraId: z.string().uuid(),
    data: dataISO,
    servico: z.enum(SERVICOS).optional(),
    horas: z.number().positive().max(24).optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Convocação inválida", fields: camposInvalidos(entrada.error) });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [extra] = await tx.select().from(abExtrasTable)
        .where(and(eq(abExtrasTable.tenantId, tenantId), eq(abExtrasTable.id, entrada.data.extraId)))
        .limit(1);
      if (!extra) return { erro: "Extra não encontrado", status: 404 as const };
      if (!extra.ativo) return { erro: "Extra inativo", status: 409 as const };

      const tipo = tipoDia(entrada.data.data);
      const valoresMap = {
        util: extra.valorDiaUtil,
        sabado: extra.valorSabado,
        domingo: extra.valorDomingo,
        feriado: extra.valorFeriado,
      } as const;
      const valorTipo = valoresMap[tipo];
      if (valorTipo === null || valorTipo === undefined) {
        return { erro: `Extra sem valor cadastrado para ${tipo}`, status: 422 as const };
      }
      const calculo = custoExtras({
        convocacoes: [{ tipoDia: tipo, quantidade: 1, horas: entrada.data.horas }],
        valores: [{ tipoDia: tipo, valor: Number(valorTipo), base: extra.baseValor as "dia" | "hora" }],
      });
      if (calculo.pendencias.length > 0) return { erro: calculo.pendencias[0]!, status: 422 as const };

      // H08: idempotência por conteúdo. Repetir a mesma convocação (mesmo
      // extra, data e serviço ainda prevista) devolve a existente em vez de
      // criar uma segunda linha; duas requisições concorrentes são contidas
      // pelo índice único parcial da migration de idempotência.
      const [existente] = await tx.select().from(abExtrasConvocacoesTable)
        .where(and(
          eq(abExtrasConvocacoesTable.tenantId, tenantId),
          eq(abExtrasConvocacoesTable.extraId, extra.id),
          eq(abExtrasConvocacoesTable.data, entrada.data.data),
          eq(abExtrasConvocacoesTable.status, "prevista"),
          entrada.data.servico
            ? eq(abExtrasConvocacoesTable.servico, entrada.data.servico)
            : isNull(abExtrasConvocacoesTable.servico),
        ))
        .limit(1);
      if (existente) {
        return {
          convocacao: existente,
          custo: Number(existente.valor),
          criado: false,
          comunicacao: { enviada: false, canal: null, motivo: "registro_interno" },
        };
      }

      const [convocacao] = await tx.insert(abExtrasConvocacoesTable).values({
        tenantId,
        extraId: extra.id,
        data: entrada.data.data,
        servico: entrada.data.servico ?? null,
        tipoDia: tipo,
        horas: entrada.data.horas === undefined ? null : String(entrada.data.horas),
        valor: calculo.custo.toFixed(2),
        status: "prevista",
        createdBy: req.user?.sub ?? null,
      }).returning();
      return {
        convocacao: convocacao!,
        custo: calculo.custo,
        criado: true,
        comunicacao: { enviada: false, canal: null, motivo: "registro_interno" },
      };
    });
    if (resultado.status !== undefined && "erro" in resultado) return res.status(resultado.status).json({ error: resultado.erro });
    // 201 só quando a convocação foi criada; repetição idempotente devolve a
    // existente com 200 para o cliente distinguir os dois casos.
    return res.status(resultado.criado ? 201 : 200).json(resultado);
  } catch (error) {
    console.error("[ab-extras] convocar", error);
    return res.status(500).json({ error: "Não foi possível registrar a convocação" });
  }
});

// ─── Produtividade por função ─────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/produtividade", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const funcoes = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abProdutividadeFuncaoTable)
      .where(eq(abProdutividadeFuncaoTable.tenantId, tenantId))
      .orderBy(asc(abProdutividadeFuncaoTable.funcao)));
    return res.json({ funcoes });
  } catch (error) {
    console.error("[ab-produtividade] listar", error);
    return res.status(500).json({ error: "Não foi possível listar a produtividade" });
  }
});

router.put("/tenants/:tenantId/ab/produtividade", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    funcao: z.string().trim().min(1).max(80),
    refeicoesPorHora: z.number().positive().max(10_000),
    horasTurno: z.number().positive().max(24).optional(),
    custoHora: z.number().min(0).max(1_000_000).nullable().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Produtividade inválida", fields: camposInvalidos(entrada.error) });
  try {
    const funcao = await withTenantTx(tenantId, async (tx) => {
      const existente = await tx.select().from(abProdutividadeFuncaoTable)
        .where(and(
          eq(abProdutividadeFuncaoTable.tenantId, tenantId),
          sql`lower(btrim(${abProdutividadeFuncaoTable.funcao})) = lower(btrim(${entrada.data.funcao}))`,
        )).limit(1);
      if (existente[0]) {
        const [atualizado] = await tx.update(abProdutividadeFuncaoTable)
          .set({
            refeicoesPorHora: String(entrada.data.refeicoesPorHora),
            horasTurno: String(entrada.data.horasTurno ?? 8),
            custoHora: entrada.data.custoHora === null || entrada.data.custoHora === undefined ? null : String(entrada.data.custoHora),
            updatedBy: req.user?.sub ?? null,
            updatedAt: new Date(),
          })
          .where(eq(abProdutividadeFuncaoTable.id, existente[0].id))
          .returning();
        return atualizado;
      }
      const [criado] = await tx.insert(abProdutividadeFuncaoTable).values({
        tenantId,
        funcao: entrada.data.funcao,
        refeicoesPorHora: String(entrada.data.refeicoesPorHora),
        horasTurno: String(entrada.data.horasTurno ?? 8),
        custoHora: entrada.data.custoHora === null || entrada.data.custoHora === undefined ? null : String(entrada.data.custoHora),
        updatedBy: req.user?.sub ?? null,
      }).returning();
      return criado;
    });
    return res.json(funcao);
  } catch (error) {
    console.error("[ab-produtividade] salvar", error);
    return res.status(500).json({ error: "Não foi possível salvar a produtividade" });
  }
});

// ─── Dimensionamento ─────────────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/equipe/dimensionamento", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    data: dataISO.optional(),
    servico: z.enum(SERVICOS).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido" });
  const data = filtro.data.data ?? hojeISO();
  const servico = filtro.data.servico ?? "almoco";

  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const [previsao] = await tx.select().from(abBriffingPrevisoesTable)
        .where(and(
          eq(abBriffingPrevisoesTable.tenantId, tenantId),
          eq(abBriffingPrevisoesTable.data, data),
          eq(abBriffingPrevisoesTable.servico, servico),
        )).limit(1);
      const funcoes = await tx.select().from(abProdutividadeFuncaoTable)
        .where(eq(abProdutividadeFuncaoTable.tenantId, tenantId));
      const escalados = (await tx.execute(sql`
        SELECT COALESCE(c.nome, 'Sem função') AS funcao, count(*)::int AS total
          FROM ab_equipe e
          LEFT JOIN ab_cargos c ON c.tenant_id = e.tenant_id AND c.id = e.cargo_id
         WHERE e.tenant_id = ${tenantId} AND e.ativo = true
           AND e.dias_semana::jsonb @> to_jsonb(${new Date(`${data}T12:00:00Z`).getUTCDay()}::int)
         GROUP BY 1
      `) as unknown as { rows?: Array<{ funcao: string; total: number }> }).rows ?? [];
      return { previsao, funcoes, escalados };
    });

    const refeicoes = dados.previsao?.ocupacao ?? 0;
    const porFuncao = dados.funcoes.map((funcao) => {
      const escalado = dados.escalados.find((item) => item.funcao.toLowerCase() === funcao.funcao.toLowerCase());
      return {
        funcao: funcao.funcao,
        refeicoesPorHora: Number(funcao.refeicoesPorHora),
        horasDisponiveis: Number(funcao.horasTurno),
        profissionaisDisponiveis: escalado?.total ?? 0,
        custoHora: funcao.custoHora === null ? null : Number(funcao.custoHora),
      };
    });

    if (porFuncao.length === 0) {
      return res.json({
        data,
        servico,
        refeicoes,
        disponivel: false,
        motivo: "Nenhuma produtividade por função cadastrada. Configure em Produtividade por função.",
        porFuncao: [],
      });
    }

    const dimensionamento = dimensionarEquipe({ refeicoes, funcoes: porFuncao });

    return res.json({
      data,
      servico,
      disponivel: true,
      base: dados.previsao
        ? { origem: "previsao_confirmada", adultosEquivalentes: dados.previsao.adultosEquivalentes }
        : { origem: "sem_previsao", adultosEquivalentes: null },
      ...dimensionamento,
    });
  } catch (error) {
    console.error("[ab-equipe] dimensionamento", error);
    return res.status(500).json({ error: "Não foi possível dimensionar a equipe" });
  }
});

export default router;
