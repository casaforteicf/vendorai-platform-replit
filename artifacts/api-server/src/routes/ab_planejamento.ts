import { Router, type IRouter } from "express";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { z } from "zod/v4";
import { abBriffingPrevisoesTable } from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { calcularNecessidadeDoPeriodo } from "../lib/ab/necessidade-cardapio.js";

const router: IRouter = Router();

const dataISO = z.iso.date();
const SERVICOS = ["cafe_manha", "lanche_manha", "almoco", "lanche_tarde", "jantar", "refeitorio", "evento", "outro"] as const;

/**
 * Planejamento do restaurante usando o A&B novo:
 * hóspedes por período + cardápios do dia + fichas técnicas + estoque de insumos.
 */
router.post("/tenants/:tenantId/ab/planejamento/previsoes-periodo", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    dataInicio: dataISO,
    dataFim: dataISO,
    servico: z.enum(SERVICOS),
    ocupacao: z.number().int().min(0).max(100000),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Período inválido", fields: camposInvalidos(entrada.error) });
  if (entrada.data.dataFim < entrada.data.dataInicio) return res.status(422).json({ error: "Data final menor que a inicial" });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      let atualizados = 0;
      const cursor = new Date(`${entrada.data.dataInicio}T12:00:00Z`);
      const fim = new Date(`${entrada.data.dataFim}T12:00:00Z`);
      while (cursor <= fim) {
        const data = cursor.toISOString().slice(0, 10);
        await tx.insert(abBriffingPrevisoesTable).values({
          tenantId,
          data,
          servico: entrada.data.servico,
          ocupacao: entrada.data.ocupacao,
          createdBy: req.user?.sub ?? null,
          observacoes: "Planejamento por período",
        }).onConflictDoUpdate({
          target: [abBriffingPrevisoesTable.tenantId, abBriffingPrevisoesTable.data, abBriffingPrevisoesTable.servico],
          set: { ocupacao: entrada.data.ocupacao, adultosEquivalentes: null, updatedAt: new Date() },
        });
        atualizados += 1;
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
      return { dias: atualizados };
    });
    return res.json(resultado);
  } catch (erro) {
    console.error("[ab-planejamento] previsoes", erro);
    return res.status(500).json({ error: "Não foi possível salvar as previsões" });
  }
});

// ── GET /tenants/:tenantId/ab/planejamento/necessidades ─────────────────────
//
// Leitura da necessidade do período. O cálculo vive em
// `lib/ab/necessidade-cardapio.ts` para ser compartilhado com a geração de
// ordem de compra (`POST /ab/ordens-compra/a-partir-necessidade`), que antes
// não existia — a necessidade era só leitura (achado 5.1 do AB-40).
router.get("/tenants/:tenantId/ab/planejamento/necessidades", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    dataInicio: dataISO,
    dataFim: dataISO,
    proteinaPorAdulto: z.coerce.number().min(0).max(5000).optional(),
    acompanhamentoPorAdulto: z.coerce.number().min(0).max(5000).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });
  if (filtro.data.dataFim < filtro.data.dataInicio) return res.status(422).json({ error: "Data final menor que a inicial" });

  try {
    const resultado = await withTenantTx(tenantId, (tx) =>
      calcularNecessidadeDoPeriodo(tx, tenantId, {
        dataInicio: filtro.data.dataInicio,
        dataFim: filtro.data.dataFim,
      }),
    );
    return res.json({
      ...resultado,
      proteinaPorAdulto: filtro.data.proteinaPorAdulto ?? 300,
      acompanhamentoPorAdulto: filtro.data.acompanhamentoPorAdulto ?? 150,
      metodoCalculo: "porcoes_por_pax",
    });
  } catch (erro) {
    console.error("[ab-planejamento] necessidades", erro);
    return res.status(500).json({ error: "Não foi possível calcular as necessidades" });
  }
});

// ── POST /tenants/:tenantId/ab/planejamento/necessidades-selecao ────────────
//
// Necessidade das ocorrências escolhidas explicitamente (data + serviço), não
// de um intervalo de datas. É o que alimenta "Revisar datas e serviços" do
// briefing: marcar a ceia de 24/12 e o almoço de 25/12 sem o café da manhã.
router.post("/tenants/:tenantId/ab/planejamento/necessidades-selecao", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });

  const entrada = z
    .object({
      ocorrencias: z
        .array(z.object({ data: dataISO, servico: z.enum(SERVICOS) }).strict())
        .min(1)
        .max(200),
    })
    .strict()
    .safeParse(req.body ?? {});
  if (!entrada.success) {
    return res.status(422).json({ error: "Seleção inválida", fields: camposInvalidos(entrada.error) });
  }

  try {
    const resultado = await withTenantTx(tenantId, (tx) =>
      calcularNecessidadeDoPeriodo(tx, tenantId, { ocorrencias: entrada.data.ocorrencias }),
    );
    return res.json({ ...resultado, metodoCalculo: "porcoes_por_pax" });
  } catch (erro) {
    console.error("[ab-planejamento] necessidades-selecao", erro);
    return res.status(500).json({ error: "Não foi possível calcular as necessidades da seleção" });
  }
});

export default router;
