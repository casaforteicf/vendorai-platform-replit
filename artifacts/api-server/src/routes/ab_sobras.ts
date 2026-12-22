import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, sql, desc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod/v4";
import { AB_MOTIVOS_SOBRA, abSobrasTable, insertAbSobraSchema } from "@workspace/db";
import {
  abAllowed, tenantEscritaAb,
  camposInvalidos,
  isForeignKeyViolation,
  withTenantTx,
} from "../lib/ab/escopo.js";

const router: IRouter = Router();

/**
 * A&B — sobras e desperdício (AB-03 / FASE 1).
 *
 * `tenant_id` vem do JWT; o corpo nunca o informa. `registrado_por` também é
 * forçado para o usuário do token — aceitar do corpo deixaria alguém registrar
 * sobra no nome de outra pessoa.
 */
const gruposRetorno = ["Proteínas", "Acompanhamentos", "Saladas", "Pratos dos hóspedes"];
router.post("/tenants/:tenantId/ab/sobras/fechamento", async (req,res)=>{
  const tenantId = tenantEscritaAb(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const entrada=z.object({
    data:z.iso.date(),
    servico:z.enum(["cafe_manha","lanche_manha","almoco","lanche_tarde","jantar","refeitorio","refeitorio_noite","evento","outro"]),
    gramas:z.array(z.number().int().min(0).max(99999999)).length(4).refine(v=>v.some(n=>n>0)),
  }).strict().safeParse(req.body);
  if(!entrada.success) return res.status(422).json({error:"Confira os quatro pesos."});
  const {data,servico,gramas}=entrada.data;
  const observacao="Pesagem consolidada por serviço";
  try{
    const ok=await withTenantTx(tenantId,async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'pesagem:'+tenantId+':'+data+':'+servico},0))`);
      const [existe]=await tx.select({id:abSobrasTable.id}).from(abSobrasTable).where(and(
        eq(abSobrasTable.tenantId,tenantId),eq(abSobrasTable.data,data),eq(abSobrasTable.servico,servico),
        eq(abSobrasTable.observacao,observacao))).limit(1);
      if(existe)return false;
      await tx.insert(abSobrasTable).values(gramas.flatMap((g,i)=>g?[{
        tenantId,data,servico,observacao,registradoPor:req.user?.sub??null,
        insumoNome:i===3?gruposRetorno[i]!: "Buffet · "+gruposRetorno[i],
        motivo:"sobra_buffet",classificacao:i===3?"resto_prato":"sobra_buffet_exposto",
        secao:["proteinas","acompanhamentos","saladas","pratos"][i]!,pesoKg:(g/1000).toFixed(3),
      }]:[]));
      return true;
    });
    return ok?res.status(201).json({ok}):res.status(409).json({error:"Já há um fechamento para esta data e serviço."});
  }catch{return res.status(500).json({error:"Não foi possível gravar o fechamento."});}
});

const corpoSobra = insertAbSobraSchema.omit({ registradoPor: true });

const filtros = z.object({
  dataInicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dataFim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  insumoId: z.string().uuid().optional(),
  matrizItemId: z.string().uuid().optional(),
  motivo: z.enum(AB_MOTIVOS_SOBRA).optional(),
  limite: z.coerce.number().int().min(1).max(500).default(200),
});

function arredondar(n: number): number {
  return Math.round(n * 1000) / 1000;
}

// ── POST /tenants/:tenantId/ab/sobras ────────────────────────────────────────
router.post("/tenants/:tenantId/ab/sobras", async (req, res) => {
  const t = resolveRouteTenant(req);
  if (!t) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, t, true)) return res.status(403).json({ error: "Forbidden" });

  const parsed = corpoSobra.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(422)
      .json({ error: "Sobra inválida", fields: camposInvalidos(parsed.error) });
  }

  try {
    const linha = await withTenantTx(t, async (tx) => {
      const [criada] = await tx
        .insert(abSobrasTable)
        .values({
          tenantId: t,
          data: parsed.data.data,
          insumoId: parsed.data.insumoId ?? null,
          insumoNome: parsed.data.insumoNome,
          pesoKg: parsed.data.pesoKg,
          motivo: parsed.data.motivo,
          // Vínculo com o PRATO do modelo: é o que permite atribuir a sobra ao
          // item certo (arroz branco ≠ risoto) e ajustar o percentual dele.
          matrizId: parsed.data.matrizId ?? null,
          matrizItemId: parsed.data.matrizItemId ?? null,
          secao: parsed.data.secao ?? null,
          posicao: parsed.data.posicao ?? null,
          fotoUrl: parsed.data.fotoUrl ?? null,
          observacao: parsed.data.observacao ?? null,
          registradoPor: req.user?.sub ?? null,
        })
        .returning();
      return criada;
    });
    return res.status(201).json(linha);
  } catch (e) {
    if (isForeignKeyViolation(e)) {
      return res.status(422).json({ error: "Insumo não pertence a este hotel" });
    }
    console.error("[ab-sobras] create", e);
    return res.status(500).json({ error: "Could not create sobra" });
  }
});

// ── GET /tenants/:tenantId/ab/sobras ────────────────────────────────────────
router.get("/tenants/:tenantId/ab/sobras", async (req, res) => {
  const t = resolveRouteTenant(req);
  if (!t) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, t)) return res.status(403).json({ error: "Forbidden" });

  const parsed = filtros.safeParse(req.query);
  if (!parsed.success) {
    return res
      .status(422)
      .json({ error: "Filtros inválidos", fields: camposInvalidos(parsed.error) });
  }
  const f = parsed.data;
  if (f.dataInicio && f.dataFim && f.dataFim < f.dataInicio) {
    return res.status(422).json({ error: "dataFim não pode ser anterior a dataInicio" });
  }

  const condicoes = [eq(abSobrasTable.tenantId, t)];
  if (f.dataInicio) condicoes.push(gte(abSobrasTable.data, f.dataInicio));
  if (f.dataFim) condicoes.push(lte(abSobrasTable.data, f.dataFim));
  if (f.insumoId) condicoes.push(eq(abSobrasTable.insumoId, f.insumoId));
  if (f.matrizItemId) condicoes.push(eq(abSobrasTable.matrizItemId, f.matrizItemId));
  if (f.motivo) condicoes.push(eq(abSobrasTable.motivo, f.motivo));

  try {
    const linhas = await withTenantTx(t, async (tx) =>
      tx
        .select()
        .from(abSobrasTable)
        .where(and(...condicoes))
        .orderBy(desc(abSobrasTable.data), desc(abSobrasTable.createdAt))
        .limit(f.limite),
    );

    // O resumo evita uma segunda chamada só para o total na tela.
    const totalKg = arredondar(linhas.reduce((soma, l) => soma + Number(l.pesoKg), 0));
    const porMotivo = linhas.reduce<Record<string, number>>((acc, l) => {
      acc[l.motivo] = arredondar((acc[l.motivo] ?? 0) + Number(l.pesoKg));
      return acc;
    }, {});

    return res.json({
      sobras: linhas,
      resumo: { totalRegistros: linhas.length, totalKg, porMotivo },
    });
  } catch (e) {
    console.error("[ab-sobras] list", e);
    return res.status(500).json({ error: "Could not list sobras" });
  }
});

export default router;

