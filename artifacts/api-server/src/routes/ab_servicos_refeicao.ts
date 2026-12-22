import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod/v4";
import { abParametrosTable } from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";

const router: IRouter = Router();

/**
 * Nomes/horários dos serviços de refeição, por tenant.
 *
 * Guardado em `ab_parametros` com a chave `operacao.servicos_refeicao`.
 * O padrão só é usado quando o hotel ainda não salvou nada. Renomear aqui muda
 * o rótulo exibido no dashboard/demandas sem alterar a chave técnica do serviço.
 */

const CHAVE = "operacao.servicos_refeicao";

const SERVICOS = [
  "cafe_manha",
  "lanche_manha",
  "almoco",
  "lanche_tarde",
  "jantar",
  "refeitorio",
  "refeitorio_noite",
  "evento",
] as const;

type Servico = (typeof SERVICOS)[number];

const PADRAO: Array<{ chave: Servico; rotulo: string; horario: string | null; ativo: boolean }> = [
  { chave: "cafe_manha", rotulo: "Café da manhã", horario: null, ativo: true },
  { chave: "lanche_manha", rotulo: "Temático 11h", horario: "11:00", ativo: true },
  { chave: "almoco", rotulo: "Almoço", horario: null, ativo: true },
  { chave: "lanche_tarde", rotulo: "Temático 17h", horario: "17:00", ativo: true },
  { chave: "jantar", rotulo: "Jantar", horario: null, ativo: true },
  { chave: "refeitorio", rotulo: "Refeitório diurno", horario: null, ativo: true },
  { chave: "refeitorio_noite", rotulo: "Refeitório noturno", horario: null, ativo: true },
  { chave: "evento", rotulo: "Eventos", horario: null, ativo: true },
];

const corpo = z.object({
  servicos: z.array(z.object({
    chave: z.enum(SERVICOS),
    rotulo: z.string().trim().min(1).max(80),
    horario: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
    ativo: z.boolean(),
  })).min(1).max(8),
}).strict();

function normalizar(salvo: unknown) {
  const lista = Array.isArray(salvo) ? salvo : [];
  const porChave = new Map<string, { rotulo?: unknown; horario?: unknown; ativo?: unknown }>();
  for (const item of lista) {
    if (item && typeof item === "object" && "chave" in item) {
      porChave.set(String((item as { chave: unknown }).chave), item as { rotulo?: unknown; horario?: unknown; ativo?: unknown });
    }
  }
  return PADRAO.map((padrao) => {
    const item = porChave.get(padrao.chave);
    return {
      chave: padrao.chave,
      rotulo: typeof item?.rotulo === "string" && item.rotulo.trim() ? item.rotulo.trim() : padrao.rotulo,
      horario: typeof item?.horario === "string" ? item.horario : padrao.horario,
      ativo: typeof item?.ativo === "boolean" ? item.ativo : padrao.ativo,
    };
  });
}

router.get("/tenants/:tenantId/ab/servicos-refeicao", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const servicos = await withTenantTx(tenantId, async (tx) => {
      const [linha] = await tx.select().from(abParametrosTable)
        .where(and(
          eq(abParametrosTable.tenantId, tenantId),
          eq(abParametrosTable.escopo, "tenant"),
          eq(abParametrosTable.chave, CHAVE),
        )).limit(1);
      return normalizar(linha?.valor);
    });
    return res.json({ servicos });
  } catch (erro) {
    console.error("[ab-servicos-refeicao] get", erro);
    return res.status(500).json({ error: "Não foi possível carregar os serviços" });
  }
});

router.put("/tenants/:tenantId/ab/servicos-refeicao", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpo.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Serviços inválidos", fields: camposInvalidos(entrada.error) });
  if (new Set(entrada.data.servicos.map((item) => item.chave)).size !== entrada.data.servicos.length) {
    return res.status(422).json({ error: "Serviço repetido" });
  }
  if (!entrada.data.servicos.some((item) => item.ativo)) {
    return res.status(422).json({ error: "Mantenha ao menos um serviço ativo" });
  }
  try {
    const servicos = await withTenantTx(tenantId, async (tx) => {
      const [existente] = await tx.select().from(abParametrosTable)
        .where(and(
          eq(abParametrosTable.tenantId, tenantId),
          eq(abParametrosTable.escopo, "tenant"),
          eq(abParametrosTable.chave, CHAVE),
        )).limit(1);
      const valor = normalizar(entrada.data.servicos);
      if (existente) {
        await tx.update(abParametrosTable)
          .set({ valor, updatedBy: req.user?.sub ?? null, updatedAt: new Date() })
          .where(eq(abParametrosTable.id, existente.id));
      } else {
        await tx.insert(abParametrosTable).values({
          tenantId,
          escopo: "tenant",
          servico: null,
          chave: CHAVE,
          valor,
          createdBy: req.user?.sub ?? null,
          updatedBy: req.user?.sub ?? null,
        });
      }
      return valor;
    });
    return res.json({ servicos });
  } catch (erro) {
    console.error("[ab-servicos-refeicao] put", erro);
    return res.status(500).json({ error: "Não foi possível salvar os serviços" });
  }
});

export default router;
