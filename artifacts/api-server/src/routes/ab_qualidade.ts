import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod/v4";
import { abSobrasTable } from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";

const router: IRouter = Router();

/**
 * Qualidade e aprovação sanitária de sobras.
 *
 * O sistema NÃO autoriza reaproveitamento automaticamente. A sobra nasce
 * `pendente`; aprovar exige decisão humana registrada (quem e quando). A tela
 * de sobras continua registrando; aqui é o parecer técnico.
 */

router.get("/tenants/:tenantId/ab/qualidade/sobras", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    aprovacao: z.enum(["pendente", "aprovado", "rejeitado"]).optional(),
    dataInicio: z.iso.date().optional(),
    dataFim: z.iso.date().optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });
  try {
    const registros = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abSobrasTable)
      .where(and(
        eq(abSobrasTable.tenantId, tenantId),
        ...(filtro.data.aprovacao ? [eq(abSobrasTable.aprovacaoStatus, filtro.data.aprovacao)] : []),
      ))
      .orderBy(desc(abSobrasTable.data))
      .limit(200));
    return res.json({
      registros: registros.filter((item) => {
        if (filtro.data.dataInicio && item.data < filtro.data.dataInicio) return false;
        if (filtro.data.dataFim && item.data > filtro.data.dataFim) return false;
        return true;
      }),
      resumo: {
        pendentes: registros.filter((item) => item.aprovacaoStatus === "pendente").length,
        aprovados: registros.filter((item) => item.aprovacaoStatus === "aprovado").length,
        rejeitados: registros.filter((item) => item.aprovacaoStatus === "rejeitado").length,
      },
    });
  } catch (error) {
    console.error("[ab-qualidade] listar", error);
    return res.status(500).json({ error: "Não foi possível listar as sobras para avaliação" });
  }
});

router.patch("/tenants/:tenantId/ab/qualidade/sobras/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    aprovacaoStatus: z.enum(["aprovado", "rejeitado"]),
    classificacao: z.enum([
      "sobra_nao_exposta",
      "sobra_buffet_exposto",
      "resto_prato",
      "perda_preparacao",
      "erro_producao",
      "produto_vencido",
      "produto_deteriorado",
      "nao_conformidade",
    ]).nullable().optional(),
    destino: z.enum([
      "descarte",
      "avaliacao_tecnica",
      "armazenamento_autorizado",
      "transferencia_autorizada",
      "refeitorio",
      "confeitaria",
      "transformacao",
    ]).nullable().optional(),
    condicaoSanitaria: z.string().trim().max(1000).nullable().optional(),
    observacao: z.string().trim().max(1000).nullable().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Parecer inválido", fields: camposInvalidos(entrada.error) });

  try {
    const [sobra] = await withTenantTx(tenantId, async (tx) => tx.update(abSobrasTable)
      .set({
        aprovacaoStatus: entrada.data.aprovacaoStatus,
        aprovadoPor: req.user?.sub ?? null,
        aprovadoEm: new Date(),
        ...(entrada.data.classificacao !== undefined ? { classificacao: entrada.data.classificacao } : {}),
        ...(entrada.data.destino !== undefined ? { destino: entrada.data.destino } : {}),
        ...(entrada.data.condicaoSanitaria !== undefined ? { condicaoSanitaria: entrada.data.condicaoSanitaria } : {}),
        ...(entrada.data.observacao !== undefined ? { observacao: entrada.data.observacao } : {}),
      })
      .where(and(eq(abSobrasTable.tenantId, tenantId), eq(abSobrasTable.id, id)))
      .returning());
    if (!sobra) return res.status(404).json({ error: "Sobra não encontrada" });
    return res.json(sobra);
  } catch (error) {
    console.error("[ab-qualidade] parecer", error);
    return res.status(500).json({ error: "Não foi possível registrar o parecer" });
  }
});

router.get("/tenants/:tenantId/ab/qualidade/resumo", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const registros = await withTenantTx(tenantId, async (tx) => tx
      .select({ status: abSobrasTable.aprovacaoStatus, peso: abSobrasTable.pesoKg })
      .from(abSobrasTable)
      .where(and(eq(abSobrasTable.tenantId, tenantId), inArray(abSobrasTable.aprovacaoStatus, ["pendente", "aprovado", "rejeitado"]))));
    const porStatus = registros.reduce<Record<string, { registros: number; kg: number }>>((acc, item) => {
      const atual = acc[item.status] ?? { registros: 0, kg: 0 };
      atual.registros += 1;
      atual.kg += Number(item.pesoKg);
      acc[item.status] = atual;
      return acc;
    }, {});
    return res.json({ porStatus });
  } catch (error) {
    console.error("[ab-qualidade] resumo", error);
    return res.status(500).json({ error: "Não foi possível resumir a qualidade" });
  }
});

export default router;
