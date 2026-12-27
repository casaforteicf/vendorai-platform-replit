import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abInsumoProdutoTable,
  insertAbInsumoProdutoSchema,
  insumosTable,
  produtosCatalogoTable,
} from "@workspace/db";
import {
  abAllowed,
  camposInvalidos,
  isForeignKeyViolation,
  withTenantTx,
} from "../lib/ab/escopo.js";

const router: IRouter = Router();

/**
 * A&B — catálogo de insumos e mapa produto → insumo (AB-05).
 *
 * Este é o par que faltava entre o estoque do hotel (`produtos_catalogo`, via
 * `inventory_items`) e o motor preditivo (`insumos`). A tela de mapeamento lê o
 * catálogo de insumos daqui e grava o de-para aqui.
 */

const produtoId = z.uuid();
const insumoId = z.uuid();

// ── GET /tenants/:tenantId/ab/insumos ────────────────────────────────────────
router.get("/tenants/:tenantId/ab/insumos", async (req, res) => {
  const t = resolveRouteTenant(req);
  if (!t) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, t)) return res.status(403).json({ error: "Forbidden" });

  try {
    const insumos = await withTenantTx(t, async (tx) =>
      tx
        .select({
          id: insumosTable.id,
          nome: insumosTable.nome,
          unidade: insumosTable.unidade,
          codigo: insumosTable.codigo,
          // Preço por unidade base do catálogo: é o que permite estimar o custo
          // do item comprado sem abrir a ficha técnica.
          precoUnitario: insumosTable.precoUnitario,
          kgReferencia: insumosTable.kgReferencia,
        })
        .from(insumosTable)
        .where(and(eq(insumosTable.tenantId, t), eq(insumosTable.catalogo, "restaurante")))
        .orderBy(asc(insumosTable.nome)),
    );
    return res.json({ insumos });
  } catch (e) {
    console.error("[ab-insumos] list", e);
    return res.status(500).json({ error: "Could not list insumos" });
  }
});

// ── GET /tenants/:tenantId/ab/insumo-produto/produtos ────────────────────────
//
// Catálogo real de produtos de estoque do hotel. Existe porque a tela de
// mapeamento mostrava uma lista fixa (mock): sem esta rota ela não enxergava os
// produtos do tenant e o de-para era gravado às cegas.
//
// O saldo vem de `hotel_stock_location_balances` juntado a `inventory_items`.
// Quando o tenant não tem o estoque HOTEL-01 migrado, a rota devolve o catálogo
// com saldo nulo em vez de falhar — a tela mostra "sem saldo apurado".
router.get("/tenants/:tenantId/ab/insumo-produto/produtos", async (req, res) => {
  const t = resolveRouteTenant(req);
  if (!t) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, t)) return res.status(403).json({ error: "Forbidden" });

  const semSaldo = async () =>
    withTenantTx(t, async (tx) =>
      tx
        .select({
          id: produtosCatalogoTable.id,
          nome: produtosCatalogoTable.nome,
          sku: produtosCatalogoTable.sku,
          unidade: produtosCatalogoTable.unidade,
        })
        .from(produtosCatalogoTable)
        .where(and(eq(produtosCatalogoTable.tenantId, t), eq(produtosCatalogoTable.ativo, true)))
        .orderBy(asc(produtosCatalogoTable.nome))
        .limit(500),
    );

  try {
    const comSaldo = await withTenantTx(t, async (tx) => {
      const resultado = await tx.execute(sql`
        SELECT p.id::text                    AS id,
               p.nome                        AS nome,
               p.sku                         AS sku,
               p.unidade                     AS unidade,
               COALESCE(SUM(b.quantidade), 0)::text AS saldo
          FROM produtos_catalogo p
          LEFT JOIN inventory_items inv
            ON inv.tenant_id = p.tenant_id AND inv.produto_id = p.id
          LEFT JOIN hotel_stock_location_balances b
            ON b.tenant_id = inv.tenant_id AND b.inventory_item_id = inv.id
         WHERE p.tenant_id = ${t} AND p.ativo = true
         GROUP BY p.id, p.nome, p.sku, p.unidade
         ORDER BY p.nome
         LIMIT 500
      `);
      return (resultado as unknown as {
        rows: Array<{ id: string; nome: string; sku: string | null; unidade: string; saldo: string }>;
      }).rows ?? [];
    });

    const produtos = comSaldo.map((linha) => ({
      produtoCatalogoId: linha.id,
      nome: linha.nome,
      sku: linha.sku,
      unidadeEstoque: linha.unidade,
      saldoAtual: Number(linha.saldo),
    }));
    return res.json({ produtos });
  } catch (e) {
    // Sem as tabelas de estoque do hotel, ainda é útil listar o catálogo.
    try {
      const catalogo = await semSaldo();
      return res.json({
        produtos: catalogo.map((linha) => ({
          produtoCatalogoId: linha.id,
          nome: linha.nome,
          sku: linha.sku,
          unidadeEstoque: linha.unidade,
          saldoAtual: null,
        })),
        aviso: "Estoque do hotel não apurado: catálogo listado sem saldo.",
      });
    } catch (erro) {
      console.error("[ab-insumo-produto] produtos", erro);
      return res.status(500).json({ error: "Não foi possível listar os produtos do estoque" });
    }
  }
});

// ── GET /tenants/:tenantId/ab/insumo-produto ─────────────────────────────────
router.get("/tenants/:tenantId/ab/insumo-produto", async (req, res) => {
  const t = resolveRouteTenant(req);
  if (!t) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, t)) return res.status(403).json({ error: "Forbidden" });

  try {
    const mapeamentos = await withTenantTx(t, async (tx) =>
      tx
        .select({
          id: abInsumoProdutoTable.id,
          insumoId: abInsumoProdutoTable.insumoId,
          produtoCatalogoId: abInsumoProdutoTable.produtoCatalogoId,
          fatorEmbalagem: abInsumoProdutoTable.fatorEmbalagem,
          insumoNome: insumosTable.nome,
          insumoUnidade: insumosTable.unidade,
          produtoNome: produtosCatalogoTable.nome,
          produtoSku: produtosCatalogoTable.sku,
          produtoUnidade: produtosCatalogoTable.unidade,
        })
        .from(abInsumoProdutoTable)
        .leftJoin(
          insumosTable,
          and(
            eq(insumosTable.tenantId, abInsumoProdutoTable.tenantId),
            eq(insumosTable.id, abInsumoProdutoTable.insumoId),
          ),
        )
        .leftJoin(
          produtosCatalogoTable,
          and(
            eq(produtosCatalogoTable.tenantId, abInsumoProdutoTable.tenantId),
            eq(produtosCatalogoTable.id, abInsumoProdutoTable.produtoCatalogoId),
          ),
        )
        .where(eq(abInsumoProdutoTable.tenantId, t))
        .orderBy(asc(produtosCatalogoTable.nome)),
    );
    return res.json({ mapeamentos });
  } catch (e) {
    console.error("[ab-insumo-produto] list", e);
    return res.status(500).json({ error: "Could not list mappings" });
  }
});

// ── POST /tenants/:tenantId/ab/insumo-produto ────────────────────────────────
//
// Upsert pela chave de negócio: um produto mapeia para UM insumo (unique
// (tenant_id, produto_catalogo_id)). Reenviar o mesmo produto troca o insumo ou
// o fator — não cria linha duplicada, o que é o que a tela espera ao "salvar"
// novamente depois de corrigir.
router.post("/tenants/:tenantId/ab/insumo-produto", async (req, res) => {
  const t = resolveRouteTenant(req);
  if (!t) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, t, true)) return res.status(403).json({ error: "Forbidden" });

  const corpo = insertAbInsumoProdutoSchema.extend({
    produtoCatalogoId: produtoId,
    insumoId,
  });

  const parsed = corpo.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(422)
      .json({ error: "Mapeamento inválido", fields: camposInvalidos(parsed.error) });
  }

  try {
    const mapeamento = await withTenantTx(t, async (tx) => {
      const [salvo] = await tx
        .insert(abInsumoProdutoTable)
        .values({
          tenantId: t,
          insumoId: parsed.data.insumoId,
          produtoCatalogoId: parsed.data.produtoCatalogoId,
          fatorEmbalagem:
            parsed.data.fatorEmbalagem === undefined ? null : parsed.data.fatorEmbalagem,
        })
        .onConflictDoUpdate({
          target: [abInsumoProdutoTable.tenantId, abInsumoProdutoTable.produtoCatalogoId],
          set: {
            insumoId: parsed.data.insumoId,
            fatorEmbalagem:
              parsed.data.fatorEmbalagem === undefined ? null : parsed.data.fatorEmbalagem,
            updatedAt: new Date(),
          },
        })
        .returning();
      return salvo;
    });

    return res.status(201).json(mapeamento);
  } catch (e) {
    if (isForeignKeyViolation(e)) {
      return res
        .status(422)
        .json({ error: "Insumo ou produto não pertence a este hotel" });
    }
    console.error("[ab-insumo-produto] save", e);
    return res.status(500).json({ error: "Could not save mapping" });
  }
});

// ── DELETE /tenants/:tenantId/ab/insumo-produto/:produtoId ───────────────────
router.delete("/tenants/:tenantId/ab/insumo-produto/:produtoId", async (req, res) => {
  const t = resolveRouteTenant(req);
  if (!t) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, t, true)) return res.status(403).json({ error: "Forbidden" });

  const id = produtoId.safeParse(req.params.produtoId);
  if (!id.success) return res.status(422).json({ error: "Id inválido" });

  try {
    const removidos = await withTenantTx(t, async (tx) =>
      tx
        .delete(abInsumoProdutoTable)
        .where(
          and(
            eq(abInsumoProdutoTable.tenantId, t),
            eq(abInsumoProdutoTable.produtoCatalogoId, id.data),
          ),
        )
        .returning({ id: abInsumoProdutoTable.id }),
    );

    if (removidos.length === 0) return res.status(404).json({ error: "Mapeamento não encontrado" });
    return res.status(204).send();
  } catch (e) {
    console.error("[ab-insumo-produto] delete", e);
    return res.status(500).json({ error: "Could not delete mapping" });
  }
});

export default router;
