import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import pdfParse from "pdf-parse";
import { lerDocumento } from "../lib/escala-pdf.js";
import { Router, type IRouter } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod/v4";
import { hotelEscalaConfigTable, hotelEscalaVersoesTable } from "@workspace/db";
import { camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { problemasEscala } from "../lib/escala-regras.js";
import { proximoStatus } from "../lib/escala-aprovacao.js";

const router: IRouter = Router();

function allowed(req: Express.Request, tenantId: string, write = false) {
  const u = req.user;
  return !!(
    u?.sub &&
    u.tenantId === tenantId &&
    u.actorType !== "ai" &&
    u.actorType !== "system" &&
    (!write || u.platformRole === "tenant_admin" || u.role === "admin" || u.userFunction === "administrador")
  );
}

const stateSchema = z.object({
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cost: z.number().finite().min(0).max(1000000).default(120),
  staff: z.array(z.record(z.string(), z.unknown())).max(500),
  days: z.array(z.record(z.string(), z.unknown())).length(35),
  offPairs: z.array(z.array(z.string()).length(2)).max(1000).optional(),
  criticalPairs: z.array(z.array(z.string())).max(100).optional().default([]),
  rates: z.record(z.string(), z.number()).optional(),
  holidays: z.record(z.string(), z.boolean()).optional(),
  extraPeople: z.array(z.record(z.string(), z.unknown())).max(500).optional(),
}).passthrough();

const bodySchema = z.object({
  nome: z.string().trim().min(1).max(120).optional(),
  state: stateSchema,
  salvarRascunho: z.boolean().optional(),
  versaoBase: z.number().int().nonnegative().optional(),
}).strict();

function serializar(state: unknown): string {
  return JSON.stringify(state ?? {});
}

router.get("/tenants/:tenantId/hotelaria/escalas", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!allowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const config = await withTenantTx(tenantId, async (tx) => {
      const [row] = await tx.select().from(hotelEscalaConfigTable).where(eq(hotelEscalaConfigTable.tenantId, tenantId));
      return row ?? null;
    });
    return res.json({ config });
  } catch (erro) {
    console.error("[hotel-escalas] get", erro);
    return res.status(500).json({ error: "Não foi possível carregar a escala" });
  }
});

router.put("/tenants/:tenantId/hotelaria/escalas", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!allowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Escala inválida", fields: camposInvalidos(parsed.error) });
  // Qualquer edição/salvamento invalida a aprovação anterior.
  const estado = { ...parsed.data.state, approval: { status: "rascunho" } };
  const pendencias = problemasEscala(estado);
  if (pendencias.length > 0 && !parsed.data.salvarRascunho) {
    return res.status(422).json({
      error: `Escala não cumpre as regras: ${pendencias.slice(0, 4).join(" · ")}${pendencias.length > 4 ? ` · +${pendencias.length - 4}` : ""}`,
      pendencias,
    });
  }
  if (serializar(estado).length > 2_000_000) return res.status(413).json({ error: "Escala muito grande" });

  try {
    const salvo = await withTenantTx(tenantId, async (tx) => {
      const [existente] = await tx.select().from(hotelEscalaConfigTable).where(eq(hotelEscalaConfigTable.tenantId, tenantId)).for("update");
      if (parsed.data.versaoBase !== undefined && parsed.data.versaoBase !== (existente?.version ?? 0)) return null;
      const now = new Date();
      let config;
      if (existente) {
        const [atualizado] = await tx.update(hotelEscalaConfigTable).set({
          nome: parsed.data.nome ?? existente.nome,
          state: estado as Record<string, unknown>,
          version: existente.version + 1,
          updatedBy: req.user?.sub ?? null,
          updatedAt: now,
        }).where(eq(hotelEscalaConfigTable.id, existente.id)).returning();
        config = atualizado;
      } else {
        const [criado] = await tx.insert(hotelEscalaConfigTable).values({
          tenantId,
          nome: parsed.data.nome ?? "Escala A&B",
          state: estado as Record<string, unknown>,
          version: 1,
          updatedBy: req.user?.sub ?? null,
        }).returning();
        config = criado;
      }
      if (!config) throw new Error("Falha ao salvar configuração");
      await tx.insert(hotelEscalaVersoesTable).values({
        tenantId,
        configId: config.id,
        version: config.version,
        state: estado as Record<string, unknown>,
        savedBy: req.user?.sub ?? null,
      });
      return config;
    });
    if (!salvo) return res.status(409).json({ error: "Outra versão já foi salva. Faça Backup das suas edições antes de recarregar." });
    return res.json({ config: salvo, pendencias });
  } catch (erro) {
    console.error("[hotel-escalas] put", erro);
    return res.status(500).json({ error: "Não foi possível salvar a escala" });
  }
});

const aprovacaoBodySchema = z.object({
  versaoBase: z.number().int().nonnegative().optional(),
  acao: z.enum(["aprovar", "publicar", "reabrir"]),
  observacao: z.string().trim().max(500).optional(),
}).strict();

router.post("/tenants/:tenantId/hotelaria/escalas/aprovacao", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!allowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = aprovacaoBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Ação inválida", fields: camposInvalidos(parsed.error) });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [config] = await tx.select().from(hotelEscalaConfigTable).where(eq(hotelEscalaConfigTable.tenantId, tenantId)).for("update");
      if (!config) return { erro: "sem-config" as const };
      if (parsed.data.versaoBase !== undefined && config.version !== parsed.data.versaoBase) return { erro: "A versão mudou. Recarregue antes de continuar." as const };
      const estado = { ...(config.state as Record<string, unknown>) };
      const atual = (estado.approval as { status?: string } | undefined)?.status ?? "rascunho";
      if (parsed.data.acao !== "reabrir") {
        const pendencias = problemasEscala(estado);
        if (pendencias.length > 0) return { erro: "pendencias" as const, pendencias };
      }
      const transicao = proximoStatus(atual, parsed.data.acao);
      if (!transicao.status) return { erro: transicao.erro ?? "Transição inválida" };
      const by = (req.user as { email?: string } | undefined)?.email ?? req.user?.sub ?? null;
      const approval = {
        status: transicao.status,
        ...(by ? { by } : {}),
        at: new Date().toISOString(),
        ...(parsed.data.observacao ? { note: parsed.data.observacao } : {}),
      };
      const novo = { ...estado, approval };
      const [atualizada] = await tx.update(hotelEscalaConfigTable).set({
        state: novo,
        version: config.version + 1,
        updatedBy: req.user?.sub ?? null,
        updatedAt: new Date(),
      }).where(eq(hotelEscalaConfigTable.id, config.id)).returning();
      if (atualizada) {
        await tx.insert(hotelEscalaVersoesTable).values({
          tenantId,
          configId: atualizada.id,
          version: atualizada.version,
          state: novo,
          savedBy: `aprovacao:${transicao.status}:${by ?? ""}`,
        });
      }
      return { config: atualizada };
    });
    if ("erro" in resultado) {
      if (resultado.erro === "sem-config") return res.status(404).json({ error: "Escala não encontrada" });
      if (resultado.erro === "pendencias") return res.status(422).json({ error: "Escala não cumpre as regras", pendencias: resultado.pendencias });
      return res.status(409).json({ error: resultado.erro });
    }
    return res.json({ config: resultado.config });
  } catch (erro) {
    console.error("[hotel-escalas] aprovacao", erro);
    return res.status(500).json({ error: "Não foi possível alterar a aprovação" });
  }
});

router.get("/tenants/:tenantId/hotelaria/escalas/historico", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!allowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const limite = Number(req.query.limite ?? 20);
  if (!Number.isInteger(limite) || limite < 1 || limite > 100) return res.status(422).json({ error: "Limite inválido" });
  try {
    const versoes = await withTenantTx(tenantId, async (tx) => tx
      .select({
        id: hotelEscalaVersoesTable.id,
        version: hotelEscalaVersoesTable.version,
        savedBy: hotelEscalaVersoesTable.savedBy,
        createdAt: hotelEscalaVersoesTable.createdAt,
        colaboradores: sql<number>`jsonb_array_length((${hotelEscalaVersoesTable.state}->'staff')::jsonb)`.as("colaboradores"),
        inicio: sql<string | null>`${hotelEscalaVersoesTable.state}->>'start'`.as("inicio"),
      })
      .from(hotelEscalaVersoesTable)
      .where(eq(hotelEscalaVersoesTable.tenantId, tenantId))
      .orderBy(desc(hotelEscalaVersoesTable.createdAt))
      .limit(limite));
    return res.json({ versoes });
  } catch (erro) {
    console.error("[hotel-escalas] historico", erro);
    return res.status(500).json({ error: "Não foi possível carregar o histórico" });
  }
});

router.get("/tenants/:tenantId/hotelaria/escalas/historico/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!allowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Versão inválida" });
  try {
    const [versao] = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(hotelEscalaVersoesTable)
      .where(and(eq(hotelEscalaVersoesTable.tenantId, tenantId), eq(hotelEscalaVersoesTable.id, String(req.params.id)))));
    return versao ? res.json({ versao }) : res.status(404).json({ error: "Versão não encontrada" });
  } catch (erro) {
    console.error("[hotel-escalas] versao", erro);
    return res.status(500).json({ error: "Não foi possível carregar a versão" });
  }
});

router.post("/tenants/:tenantId/hotelaria/escalas/historico/:id/restaurar", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!allowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Versão inválida" });
  try {
    const restaurado = await withTenantTx(tenantId, async (tx) => {
      const [versao] = await tx.select().from(hotelEscalaVersoesTable).where(and(
        eq(hotelEscalaVersoesTable.tenantId, tenantId),
        eq(hotelEscalaVersoesTable.id, String(req.params.id)),
      ));
      if (!versao) return null;
      const [existente] = await tx.select().from(hotelEscalaConfigTable).where(eq(hotelEscalaConfigTable.tenantId, tenantId));
      if (!existente) return null;
      const estadoRestaurado = { ...(versao.state as Record<string, unknown>), approval: { status: "rascunho" } };
      const [config] = await tx.update(hotelEscalaConfigTable).set({
        state: estadoRestaurado,
        version: existente.version + 1,
        updatedBy: req.user?.sub ?? null,
        updatedAt: new Date(),
      }).where(eq(hotelEscalaConfigTable.id, existente.id)).returning();
      if (config) {
        await tx.insert(hotelEscalaVersoesTable).values({
          tenantId,
          configId: config.id,
          version: config.version,
          state: estadoRestaurado,
          savedBy: req.user?.sub ?? null,
        });
      }
      return config;
    });
    return restaurado ? res.json({ config: restaurado }) : res.status(404).json({ error: "Versão não encontrada" });
  } catch (erro) {
    console.error("[hotel-escalas] restaurar", erro);
    return res.status(500).json({ error: "Não foi possível restaurar a versão" });
  }
});

router.post("/tenants/:tenantId/hotelaria/escalas/ler-pdf", async (req,res) => {
  if (!allowed(req,String(req.params.tenantId),true)) return res.status(403).json({error:"Sem permissão para importar."});
  const raw=req.body?.base64;
  if (typeof raw!=="string" || raw.length>2800000 || !raw.startsWith("JVBERi0")) return res.status(422).json({error:"Selecione um PDF de até 2 MB."});
  try {
    let grade: ReturnType<typeof lerDocumento> | undefined;
    const doc=await pdfParse(Buffer.from(raw,"base64"),{max:1,pagerender:async (page: any)=>{
      const content=await page.getTextContent({ normalizeWhitespace:true });
      grade=lerDocumento(content.items);
      return "";
    }});
    if(doc.numpages!==1 || !grade) return res.status(422).json({error:"Use uma página com texto, setor e datas. Envie a grade de folgas ou os horários de ponto com entrada, intervalo, retorno e saída."});
    return res.json(grade);
  } catch {
    return res.status(422).json({error:"Não foi possível conferir a grade. Use o PDF original com texto, horários, datas e total de folgas."});
  }
});

export default router;
