import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { conferirCobertura, CompraRepetida } from "../lib/ab/ordem-unica.js";
import { Resend } from "resend";
import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, sql, ne, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abCotacaoFornecedorItensTable,
  abCotacaoFornecedoresTable,
  abCotacaoItensTable,
  abCotacoesTable,
  abOrdemCompraItensTable,
  abOrdensCompraTable,
  fornecedoresTable,
  insumosTable,
} from "@workspace/db";
import { abAllowed, tenantEscritaAb, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";

const router: IRouter = Router();
const dataISO = z.iso.date();

async function detalhe(tx: any, tenantId: string, id: string) {
  const [cotacao] = await tx.select().from(abCotacoesTable).where(and(
    eq(abCotacoesTable.tenantId, tenantId), eq(abCotacoesTable.id, id),
  ));
  if (!cotacao) return null;
  const itens = await tx.select().from(abCotacaoItensTable).where(and(
    eq(abCotacaoItensTable.tenantId, tenantId), eq(abCotacaoItensTable.cotacaoId, id),
  )).orderBy(asc(abCotacaoItensTable.ordem));
  const fornecedores = await tx.select({
    id: abCotacaoFornecedoresTable.id,
    fornecedorId: abCotacaoFornecedoresTable.fornecedorId,
    nome: fornecedoresTable.nome,
    status: abCotacaoFornecedoresTable.status,
    valorTotal: abCotacaoFornecedoresTable.valorTotal,
    prazoEntregaDias: abCotacaoFornecedoresTable.prazoEntregaDias,
    condicoesPagamento: abCotacaoFornecedoresTable.condicoesPagamento,
    observacao: abCotacaoFornecedoresTable.observacao,
  }).from(abCotacaoFornecedoresTable).leftJoin(
    fornecedoresTable,
    and(eq(fornecedoresTable.tenantId, abCotacaoFornecedoresTable.tenantId), eq(fornecedoresTable.id, abCotacaoFornecedoresTable.fornecedorId)),
  ).where(and(
    eq(abCotacaoFornecedoresTable.tenantId, tenantId), eq(abCotacaoFornecedoresTable.cotacaoId, id),
  )).orderBy(asc(fornecedoresTable.nome));
  return { ...cotacao, itens, fornecedores };
}

router.get("/tenants/:tenantId/ab/cotacoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const cotacoes = await withTenantTx(tenantId, (tx) => tx.select().from(abCotacoesTable)
      .where(eq(abCotacoesTable.tenantId, tenantId))
      .orderBy(desc(abCotacoesTable.dataInicio), desc(abCotacoesTable.createdAt)));
    return res.json({ cotacoes });
  } catch (erro) {
    console.error("[ab-cotacoes] list", erro);
    return res.status(500).json({ error: "Não foi possível listar as cotações" });
  }
});

router.get("/tenants/:tenantId/ab/cotacoes/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Cotação inválida" });
  try {
    const cotacao = await withTenantTx(tenantId, (tx) => detalhe(tx, tenantId, String(req.params.id)));
    return cotacao ? res.json(cotacao) : res.status(404).json({ error: "Cotação não encontrada" });
  } catch (erro) {
    console.error("[ab-cotacoes] get", erro);
    return res.status(500).json({ error: "Não foi possível carregar a cotação" });
  }
});

router.post("/tenants/:tenantId/ab/cotacoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    dataInicio: dataISO,
    dataFim: dataISO,
    observacao: z.string().trim().max(1000).nullable().optional(),
    itens: z.array(z.object({
      insumoId: z.string().uuid(),
      quantidade: z.number().finite().positive(),
    })).min(1).max(200),
    fornecedorIds: z.array(z.string().uuid()).min(1).max(100),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Cotação inválida", fields: camposInvalidos(entrada.error) });
  try {
    const cotacao = await withTenantTx(tenantId, async (tx) => {
      const pedido=entrada.data;
      if(pedido.dataFim<pedido.dataInicio)return {erro:"Confira o período"};
      const assinatura=createHash("sha256").update(JSON.stringify([
        pedido.dataInicio,pedido.dataFim,pedido.itens.map(i=>i.insumoId+"="+i.quantidade).sort(),[...pedido.fornecedorIds].sort()
      ])).digest("hex");
      const marca="AB-"+assinatura;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId+marca},0))`);
      const [anterior]=await tx.select().from(abCotacoesTable).where(and(eq(abCotacoesTable.tenantId,tenantId),
        ne(abCotacoesTable.status,"cancelada"),sql`left(${abCotacoesTable.observacao},67)=${marca}`)).limit(1);
      if(anterior)return detalhe(tx,tenantId,anterior.id);
      const insumoIds = [...new Set(entrada.data.itens.map((item) => item.insumoId))];
      if(insumoIds.length!==pedido.itens.length)return {erro:"Insumo repetido na cotação"};
      const insumos = await tx.select().from(insumosTable).where(and(
        eq(insumosTable.tenantId, tenantId), inArray(insumosTable.id, insumoIds),
      ));
      if (insumos.length !== insumoIds.length) return { erro: "Insumo não encontrado" };
      const fornecedores = await tx.select().from(fornecedoresTable).where(and(
        eq(fornecedoresTable.tenantId, tenantId), eq(fornecedoresTable.ativo, true), inArray(fornecedoresTable.id, entrada.data.fornecedorIds),
      ));
      if (fornecedores.length !== entrada.data.fornecedorIds.length) return { erro: "Fornecedor não encontrado ou inativo" };
      const nomes = new Map(insumos.map((item: any) => [item.id, item]));
      const [criada] = await tx.insert(abCotacoesTable).values({
        tenantId,
        origem: "planejamento",
        dataInicio: entrada.data.dataInicio,
        dataFim: entrada.data.dataFim,
        status: "aberta",
        observacao: marca+" "+(entrada.data.observacao??""),
        createdBy: req.user?.sub ?? null,
      }).returning();
      await tx.insert(abCotacaoItensTable).values(entrada.data.itens.map((item, ordem) => ({
        tenantId,
        cotacaoId: criada!.id,
        insumoId: item.insumoId,
        insumoNome: nomes.get(item.insumoId)!.nome,
        quantidade: String(item.quantidade),
        unidade: nomes.get(item.insumoId)!.unidade,
        ordem,
      })));
      await tx.insert(abCotacaoFornecedoresTable).values(entrada.data.fornecedorIds.map((fornecedorId) => ({
        tenantId,
        cotacaoId: criada!.id,
        fornecedorId,
        status: "convidado",
      })));
      return detalhe(tx, tenantId, criada!.id);
    });
    if (cotacao && "erro" in cotacao) return res.status(422).json({ error: cotacao.erro });
    return res.status(201).json(cotacao);
  } catch (erro) {
    console.error("[ab-cotacoes] create", erro);
    return res.status(500).json({ error: "Não foi possível criar a cotação" });
  }
});

router.post("/tenants/:tenantId/ab/cotacoes/:id/resposta", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Cotação inválida" });
  const entrada = z.object({
    fornecedorId: z.string().uuid(),
    valorTotal: z.number().finite().positive(),
    prazoEntregaDias: z.number().int().min(0).max(365),
    condicoesPagamento: z.string().trim().max(500).nullable().optional(),
    observacao: z.string().trim().max(2000).nullable().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Resposta inválida", fields: camposInvalidos(entrada.error) });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [cotacao] = await tx.select().from(abCotacoesTable).where(and(
        eq(abCotacoesTable.tenantId, tenantId), eq(abCotacoesTable.id, String(req.params.id)),
      )).for("update");
      if (!cotacao) return { tipo: "nao_encontrada" as const };
      if (cotacao.status === "adjudicada" || cotacao.status === "cancelada") return { tipo: "fechada" as const };
      const atualizados = await tx.update(abCotacaoFornecedoresTable).set({
        status: "respondido",
        valorTotal: String(entrada.data.valorTotal),
        prazoEntregaDias: entrada.data.prazoEntregaDias,
        condicoesPagamento: entrada.data.condicoesPagamento ?? null,
        observacao: entrada.data.observacao ?? null,
        respondidoEm: new Date(),
      }).where(and(
        eq(abCotacaoFornecedoresTable.tenantId, tenantId),
        eq(abCotacaoFornecedoresTable.cotacaoId, cotacao.id),
        eq(abCotacaoFornecedoresTable.fornecedorId, entrada.data.fornecedorId),
      )).returning({ id: abCotacaoFornecedoresTable.id });
      if (atualizados.length === 0) return { tipo: "fornecedor" as const };
      await tx.update(abCotacoesTable).set({ status: "respondida", updatedAt: new Date() }).where(eq(abCotacoesTable.id, cotacao.id));
      return { tipo: "ok" as const, cotacao: await detalhe(tx, tenantId, cotacao.id) };
    });
    if (resultado.tipo === "nao_encontrada") return res.status(404).json({ error: "Cotação não encontrada" });
    if (resultado.tipo === "fechada") return res.status(409).json({ error: "Cotação já fechada" });
    if (resultado.tipo === "fornecedor") return res.status(422).json({ error: "Fornecedor não convidado" });
    return res.json(resultado.cotacao);
  } catch (erro) {
    console.error("[ab-cotacoes] resposta", erro);
    return res.status(500).json({ error: "Não foi possível registrar a resposta" });
  }
});

router.post("/tenants/:tenantId/ab/cotacoes/:id/selecionar", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Cotação inválida" });
  const entrada = z.object({ fornecedorId: z.string().uuid() }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Fornecedor inválido" });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [cotacao] = await tx.select().from(abCotacoesTable).where(and(
        eq(abCotacoesTable.tenantId, tenantId), eq(abCotacoesTable.id, String(req.params.id)),
      )).for("update");
      if (!cotacao) return { tipo: "nao_encontrada" as const };
      if (cotacao.status === "adjudicada" || cotacao.status === "cancelada") return { tipo: "fechada" as const };
      const [escolhido] = await tx.select().from(abCotacaoFornecedoresTable).where(and(
        eq(abCotacaoFornecedoresTable.tenantId, tenantId),
        eq(abCotacaoFornecedoresTable.cotacaoId, cotacao.id),
        eq(abCotacaoFornecedoresTable.fornecedorId, entrada.data.fornecedorId),
        eq(abCotacaoFornecedoresTable.status, "respondido"),
      ));
      if (!escolhido) return { tipo: "sem_resposta" as const };
      const [fornecedor] = await tx.select().from(fornecedoresTable).where(and(
        eq(fornecedoresTable.tenantId, tenantId), eq(fornecedoresTable.id, entrada.data.fornecedorId),
      ));
      const itens = await tx.select().from(abCotacaoItensTable).where(and(
        eq(abCotacaoItensTable.tenantId, tenantId), eq(abCotacaoItensTable.cotacaoId, cotacao.id),
      )).orderBy(asc(abCotacaoItensTable.ordem));
      await conferirCobertura(tx,tenantId,cotacao.dataInicio,cotacao.dataFim,itens.map(i=>i.insumoId));
      await tx.update(abCotacaoFornecedoresTable).set({ status: "descartado" }).where(and(
        eq(abCotacaoFornecedoresTable.tenantId, tenantId),
        eq(abCotacaoFornecedoresTable.cotacaoId, cotacao.id),
      ));
      await tx.update(abCotacaoFornecedoresTable).set({ status: "selecionado" }).where(and(
        eq(abCotacaoFornecedoresTable.tenantId, tenantId),
        eq(abCotacaoFornecedoresTable.id, escolhido.id),
      ));
      await tx.update(abCotacoesTable).set({ status: "adjudicada", updatedAt: new Date() }).where(eq(abCotacoesTable.id, cotacao.id));
      const [ordem] = await tx.insert(abOrdensCompraTable).values({
        tenantId,
        coberturaInicio: cotacao.dataInicio,
        coberturaFim: cotacao.dataFim,
        status: "sugerida",
        fornecedor: fornecedor?.nome ?? null,
        fornecedorId: entrada.data.fornecedorId,
        cotacaoId: cotacao.id,
        dataEntregaPrevista: null,
        observacao: `Gerada da cotação ${cotacao.id}`,
      }).returning();
      await tx.insert(abOrdemCompraItensTable).values(itens.map((item, ordemItem) => ({
        tenantId,
        ordemId: ordem!.id,
        insumoId: item.insumoId,
        insumoNome: item.insumoNome,
        quantidade: item.quantidade,
        unidade: item.unidade,
        custoEstimado: null,
      })));
      return { tipo: "ok" as const, ordemId: ordem!.id, fornecedor: fornecedor?.nome ?? null };
    });
    if (resultado.tipo === "nao_encontrada") return res.status(404).json({ error: "Cotação não encontrada" });
    if (resultado.tipo === "fechada") return res.status(409).json({ error: "Cotação já adjudicada" });
    if (resultado.tipo === "sem_resposta") return res.status(409).json({ error: "Fornecedor ainda não respondeu" });
    return res.status(201).json(resultado);
  } catch (erro) {
    if(erro instanceof CompraRepetida)return res.status(409).json({error:erro.message});
    console.error("[ab-cotacoes] selecionar", erro);
    return res.status(500).json({ error: "Não foi possível gerar a ordem" });
  }
});


router.post("/tenants/:tenantId/ab/cotacoes/:id/resposta-itens", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Cotação inválida" });
  const entrada = z.object({
    fornecedorId: z.string().uuid(),
    itens: z.array(z.object({ itemId: z.string().uuid(), precoUnitario: z.number().finite().positive() })).min(1),
    prazoEntregaDias: z.number().int().min(0).max(365).optional(),
    condicoesPagamento: z.string().trim().max(500).nullable().optional(),
    observacao: z.string().trim().max(2000).nullable().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Resposta inválida", fields: camposInvalidos(entrada.error) });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [cotacao] = await tx.select().from(abCotacoesTable).where(and(
        eq(abCotacoesTable.tenantId, tenantId), eq(abCotacoesTable.id, String(req.params.id)),
      )).for("update");
      if (!cotacao) return { tipo: "nao_encontrada" as const };
      if (cotacao.status === "adjudicada" || cotacao.status === "cancelada") return { tipo: "fechada" as const };
      const [fornecedor] = await tx.select().from(abCotacaoFornecedoresTable).where(and(
        eq(abCotacaoFornecedoresTable.tenantId, tenantId),
        eq(abCotacaoFornecedoresTable.cotacaoId, cotacao.id),
        eq(abCotacaoFornecedoresTable.fornecedorId, entrada.data.fornecedorId),
      ));
      if (!fornecedor) return { tipo: "fornecedor" as const };
      const itens = await tx.select().from(abCotacaoItensTable).where(and(
        eq(abCotacaoItensTable.tenantId, tenantId), eq(abCotacaoItensTable.cotacaoId, cotacao.id),
      ));
      const porId = new Map(itens.map((item) => [item.id, item]));
      const unicos = new Set(entrada.data.itens.map((item) => item.itemId));
      if (unicos.size !== entrada.data.itens.length) return { tipo: "duplicado" as const };
      if (entrada.data.itens.some((item) => !porId.has(item.itemId))) return { tipo: "item" as const };
      await tx.delete(abCotacaoFornecedorItensTable).where(and(
        eq(abCotacaoFornecedorItensTable.tenantId, tenantId),
        eq(abCotacaoFornecedorItensTable.cotacaoId, cotacao.id),
        eq(abCotacaoFornecedorItensTable.fornecedorId, entrada.data.fornecedorId),
      ));
      let total = 0;
      for (const preco of entrada.data.itens) {
        const item = porId.get(preco.itemId)!;
        const quantidade = Number(item.quantidade);
        const valor = Number((quantidade * preco.precoUnitario).toFixed(2));
        total += valor;
        await tx.insert(abCotacaoFornecedorItensTable).values({
          tenantId,
          cotacaoId: cotacao.id,
          fornecedorId: entrada.data.fornecedorId,
          itemId: item.id,
          precoUnitario: String(preco.precoUnitario),
          quantidade: item.quantidade,
          total: valor.toFixed(2),
        });
      }
      await tx.update(abCotacaoFornecedoresTable).set({
        status: "respondido",
        valorTotal: total.toFixed(2),
        prazoEntregaDias: entrada.data.prazoEntregaDias ?? null,
        condicoesPagamento: entrada.data.condicoesPagamento ?? null,
        observacao: entrada.data.observacao ?? null,
        respondidoEm: new Date(),
      }).where(and(
        eq(abCotacaoFornecedoresTable.tenantId, tenantId),
        eq(abCotacaoFornecedoresTable.id, fornecedor.id),
      ));
      await tx.update(abCotacoesTable).set({ status: "respondida", updatedAt: new Date() }).where(eq(abCotacoesTable.id, cotacao.id));
      return { tipo: "ok" as const, total };
    });
    if (resultado.tipo === "nao_encontrada") return res.status(404).json({ error: "Cotação não encontrada" });
    if (resultado.tipo === "fechada") return res.status(409).json({ error: "Cotação já fechada" });
    if (resultado.tipo === "fornecedor") return res.status(422).json({ error: "Fornecedor não convidado" });
    if (resultado.tipo === "duplicado") return res.status(422).json({ error: "Item repetido na resposta" });
    if (resultado.tipo === "item") return res.status(422).json({ error: "Item não pertence à cotação" });
    return res.json({ ok: true, total: resultado.total });
  } catch (erro) {
    console.error("[ab-cotacoes] resposta-itens", erro);
    return res.status(500).json({ error: "Não foi possível registrar os preços" });
  }
});

router.get("/tenants/:tenantId/ab/cotacoes/:id/comparativo", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Cotação inválida" });
  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const [cotacao] = await tx.select().from(abCotacoesTable).where(and(
        eq(abCotacoesTable.tenantId, tenantId), eq(abCotacoesTable.id, String(req.params.id)),
      ));
      if (!cotacao) return null;
      const itens = await tx.select().from(abCotacaoItensTable).where(and(
        eq(abCotacaoItensTable.tenantId, tenantId), eq(abCotacaoItensTable.cotacaoId, cotacao.id),
      )).orderBy(asc(abCotacaoItensTable.ordem));
      const fornecedores = await tx.select({
        id: abCotacaoFornecedoresTable.id,
        fornecedorId: abCotacaoFornecedoresTable.fornecedorId,
        nome: fornecedoresTable.nome,
        status: abCotacaoFornecedoresTable.status,
        valorTotal: abCotacaoFornecedoresTable.valorTotal,
        prazoEntregaDias: abCotacaoFornecedoresTable.prazoEntregaDias,
      }).from(abCotacaoFornecedoresTable).leftJoin(
        fornecedoresTable,
        and(eq(fornecedoresTable.tenantId, abCotacaoFornecedoresTable.tenantId), eq(fornecedoresTable.id, abCotacaoFornecedoresTable.fornecedorId)),
      ).where(and(
        eq(abCotacaoFornecedoresTable.tenantId, tenantId),
        eq(abCotacaoFornecedoresTable.cotacaoId, cotacao.id),
      )).orderBy(asc(fornecedoresTable.nome));
      const precos = await tx.select().from(abCotacaoFornecedorItensTable).where(and(
        eq(abCotacaoFornecedorItensTable.tenantId, tenantId),
        eq(abCotacaoFornecedorItensTable.cotacaoId, cotacao.id),
      ));
      const comparativo = itens.map((item) => {
        const ofertas = fornecedores.flatMap((fornecedor) => {
          const preco = precos.find((linha) => linha.itemId === item.id && linha.fornecedorId === fornecedor.fornecedorId);
          return preco ? [{
            fornecedorId: fornecedor.fornecedorId,
            fornecedorNome: fornecedor.nome,
            precoUnitario: Number(preco.precoUnitario),
            total: Number(preco.total),
          }] : [];
        });
        const melhor = ofertas.length > 0 ? ofertas.reduce((a, b) => (b.precoUnitario < a.precoUnitario ? b : a)) : null;
        return {
          itemId: item.id,
          insumoNome: item.insumoNome,
          quantidade: Number(item.quantidade),
          unidade: item.unidade,
          ofertas,
          melhor,
        };
      });
      return { cotacao: { id: cotacao.id, status: cotacao.status, dataInicio: cotacao.dataInicio, dataFim: cotacao.dataFim }, fornecedores, itens: comparativo };
    });
    return dados ? res.json(dados) : res.status(404).json({ error: "Cotação não encontrada" });
  } catch (erro) {
    console.error("[ab-cotacoes] comparativo", erro);
    return res.status(500).json({ error: "Não foi possível montar o comparativo" });
  }
});

router.post("/tenants/:tenantId/ab/cotacoes/:id/adjudicar-itens", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Cotação inválida" });
  const entrada = z.object({
    itens: z.array(z.object({ itemId: z.string().uuid(), fornecedorId: z.string().uuid() })).min(1),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Adjudicação inválida", fields: camposInvalidos(entrada.error) });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [cotacao] = await tx.select().from(abCotacoesTable).where(and(
        eq(abCotacoesTable.tenantId, tenantId), eq(abCotacoesTable.id, String(req.params.id)),
      )).for("update");
      if (!cotacao) return { tipo: "nao_encontrada" as const };
      if (cotacao.status === "adjudicada" || cotacao.status === "cancelada") return { tipo: "fechada" as const };
      const itens = await tx.select().from(abCotacaoItensTable).where(and(
        eq(abCotacaoItensTable.tenantId, tenantId), eq(abCotacaoItensTable.cotacaoId, cotacao.id),
      ));
      const porId = new Map(itens.map((item) => [item.id, item]));
      const fornecedores = await tx.select().from(abCotacaoFornecedoresTable).where(and(
        eq(abCotacaoFornecedoresTable.tenantId, tenantId), eq(abCotacaoFornecedoresTable.cotacaoId, cotacao.id),
      ));
      const porFornecedor = new Map(fornecedores.map((fornecedor) => [fornecedor.fornecedorId, fornecedor]));
      const precos = await tx.select().from(abCotacaoFornecedorItensTable).where(and(
        eq(abCotacaoFornecedorItensTable.tenantId, tenantId), eq(abCotacaoFornecedorItensTable.cotacaoId, cotacao.id),
      ));
      for (const escolha of entrada.data.itens) {
        if (!porId.has(escolha.itemId)) return { tipo: "item" as const };
        if (!porFornecedor.has(escolha.fornecedorId)) return { tipo: "fornecedor" as const };
        if (!precos.some((preco) => preco.itemId === escolha.itemId && preco.fornecedorId === escolha.fornecedorId)) return { tipo: "sem_preco" as const };
      }
      if(new Set(entrada.data.itens.map(i=>i.itemId)).size!==entrada.data.itens.length)return {tipo:"item" as const};
      const grupos = new Map<string, string[]>();
      for (const escolha of entrada.data.itens) {
        grupos.set(escolha.fornecedorId, [...(grupos.get(escolha.fornecedorId) ?? []), escolha.itemId]);
      }
      await conferirCobertura(tx,tenantId,cotacao.dataInicio,cotacao.dataFim,entrada.data.itens.map(i=>porId.get(i.itemId)!.insumoId));
      const ordens: string[] = [];
      for (const [fornecedorId, itemIds] of grupos) {
        const fornecedor = porFornecedor.get(fornecedorId)!;
        const nomes = await tx.select({ nome: fornecedoresTable.nome }).from(fornecedoresTable).where(and(
          eq(fornecedoresTable.tenantId, tenantId), eq(fornecedoresTable.id, fornecedorId),
        ));
        const [ordem] = await tx.insert(abOrdensCompraTable).values({
          tenantId,
          coberturaInicio: cotacao.dataInicio,
          coberturaFim: cotacao.dataFim,
          status: "sugerida",
          fornecedor: nomes[0]?.nome ?? null,
          fornecedorId,
          cotacaoId: cotacao.id,
          observacao: `Adjudicada por item da cotação ${cotacao.id}`,
        }).returning();
        const linhas = itemIds.flatMap((itemId) => {
          const item = porId.get(itemId)!;
          const preco = precos.find((linha) => linha.itemId === itemId && linha.fornecedorId === fornecedorId)!;
          return [{
            tenantId,
            ordemId: ordem.id,
            insumoId: item.insumoId,
            insumoNome: item.insumoNome,
            quantidade: item.quantidade,
            unidade: item.unidade,
            custoEstimado: preco.precoUnitario,
          }];
        });
        await tx.insert(abOrdemCompraItensTable).values(linhas);
        ordens.push(ordem.id);
      }
      await tx.update(abCotacaoFornecedoresTable).set({ status: "descartado" }).where(and(
        eq(abCotacaoFornecedoresTable.tenantId, tenantId), eq(abCotacaoFornecedoresTable.cotacaoId, cotacao.id),
      ));
      for (const fornecedorId of grupos.keys()) {
        await tx.update(abCotacaoFornecedoresTable).set({ status: "selecionado" }).where(and(
          eq(abCotacaoFornecedoresTable.tenantId, tenantId),
          eq(abCotacaoFornecedoresTable.cotacaoId, cotacao.id),
          eq(abCotacaoFornecedoresTable.fornecedorId, fornecedorId),
        ));
      }
      await tx.update(abCotacoesTable).set({ status: "adjudicada", updatedAt: new Date() }).where(eq(abCotacoesTable.id, cotacao.id));
      return { tipo: "ok" as const, ordens };
    });
    if (resultado.tipo === "nao_encontrada") return res.status(404).json({ error: "Cotação não encontrada" });
    if (resultado.tipo === "fechada") return res.status(409).json({ error: "Cotação já adjudicada" });
    if (resultado.tipo === "item") return res.status(422).json({ error: "Item não pertence à cotação" });
    if (resultado.tipo === "fornecedor") return res.status(422).json({ error: "Fornecedor não convidado" });
    if (resultado.tipo === "sem_preco") return res.status(422).json({ error: "Fornecedor sem preço para o item" });
    return res.json({ ok: true, ordens: resultado.ordens });
  } catch (erro) {
    if(erro instanceof CompraRepetida)return res.status(409).json({error:erro.message});
    console.error("[ab-cotacoes] adjudicar-itens", erro);
    return res.status(500).json({ error: "Não foi possível adjudicar a cotação" });
  }
});




/** O operador escolhe os convidados. O servidor resolve os endereços no próprio tenant. */
router.post("/tenants/:tenantId/ab/cotacoes/:id/convidar",async(req,res)=>{
  const tenantId = tenantEscritaAb(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  const key=process.env.RESEND_API_KEY, from=process.env.RESEND_FROM_EMAIL;
  if(!key || !from) return res.status(503).json({error:"Configure o envio de e-mail antes de solicitar preços."});
  try{
    const cotacao=await withTenantTx(tenantId,tx=>detalhe(tx,tenantId,id));
    if(!cotacao || !["aberta","respondida"].includes(cotacao.status))return res.status(409).json({error:"Cotação indisponível ou encerrada."});
    const itens=cotacao.itens.map((i:{insumoNome:string;quantidade:string;unidade:string})=>
      [i.insumoNome,i.quantidade,i.unidade].join(" · ")).join("\n");
    const texto=["Solicitação de preços para "+cotacao.dataInicio+" a "+cotacao.dataFim,
      "Informe o preço unitário e o prazo de entrega. Esta consulta não autoriza o fornecimento.",itens,
      "Referência "+id].join("\n\n");
    const envio=new Resend(key);
    let aceitos=0;
    const falhas:string[]=[];
    for(const f of cotacao.fornecedores){
      if(f.status!=="convidado" || f.observacao?.startsWith("Resend "))continue;
      try{
        const resultado=await withTenantTx(tenantId,async tx=>{
          const [atual]=await tx.select().from(abCotacoesTable).where(and(eq(abCotacoesTable.tenantId,tenantId),eq(abCotacoesTable.id,id))).for("update");
          if(!atual || !["aberta","respondida"].includes(atual.status))return false;
          const [linha]=await tx.select().from(abCotacaoFornecedoresTable).where(and(
            eq(abCotacaoFornecedoresTable.tenantId,tenantId),eq(abCotacaoFornecedoresTable.cotacaoId,id),
            eq(abCotacaoFornecedoresTable.id,f.id))).for("update");
          if(!linha || linha.status!=="convidado" || linha.observacao?.startsWith("Resend "))return false;
          const [cadastro]=await tx.select().from(fornecedoresTable).where(and(eq(fornecedoresTable.tenantId,tenantId),
            eq(fornecedoresTable.id,linha.fornecedorId),eq(fornecedoresTable.ativo,true)));
          const to=z.email().parse(cadastro?.email);
          const r=await envio.emails.send({from,to,subject:"Cotação de alimentos · "+id.slice(0,8),text:texto},
            {idempotencyKey:"cotacao-"+linha.id});
          if(r.error || !r.data?.id)throw Error("Envio recusado");
          await tx.update(abCotacaoFornecedoresTable).set({observacao:"Resend "+r.data.id+" "+(linha.observacao??"")})
            .where(and(eq(abCotacaoFornecedoresTable.tenantId,tenantId),eq(abCotacaoFornecedoresTable.id,linha.id)));
          return true;
        });
        if(resultado)aceitos++;
      }catch{falhas.push(f.nome??"Fornecedor sem nome");}
    }
    return res.json({aceitos,falhas});
  }catch{return res.status(500).json({error:"Verifique os convites antes de repetir o envio."});}
});


export default router;
