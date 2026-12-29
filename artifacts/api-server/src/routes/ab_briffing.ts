import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { alinharPrevisoes } from "../lib/ab/ocupacao-aj.js";
import { Router, type IRouter } from "express";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod/v4";
import { abBriffingPrevisoesTable, abOcupacaoDiariaTable } from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { gerarBriefingsPadrao } from "../services/briefing-automatico.js";

const router: IRouter = Router();

const SERVICOS = ["cafe_manha", "lanche_manha", "almoco", "lanche_tarde", "jantar", "refeitorio", "refeitorio_noite", "evento", "outro"] as const;

const corpoPrevisao = z.object({
  data: z.iso.date(),
  servico: z.enum(SERVICOS),
  ocupacao: z.number().int().min(0).max(100_000),
  adultosEquivalentes: z.number().finite().min(0).max(100_000).nullable().optional(),
  adultosPrevistos: z.number().int().min(0).max(100_000).optional(),
  criancas06Previstas: z.number().int().min(0).max(100_000).optional(),
  criancas712Previstas: z.number().int().min(0).max(100_000).optional(),
  evento: z.string().trim().max(255).nullable().optional(),
  observacoes: z.string().trim().max(2000).nullable().optional(),
}).strict()
  .refine(item => item.adultosEquivalentes == null || item.adultosEquivalentes <= item.ocupacao, { path: ["adultosEquivalentes"], message: "Equivalentes não podem exceder pessoas" })
  .refine(item => {
    const faixas = [item.adultosPrevistos, item.criancas06Previstas, item.criancas712Previstas];
    return faixas.every(valor => valor === undefined) || (faixas.every(valor => valor !== undefined) && faixas.reduce((soma, valor) => soma + (valor ?? 0), 0) === item.ocupacao);
  }, { path: ["adultosPrevistos"], message: "Adultos e crianças por faixa etária devem somar as pessoas previstas" });

function selectPrevisao() {
  return {
    id: abBriffingPrevisoesTable.id,
    data: abBriffingPrevisoesTable.data,
    servico: abBriffingPrevisoesTable.servico,
    ocupacao: abBriffingPrevisoesTable.ocupacao,
    adultosEquivalentes: abBriffingPrevisoesTable.adultosEquivalentes,
    adultosPrevistos: abBriffingPrevisoesTable.adultosPrevistos,
    criancas06Previstas: abBriffingPrevisoesTable.criancas06Previstas,
    criancas712Previstas: abBriffingPrevisoesTable.criancas712Previstas,
    evento: abBriffingPrevisoesTable.evento,
    observacoes: abBriffingPrevisoesTable.observacoes,
    updatedAt: abBriffingPrevisoesTable.updatedAt,
  };
}

router.get("/tenants/:tenantId/ab/briffing/previsoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    data: z.iso.date().optional(),
    de: z.iso.date().optional(),
    ate: z.iso.date().optional(),
    servico: z.enum(SERVICOS).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });

  try {
    const previsoes = await withTenantTx(tenantId, async (tx) => {
      const conditions = [eq(abBriffingPrevisoesTable.tenantId, tenantId)];
      if (filtro.data.data) conditions.push(eq(abBriffingPrevisoesTable.data, filtro.data.data));
      if (filtro.data.de) conditions.push(gte(abBriffingPrevisoesTable.data, filtro.data.de));
      if (filtro.data.ate) conditions.push(lte(abBriffingPrevisoesTable.data, filtro.data.ate));
      if (filtro.data.servico) conditions.push(eq(abBriffingPrevisoesTable.servico, filtro.data.servico));
      const salvas = await tx
        .select(selectPrevisao())
        .from(abBriffingPrevisoesTable)
        .where(and(...conditions))
        .orderBy(desc(abBriffingPrevisoesTable.data), abBriffingPrevisoesTable.servico)
        .limit(800);
      return alinharPrevisoes(tx, tenantId, salvas);
    });
    return res.json({ previsoes });
  } catch (error) {
    console.error("[ab-briffing] list", error);
    return res.status(500).json({ error: "Não foi possível listar as previsões" });
  }
});

router.put("/tenants/:tenantId/ab/briffing/previsoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const input = corpoPrevisao.safeParse(req.body);
  if (!input.success) {
    return res.status(422).json({ error: "Previsão inválida", fields: camposInvalidos(input.error) });
  }

  try {
    const previsao = await withTenantTx(tenantId, async (tx) => {
      const [existente] = await tx
        .select({ id: abBriffingPrevisoesTable.id })
        .from(abBriffingPrevisoesTable)
        .where(and(
          eq(abBriffingPrevisoesTable.tenantId, tenantId),
          eq(abBriffingPrevisoesTable.data, input.data.data),
          eq(abBriffingPrevisoesTable.servico, input.data.servico),
        ))
        .limit(1);
      if (existente) {
        const [row] = await tx.update(abBriffingPrevisoesTable).set({
          ocupacao: input.data.ocupacao,
          adultosEquivalentes: input.data.adultosEquivalentes == null ? null : input.data.adultosEquivalentes.toFixed(3),
          adultosPrevistos: input.data.adultosPrevistos ?? null,
          criancas06Previstas: input.data.criancas06Previstas ?? null,
          criancas712Previstas: input.data.criancas712Previstas ?? null,
          ...(input.data.evento !== undefined ? { evento: input.data.evento } : {}),
          ...(input.data.observacoes !== undefined ? { observacoes: input.data.observacoes } : {}),
          updatedAt: new Date(),
        }).where(eq(abBriffingPrevisoesTable.id, existente.id)).returning(selectPrevisao());
        return row;
      }
      const [row] = await tx.insert(abBriffingPrevisoesTable).values({
        tenantId,
        data: input.data.data,
        servico: input.data.servico,
        ocupacao: input.data.ocupacao,
        adultosEquivalentes: input.data.adultosEquivalentes == null ? null : input.data.adultosEquivalentes.toFixed(3),
        adultosPrevistos: input.data.adultosPrevistos ?? null,
        criancas06Previstas: input.data.criancas06Previstas ?? null,
        criancas712Previstas: input.data.criancas712Previstas ?? null,
        evento: input.data.evento ?? null,
        observacoes: input.data.observacoes ?? null,
        createdBy: req.user?.sub ?? null,
      }).returning(selectPrevisao());
      return row;
    });
    return res.status(201).json(previsao);
  } catch (error) {
    console.error("[ab-briffing] upsert", error);
    return res.status(500).json({ error: "Não foi possível salvar a previsão" });
  }
});

router.delete("/tenants/:tenantId/ab/briffing/previsoes/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().trim().min(1).max(100).safeParse(id).success) return res.status(422).json({ error: "Previsão inválida" });
  try {
    const removida = await withTenantTx(tenantId, async (tx) => (
      await tx.delete(abBriffingPrevisoesTable)
        .where(and(eq(abBriffingPrevisoesTable.tenantId, tenantId), eq(abBriffingPrevisoesTable.id, id)))
        .returning({ id: abBriffingPrevisoesTable.id })
    ).length > 0);
    return removida ? res.status(204).send() : res.status(404).json({ error: "Previsão não encontrada" });
  } catch (error) {
    console.error("[ab-briffing] delete", error);
    return res.status(500).json({ error: "Não foi possível excluir a previsão" });
  }
});


const quantidadeDiaria = z.number().int().min(0).max(100000).nullable();
const corpoOcupacaoDiaria = z.object({
  data: z.iso.date(),
  adultos: quantidadeDiaria,
  criancas: quantidadeDiaria,
  criancas06: quantidadeDiaria.optional(),
  criancas712: quantidadeDiaria.optional(),
  uh: quantidadeDiaria,
  chegadas: quantidadeDiaria,
  saidas: quantidadeDiaria,
  funcionarios: quantidadeDiaria,
  eventos: quantidadeDiaria,
  visitantes: quantidadeDiaria,
  dayUse: quantidadeDiaria,
  passantes: quantidadeDiaria,
  jantarExtra: quantidadeDiaria,
}).strict().refine(item => (item.criancas06 == null && item.criancas712 == null) || (item.criancas06 != null && item.criancas712 != null && item.criancas06 + item.criancas712 === item.criancas), { path: ["criancas06"], message: "As faixas de crianças devem somar o total de crianças" });

router.get("/tenants/:tenantId/ab/ocupacao-diaria", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({ de: z.iso.date(), ate: z.iso.date() }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Período inválido" });
  const { de, ate } = filtro.data;
  if (ate < de || Date.parse(ate) - Date.parse(de) > 366 * 86400000) return res.status(422).json({ error: "Período inválido (máximo 367 dias)" });
  try {
    const ocupacoes = await withTenantTx(tenantId, tx => tx.select().from(abOcupacaoDiariaTable)
      .where(and(eq(abOcupacaoDiariaTable.tenantId, tenantId), gte(abOcupacaoDiariaTable.data, de), lte(abOcupacaoDiariaTable.data, ate)))
      .orderBy(abOcupacaoDiariaTable.data));
    return res.json({ ocupacoes });
  } catch (error) {
    console.error("[ab-ocupacao-diaria] list", error);
    return res.status(500).json({ error: "Não foi possível consultar a ocupação diária" });
  }
});

router.put("/tenants/:tenantId/ab/ocupacao-diaria", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    ocupacoes: z.array(corpoOcupacaoDiaria).min(1).max(31),
    /** Recalcula café/almoço/jantar do período; padrão true ao salvar ocupação. */
    sobrescreverBriefings: z.boolean().optional().default(true),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Ocupação inválida", fields: camposInvalidos(entrada.error) });
  if (new Set(entrada.data.ocupacoes.map(item => item.data)).size !== entrada.data.ocupacoes.length) return res.status(422).json({ error: "Datas duplicadas" });
  try {
    const ocupacoes = await withTenantTx(tenantId, async tx => {
      const registros = [];
      for (const item of entrada.data.ocupacoes) {
        const { data, ...quantidades } = item;
        const [registro] = await tx.insert(abOcupacaoDiariaTable).values({
          tenantId,
          data,
          ...quantidades,
          origem: "manual",
          atualizadoPor: req.user?.sub ?? null,
        })
          .onConflictDoUpdate({
            target: [abOcupacaoDiariaTable.tenantId, abOcupacaoDiariaTable.data],
            set: { ...quantidades, origem: "manual", atualizadoPor: req.user?.sub ?? null, updatedAt: new Date() },
          })
          .returning();
        registros.push(registro);
      }
      return registros;
    });
    // A ocupação já está gravada neste ponto. Se o recálculo das previsões
    // falhar, a resposta NÃO pode ser erro — senão a tela diz "não salvou"
    // quando salvou. Devolve 200 com o aviso e o motivo.
    let briefings: Awaited<ReturnType<typeof gerarBriefingsPadrao>> | null = null;
    let aviso: string | null = null;
    try {
      briefings = await gerarBriefingsPadrao(
        tenantId,
        ocupacoes.map((item: { data: string }) => item.data),
        { sobrescrever: entrada.data.sobrescreverBriefings },
      );
    } catch (falhaBriefing) {
      console.error("[ab-ocupacao-diaria] briefing", falhaBriefing);
      aviso = "Ocupação salva, mas o recálculo das previsões de refeição falhou. As previsões anteriores foram mantidas.";
    }
    return res.json({ ocupacoes, briefings, aviso });
  } catch (error) {
    console.error("[ab-ocupacao-diaria] save", error);
    return res.status(500).json({ error: "Não foi possível salvar a ocupação diária" });
  }
});

import { mountRevenue } from "../lib/revenue-management/routes.js";
mountRevenue(router);
export default router;
