import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { conferirCobertura, CompraRepetida } from "../lib/ab/ordem-unica.js";
import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, ne, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  AB_STATUS_ORDEM_COMPRA,
  abOrdemCompraItensTable,
  abOrdensCompraTable,
  insumosTable,
  type AbStatusOrdemCompra,
} from "@workspace/db";
import { executarMotorPreditivo } from "../jobs/abEstoquePreditivo.js";
import { calcularNecessidadeDoPeriodo } from "../lib/ab/necessidade-planejamento.js";
import {
  abAllowed,
  camposInvalidos,
  withTenantTx,
} from "../lib/ab/escopo.js";
import {
  podeTransicionarOrdem,
  proximosStatusOrdem,
  ordemEditavel,
} from "../lib/ab/ordens-compra.js";

const router: IRouter = Router();

/**
 * A&B — ordens de compra do motor preditivo (AB-11).
 *
 * O motor já cria a ordem `sugerida` a partir do saldo/política/consumo. Esta
 * rota dá ao gerente o ciclo humano: revisar itens, aprovar, enviar, marcar
 * como recebida ou cancelar. A entrada de estoque NÃO acontece aqui; continua
 * no recebimento (AB-06/07), que é o único fluxo que escreve saldo.
 */

const dataISO = z.iso.date();
const decimal = z
  .union([z.string(), z.number()])
  .transform((valor) => String(valor))
  .pipe(z.string().regex(/^\d+(\.\d+)?$/, "Valor decimal inválido"));
const quantidadePositiva = decimal.refine((valor) => Number(valor) > 0, "Deve ser maior que zero");
const custoNaoNegativo = decimal.refine((valor) => Number(valor) >= 0, "Não pode ser negativo");

async function carregarOrdem(tx: any, tenantId: string, ordemId: string, bloquear = false) {
  const busca = tx
    .select()
    .from(abOrdensCompraTable)
    .where(and(eq(abOrdensCompraTable.tenantId, tenantId), eq(abOrdensCompraTable.id, ordemId)));
  const [ordem] = await (bloquear ? busca.for("update") : busca);
  if (!ordem) return null;
  const itens = await tx
    .select()
    .from(abOrdemCompraItensTable)
    .where(
      and(
        eq(abOrdemCompraItensTable.tenantId, tenantId),
        eq(abOrdemCompraItensTable.ordemId, ordemId),
      ),
    )
    .orderBy(abOrdemCompraItensTable.insumoNome);
  return { ...ordem, itens };
}

// ── GET /tenants/:tenantId/ab/ordens-compra?status= ─────────────────────────
router.get("/tenants/:tenantId/ab/ordens-compra", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z
    .object({ status: z.enum(AB_STATUS_ORDEM_COMPRA).optional() })
    .safeParse(req.query);
  if (!filtro.success) {
    return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });
  }

  try {
    const ordens = await withTenantTx(tenantId, async (tx) => {
      const condicoes = [eq(abOrdensCompraTable.tenantId, tenantId)];
      if (filtro.data.status) condicoes.push(eq(abOrdensCompraTable.status, filtro.data.status));
      const lista = await tx
        .select()
        .from(abOrdensCompraTable)
        .where(and(...condicoes))
        .orderBy(desc(abOrdensCompraTable.coberturaInicio), desc(abOrdensCompraTable.createdAt))
        .limit(200);

      const ids = lista.map((ordem) => ordem.id);
      const itens = ids.length
        ? await tx
            .select()
            .from(abOrdemCompraItensTable)
            .where(
              and(
                eq(abOrdemCompraItensTable.tenantId, tenantId),
                inArray(abOrdemCompraItensTable.ordemId, ids),
              ),
            )
            .orderBy(abOrdemCompraItensTable.insumoNome)
        : [];

      return lista.map((ordem) => ({
        ...ordem,
        itens: itens.filter((item) => item.ordemId === ordem.id),
      }));
    });
    return res.json({ ordens });
  } catch (erro) {
    console.error("[ab-ordens] list", erro);
    return res.status(500).json({ error: "Não foi possível listar as ordens de compra" });
  }
});

// ── GET /tenants/:tenantId/ab/ordens-compra/:id ─────────────────────────────
router.get("/tenants/:tenantId/ab/ordens-compra/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const ordemId = String(req.params.id);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(ordemId).success) {
    return res.status(422).json({ error: "Ordem inválida" });
  }
  try {
    const ordem = await withTenantTx(tenantId, (tx) => carregarOrdem(tx, tenantId, ordemId));
    return ordem ? res.json(ordem) : res.status(404).json({ error: "Ordem não encontrada" });
  } catch (erro) {
    console.error("[ab-ordens] get", erro);
    return res.status(500).json({ error: "Não foi possível carregar a ordem" });
  }
});

// ── POST /tenants/:tenantId/ab/ordens-compra/gerar ──────────────────────────
router.post("/tenants/:tenantId/ab/ordens-compra/gerar", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const input = z
    .object({
      dataReferencia: dataISO.optional(),
      diasCobertura: z.number().int().min(1).max(365).optional(),
      janelaDias: z.number().int().min(1).max(365).optional(),
    })
    .strict()
    .safeParse(req.body ?? {});
  if (!input.success) {
    return res.status(422).json({ error: "Parâmetros inválidos", fields: camposInvalidos(input.error) });
  }

  try {
    const resumo = await executarMotorPreditivo({
      tenantIds: [tenantId],
      ...input.data,
    });
    const ordem = await withTenantTx(tenantId, async (tx) => {
      const [existente] = await tx
        .select()
        .from(abOrdensCompraTable)
        .where(
          and(
            eq(abOrdensCompraTable.tenantId, tenantId),
            eq(abOrdensCompraTable.coberturaInicio, resumo.dataReferencia),
            eq(abOrdensCompraTable.coberturaFim, resumo.coberturaFim),
          ),
        )
        .orderBy(desc(abOrdensCompraTable.createdAt))
        .limit(1);
      if (!existente) return null;
      return carregarOrdem(tx, tenantId, existente.id);
    });
    return res.json({ ordem, resumo });
  } catch (erro) {
    console.error("[ab-ordens] gerar", erro);
    return res.status(500).json({ error: "Não foi possível gerar a ordem de compra" });
  }
});

// ── POST /tenants/:tenantId/ab/ordens-compra/a-partir-necessidade ───────────
//
// Gera a ordem `sugerida` a partir do cardápio do período × previsão − estoque.
// É o caminho que faltava: o cálculo de necessidade existia como GET e nada
// criava compra a partir dele (achado 5.1 do AB-40). Não aprova nem envia nada
// — a ordem nasce em `sugerida` para o gerente revisar.
router.post("/tenants/:tenantId/ab/ordens-compra/a-partir-necessidade", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });

  const input = z
    .object({
      dataInicio: dataISO.optional(),
      dataFim: dataISO.optional(),
      /** Seleção explícita de ocorrências; tem precedência sobre o intervalo. */
      ocorrencias: z
        .array(z.object({ data: dataISO, servico: z.string().trim().min(1).max(40), cardapioId:z.string().uuid().optional() }).strict())
        .min(1)
        .max(200)
        .optional(),
      fornecedor: z.string().trim().max(120).nullable().optional(),
      observacao: z.string().trim().max(200).nullable().optional(),
    })
    .strict()
    .safeParse(req.body ?? {});
  if (!input.success) {
    return res.status(422).json({ error: "Parâmetros inválidos", fields: camposInvalidos(input.error) });
  }
  if (!input.data.ocorrencias && (!input.data.dataInicio || !input.data.dataFim)) {
    return res.status(422).json({ error: "Informe o período ou a seleção de ocorrências" });
  }
  if (input.data.dataInicio && input.data.dataFim && input.data.dataFim < input.data.dataInicio) {
    return res.status(422).json({ error: "Data final menor que a inicial" });
  }

  const datasSelecao = (input.data.ocorrencias ?? []).map((item) => item.data).sort();
  const inicio = input.data.dataInicio ?? datasSelecao[0]!;
  const fim = input.data.dataFim ?? datasSelecao.at(-1)!;
  const observacao = input.data.ocorrencias
    ? "Seleção · "+createHash("sha256").update(JSON.stringify([...new Set(input.data.ocorrencias.map(o=>o.data+"|"+o.servico+(o.cardapioId?"|"+o.cardapioId:"")))].sort())).digest("hex")
    : `Cardápio · ${inicio.split("-").reverse().join("/")} a ${fim.split("-").reverse().join("/")}`;

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const calculo = await calcularNecessidadeDoPeriodo(tx, tenantId, {
        dataInicio: input.data.dataInicio,
        dataFim: input.data.dataFim,
        ...(input.data.ocorrencias ? { ocorrencias: input.data.ocorrencias } : {}),
      });

      const elegiveis = calculo.necessidades.filter((item) => item.comprar > 0);
      const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const comId = elegiveis.filter((item) => uuid.test(item.insumoId));
      const semId = elegiveis.filter((item) => !uuid.test(item.insumoId));

      const avisos = [...calculo.avisos];
      if (semId.length > 0) {
        avisos.push(
          `${semId.length} insumo(s) sem cadastro no catálogo (nome livre na ficha) ficaram fora da ordem.`,
        );
      }
      if (calculo.dias.length === 0) {
        return {
          erro: "Cálculo pendente · faltam cardápio e previsão de público no período",
          avisos,
          pendencias: "Confirme a previsão dos serviços com cardápio no Planejamento mensal.",
        } as const;
      }
      if (comId.length === 0) {
        return {
          erro: "Cálculo pendente · faltam fichas e porções",
          avisos,
          pendencias:
            "Vincule ficha técnica aos pratos e informe porções por hóspede antes de gerar a ordem.",
        } as const;
      }

      // Idempotência pela observação: repetir o clique devolve a ordem existente.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ordem-necessidade:${tenantId}:${observacao}`}, 0))`,
      );
      const [existente] = await tx
        .select({ id: abOrdensCompraTable.id })
        .from(abOrdensCompraTable)
        .where(
          and(
            eq(abOrdensCompraTable.tenantId, tenantId),
            eq(abOrdensCompraTable.observacao, observacao),
            ne(abOrdensCompraTable.status, "cancelada"),
          ),
        )
        .limit(1);
      if (existente) {
        const ordem = await carregarOrdem(tx, tenantId, existente.id);
        return { ordem, reutilizada: true as const, avisos, calculo: resumoCalculo(calculo) } as const;
      }

      await conferirCobertura(tx,tenantId,inicio,fim,comId.map(i=>i.insumoId));
      const [criada] = await tx
        .insert(abOrdensCompraTable)
        .values({
          tenantId,
          coberturaInicio: inicio,
          coberturaFim: fim,
          status: "sugerida",
          fornecedor: input.data.fornecedor ?? null,
          observacao,
        })
        .returning();

      await tx.insert(abOrdemCompraItensTable).values(
        comId.map((item) => ({
          tenantId,
          ordemId: criada!.id,
          insumoId: item.insumoId,
          insumoNome: item.insumoNome,
          quantidade: String(item.comprar),
          unidade: item.unidade,
          custoEstimado: null,
        })),
      );

      const ordem = await carregarOrdem(tx, tenantId, criada!.id);
      return { ordem, reutilizada: false as const, avisos, calculo: resumoCalculo(calculo) } as const;
    });

    if ("erro" in resultado) {
      return res.status(422).json({
        error: resultado.erro,
        avisos: resultado.avisos,
        pendencias: resultado.pendencias,
      });
    }
    return res.status(201).json(resultado);
  } catch (erro) {
    if(erro instanceof CompraRepetida)return res.status(409).json({error:erro.message});
    console.error("[ab-ordens] necessidade", erro);
    return res.status(500).json({ error: "Não foi possível gerar a ordem de compra" });
  }
});

function resumoCalculo(calculo: Awaited<ReturnType<typeof calcularNecessidadeDoPeriodo>>) {
  return {
    dias: calculo.dias.length,
    insumos: calculo.necessidades.length,
    itensAComprar: calculo.necessidades.filter((item) => item.comprar > 0).length,
  };
}

// ── POST /tenants/:tenantId/ab/ordens-compra — compra manual ─────────────────
router.post("/tenants/:tenantId/ab/ordens-compra", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const input = z.object({
    fornecedor: z.string().trim().max(120).nullable().optional(),
    dataEntregaPrevista: dataISO.nullable().optional(),
    observacao: z.string().trim().max(1000).nullable().optional(),
    diasPlanejados: z.array(dataISO).min(1).max(31).optional(),
    itens: z.array(z.object({
      insumoId: z.string().uuid(),
      quantidade: quantidadePositiva,
      unidade: z.enum(["g", "ml", "un"]).optional(),
      custoEstimado: custoNaoNegativo.nullable().optional(),
    })).min(1).max(200),
  }).strict().safeParse(req.body);
  if (!input.success) return res.status(422).json({ error: "Ordem inválida", fields: camposInvalidos(input.error) });

  try {
    const ordem = await withTenantTx(tenantId, async (tx) => {
      const dias = [...new Set(input.data.diasPlanejados ?? [])].sort();
      const inicioPlanejado = dias[0];
      const fimPlanejado = dias.at(-1);
      const observacao = dias.length
        ? `Planejamento mensal · ${dias.map((data) => data.split("-").reverse().join("/")).join(", ")}`
        : input.data.observacao ?? null;
      if (dias.length) {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ordem-planejamento:${tenantId}:${observacao}`}, 0))`);
        const [existente] = await tx.select({ id: abOrdensCompraTable.id }).from(abOrdensCompraTable).where(and(
          eq(abOrdensCompraTable.tenantId, tenantId),
          eq(abOrdensCompraTable.observacao, observacao!),
          ne(abOrdensCompraTable.status, "cancelada"),
        )).limit(1);
        if (existente) return carregarOrdem(tx, tenantId, existente.id);
      }
      const ids = [...new Set(input.data.itens.map((item) => item.insumoId))];
      const insumos = await tx.select({id:insumosTable.id, nome:insumosTable.nome, unidade:insumosTable.unidade}).from(insumosTable).where(and(
        eq(insumosTable.tenantId, tenantId),
        inArray(insumosTable.id, ids),
      ));
      if (insumos.length !== ids.length) return { erro: "Insumo não encontrado neste hotel" };
      const nomes = new Map(insumos.map((item: any) => [item.id, item]));
      if (dias.length && (ids.length !== input.data.itens.length || input.data.itens.some((item) => item.unidade !== nomes.get(item.insumoId)?.unidade))) {
        return { erro: "Confira as unidades e os insumos da ordem com o catálogo do hotel" };
      }
      const hoje = new Date().toISOString().slice(0, 10);
      const fim = new Date(`${hoje}T12:00:00Z`);
      fim.setUTCDate(fim.getUTCDate() + 7);
      await conferirCobertura(tx,tenantId,inicioPlanejado??hoje,fimPlanejado??input.data.dataEntregaPrevista??fim.toISOString().slice(0,10),ids);
      const [criada] = await tx.insert(abOrdensCompraTable).values({
        tenantId,
        coberturaInicio: inicioPlanejado ?? hoje,
        coberturaFim: fimPlanejado ?? input.data.dataEntregaPrevista ?? fim.toISOString().slice(0, 10),
        status: "sugerida",
        fornecedor: input.data.fornecedor ?? null,
        dataEntregaPrevista: input.data.dataEntregaPrevista ?? null,
        observacao,
      }).returning();
      await tx.insert(abOrdemCompraItensTable).values(input.data.itens.map((item) => ({
        tenantId,
        ordemId: criada!.id,
        insumoId: item.insumoId,
        insumoNome: nomes.get(item.insumoId)!.nome,
        quantidade: String(item.quantidade),
        unidade: nomes.get(item.insumoId)!.unidade,
        custoEstimado: item.custoEstimado ?? null,
      })));
      return carregarOrdem(tx, tenantId, criada!.id);
    });
    if (ordem && "erro" in ordem) return res.status(422).json({ error: ordem.erro });
    return res.status(201).json(ordem);
  } catch (erro) {
    if(erro instanceof CompraRepetida)return res.status(409).json({error:erro.message});
    console.error("[ab-ordens] manual", erro);
    return res.status(500).json({ error: "Não foi possível criar a ordem" });
  }
});

// ── PATCH /tenants/:tenantId/ab/ordens-compra/:id ───────────────────────────
router.patch("/tenants/:tenantId/ab/ordens-compra/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const ordemId = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(ordemId).success) {
    return res.status(422).json({ error: "Ordem inválida" });
  }
  const input = z
    .object({
      status: z.enum(AB_STATUS_ORDEM_COMPRA).optional(),
      fornecedor: z.string().trim().max(120).nullable().optional(),
      dataEntregaPrevista: z.iso.date().nullable().optional(),
      observacao: z.string().trim().max(1000).nullable().optional(),
    })
    .strict()
    .safeParse(req.body);
  if (!input.success) {
    return res.status(422).json({ error: "Alteração inválida", fields: camposInvalidos(input.error) });
  }
  if (Object.keys(input.data).length === 0) {
    return res.status(422).json({ error: "Nada para atualizar" });
  }

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [ordem] = await tx
        .select()
        .from(abOrdensCompraTable)
        .where(and(eq(abOrdensCompraTable.tenantId, tenantId), eq(abOrdensCompraTable.id, ordemId))).for("update");
      if (!ordem) return { tipo: "nao_encontrada" as const };

      if (input.data.status && input.data.status !== ordem.status) {
        const atual = ordem.status as AbStatusOrdemCompra;
        if (!podeTransicionarOrdem(atual, input.data.status)) {
          return {
            tipo: "transicao_invalida" as const,
            atual,
            permitidos: proximosStatusOrdem(atual),
          };
        }
        if (input.data.status === "recebida") {
          const itens = await tx
            .select()
            .from(abOrdemCompraItensTable)
            .where(and(eq(abOrdemCompraItensTable.tenantId, tenantId), eq(abOrdemCompraItensTable.ordemId, ordemId)));
          const pendentes = itens.filter((item: any) => Number(item.quantidadeRecebida) < Number(item.quantidade));
          if (pendentes.length > 0) {
            return { tipo: "recebimento_pendente" as const, pendentes: pendentes.length };
          }
        }
        if (["aprovada", "pendente_entrega", "parcialmente_recebida", "recebida"].includes(input.data.status)) {
          const itens = await tx
            .select()
            .from(abOrdemCompraItensTable)
            .where(and(eq(abOrdemCompraItensTable.tenantId, tenantId), eq(abOrdemCompraItensTable.ordemId, ordemId)));
          const fornecedor = input.data.fornecedor !== undefined ? input.data.fornecedor : ordem.fornecedor;
          const entrega = input.data.dataEntregaPrevista !== undefined ? input.data.dataEntregaPrevista : ordem.dataEntregaPrevista;
          const semPreco = itens.filter((item: any) => item.custoEstimado == null || Number(item.custoEstimado) <= 0);
          const pendencias: string[] = [];
          if (!fornecedor?.trim()) pendencias.push("informe o fornecedor");
          if (!entrega) pendencias.push("informe a data prevista de entrega");
          if (itens.length === 0) pendencias.push("adicione ao menos um item");
          if (semPreco.length > 0) pendencias.push(`informe custo positivo para ${semPreco.length} item(ns)`);
          if (pendencias.length > 0) {
            return { tipo: "aprovacao_incompleta" as const, pendencias };
          }
        }
      }

      const alteracoes: Record<string, unknown> = {};
      if (input.data.status !== undefined) alteracoes.status = input.data.status;
      if (input.data.fornecedor !== undefined) alteracoes.fornecedor = input.data.fornecedor;
      if (input.data.dataEntregaPrevista !== undefined) alteracoes.dataEntregaPrevista = input.data.dataEntregaPrevista;
      if (input.data.observacao !== undefined) alteracoes.observacao = input.data.observacao;
      if (input.data.status === "aprovada" && ordem.status !== "aprovada") {
        alteracoes.aprovadaPor = req.user!.sub;
        alteracoes.aprovadaEm = new Date();
      }

      await tx
        .update(abOrdensCompraTable)
        .set(alteracoes)
        .where(and(eq(abOrdensCompraTable.tenantId, tenantId), eq(abOrdensCompraTable.id, ordemId)));

      return { tipo: "ok" as const, ordem: await carregarOrdem(tx, tenantId, ordemId) };
    });

    if (resultado.tipo === "nao_encontrada") {
      return res.status(404).json({ error: "Ordem não encontrada" });
    }
    if (resultado.tipo === "transicao_invalida") {
      return res.status(409).json({
        error: `Não é possível passar de ${resultado.atual} para ${input.data.status}`,
        permitidos: resultado.permitidos,
      });
    }
    if (resultado.tipo === "recebimento_pendente") {
      return res.status(409).json({
        error: `Ainda há ${resultado.pendentes} item(ns) sem recebimento total. Registre a entrega antes de marcar como recebida.`,
      });
    }
    if (resultado.tipo === "aprovacao_incompleta") {
      return res.status(409).json({
        error: `Complete a ordem antes de avançar: ${resultado.pendencias.join("; ")}.`,
        pendencias: resultado.pendencias,
      });
    }
    return res.json(resultado.ordem);
  } catch (erro) {
    console.error("[ab-ordens] patch", erro);
    return res.status(500).json({ error: "Não foi possível atualizar a ordem" });
  }
});

// ── PATCH /tenants/:tenantId/ab/ordens-compra/:id/itens/:itemId ─────────────
router.patch("/tenants/:tenantId/ab/ordens-compra/:id/itens/:itemId", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const ordemId = String(req.params.id);
  const itemId = String(req.params.itemId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(ordemId).success || !z.string().uuid().safeParse(itemId).success) {
    return res.status(422).json({ error: "Item inválido" });
  }
  const input = z
    .object({
      quantidade: quantidadePositiva.optional(),
      custoEstimado: custoNaoNegativo.nullable().optional(),
      observacao: z.string().trim().max(1000).nullable().optional(),
    })
    .strict()
    .safeParse(req.body);
  if (!input.success) {
    return res.status(422).json({ error: "Alteração inválida", fields: camposInvalidos(input.error) });
  }
  if (Object.keys(input.data).length === 0) {
    return res.status(422).json({ error: "Nada para atualizar" });
  }

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const ordem = await carregarOrdem(tx, tenantId, ordemId, true);
      if (!ordem) return { tipo: "ordem_nao_encontrada" as const };
      if (!ordemEditavel(ordem.status as AbStatusOrdemCompra)) {
        return { tipo: "nao_editavel" as const, status: ordem.status };
      }
      if (input.data.quantidade !== undefined) {
        const atual = ordem.itens.find((item: any) => item.id === itemId);
        if (atual && Number(input.data.quantidade) < Number(atual.quantidadeRecebida ?? 0)) {
          return { tipo: "abaixo_recebido" as const, recebido: atual.quantidadeRecebida };
        }
      }
      const alteracoes: Record<string, unknown> = {};
      if (input.data.quantidade !== undefined) alteracoes.quantidade = input.data.quantidade;
      if (input.data.custoEstimado !== undefined) alteracoes.custoEstimado = input.data.custoEstimado;
      if (input.data.observacao !== undefined) alteracoes.observacao = input.data.observacao;

      const atualizados = await tx
        .update(abOrdemCompraItensTable)
        .set(alteracoes)
        .where(
          and(
            eq(abOrdemCompraItensTable.tenantId, tenantId),
            eq(abOrdemCompraItensTable.ordemId, ordemId),
            eq(abOrdemCompraItensTable.id, itemId),
          ),
        )
        .returning({ id: abOrdemCompraItensTable.id });
      if (atualizados.length === 0) return { tipo: "item_nao_encontrado" as const };
      return { tipo: "ok" as const, ordem: await carregarOrdem(tx, tenantId, ordemId) };
    });

    if (resultado.tipo === "ordem_nao_encontrada") return res.status(404).json({ error: "Ordem não encontrada" });
    if (resultado.tipo === "item_nao_encontrado") return res.status(404).json({ error: "Item não encontrado" });
    if (resultado.tipo === "nao_editavel") {
      return res.status(409).json({ error: "Só é possível editar itens de uma ordem sugerida", status: resultado.status });
    }
    if (resultado.tipo === "abaixo_recebido") {
      return res.status(409).json({ error: `A quantidade não pode ser menor que o já recebido (${resultado.recebido}).` });
    }
    return res.json(resultado.ordem);
  } catch (erro) {
    console.error("[ab-ordens] patch item", erro);
    return res.status(500).json({ error: "Não foi possível atualizar o item" });
  }
});

// ── DELETE /tenants/:tenantId/ab/ordens-compra/:id/itens/:itemId ────────────
router.delete("/tenants/:tenantId/ab/ordens-compra/:id/itens/:itemId", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const ordemId = String(req.params.id);
  const itemId = String(req.params.itemId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(ordemId).success || !z.string().uuid().safeParse(itemId).success) {
    return res.status(422).json({ error: "Item inválido" });
  }

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const ordem = await carregarOrdem(tx, tenantId, ordemId, true);
      if (!ordem) return { tipo: "ordem_nao_encontrada" as const };
      if (!ordemEditavel(ordem.status as AbStatusOrdemCompra)) {
        return { tipo: "nao_editavel" as const, status: ordem.status };
      }
      const removidos = await tx
        .delete(abOrdemCompraItensTable)
        .where(
          and(
            eq(abOrdemCompraItensTable.tenantId, tenantId),
            eq(abOrdemCompraItensTable.ordemId, ordemId),
            eq(abOrdemCompraItensTable.id, itemId),
          ),
        )
        .returning({ id: abOrdemCompraItensTable.id });
      if (removidos.length === 0) return { tipo: "item_nao_encontrado" as const };
      return { tipo: "ok" as const, ordem: await carregarOrdem(tx, tenantId, ordemId) };
    });

    if (resultado.tipo === "ordem_nao_encontrada") return res.status(404).json({ error: "Ordem não encontrada" });
    if (resultado.tipo === "item_nao_encontrado") return res.status(404).json({ error: "Item não encontrado" });
    if (resultado.tipo === "nao_editavel") {
      return res.status(409).json({ error: "Só é possível editar itens de uma ordem sugerida", status: resultado.status });
    }
    return res.json(resultado.ordem);
  } catch (erro) {
    console.error("[ab-ordens] delete item", erro);
    return res.status(500).json({ error: "Não foi possível remover o item" });
  }
});

export default router;
