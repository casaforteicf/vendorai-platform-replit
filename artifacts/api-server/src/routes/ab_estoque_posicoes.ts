import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abEstoqueAvaliacoesTable,
  abEstoqueInsumosTable,
  abEstoqueSaldosTable,
  abEstoqueMovimentosTable,
  abEstoqueReservasTable,
  abInventarioItensTable,
  abInventariosTable,
  insumosTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, isUniqueViolation, withTenantTx } from "../lib/ab/escopo.js";
import { unidadeBaseDoInsumo } from "../lib/ab/unidades.js";

const router: IRouter = Router();

const dataISO = z.iso.date();
const TIPOS_MOVIMENTO = [
  "entrada", "recebimento", "requisicao", "transferencia_saida", "transferencia_entrada",
  "aceite", "devolucao", "saida_producao", "consumo", "semiacabado", "retorno",
  "descarte", "inventario", "ajuste", "reversao",
] as const;

/**
 * Estoque de insumos por posição — a camada operacional do A&B.
 *
 * Fonte física do INSUMO é `ab_estoque_insumos`; toda alteração passa por
 * `ab_estoque_movimentos`, que é o razão auditável (tipo, direção, custo,
 * lote, referência, idempotência). O espelho consolidado `ab_estoque_saldos`
 * continua sendo escrito apenas pela rotina de consolidação.
 *
 * Invariantes:
 *  1. Saldo nunca fica negativo: a atualização usa `WHERE quantidade >= x`
 *     dentro da transação; se não bater, 409 (não há "quase" negativo).
 *  2. Transferência interna tem duas pontas (saída/entrada) e ZERO alteração
 *     no consolidado e no valor total.
 *  3. Reserva concorrente é checada com lock da linha do saldo.
 *  4. Inventário cego: o saldo do sistema NÃO vai para a tela enquanto `cego`;
 *     a aprovação gera movimentos de ajuste com a divergência.
 */

function linhas<T>(resultado: unknown): T[] {
  return ((resultado as { rows?: T[] }).rows ?? []) as T[];
}

function hojeISO(): string {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

async function saldoComLock(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  locationId: string,
  insumoId: string,
): Promise<number | null> {
  const rows = linhas<{ quantidade: string }>(await tx.execute(sql`
    SELECT quantidade FROM ab_estoque_insumos
     WHERE tenant_id = ${tenantId} AND location_id = ${locationId} AND insumo_id = ${insumoId}
     FOR UPDATE
  `));
  return rows[0] ? Number(rows[0].quantidade) : null;
}

async function somarSaldo(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  locationId: string,
  insumoId: string,
  unidade: string,
  quantidade: number,
) {
  if (quantidade >= 0) {
    await tx.execute(sql`
      INSERT INTO ab_estoque_insumos (id, tenant_id, location_id, insumo_id, quantidade)
      VALUES (${crypto.randomUUID()}, ${tenantId}, ${locationId}, ${insumoId}, ${String(quantidade)})
      ON CONFLICT (tenant_id, location_id, insumo_id)
      DO UPDATE SET quantidade = ab_estoque_insumos.quantidade + EXCLUDED.quantidade,
                    updated_at = now()
    `);
    return;
  }
  const removido = await tx.execute(sql`
    UPDATE ab_estoque_insumos
       SET quantidade = quantidade - ${String(Math.abs(quantidade))}, updated_at = now()
     WHERE tenant_id = ${tenantId} AND location_id = ${locationId} AND insumo_id = ${insumoId}
       AND quantidade >= ${String(Math.abs(quantidade))}
  `);
  const afetadas = (removido as unknown as { rowCount?: number }).rowCount ?? 0;
  if (afetadas === 0) throw new Error(`Saldo insuficiente de ${insumoId} em ${locationId}`);
}

async function registrarMovimento(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  dados: {
    tenantId: string;
    locationId: string;
    insumoId: string;
    tipo: (typeof TIPOS_MOVIMENTO)[number];
    direcao: "entrada" | "saida";
    quantidade: number;
    unidade: string;
    custoUnitario: number | null;
    lote?: string | null;
    validade?: string | null;
    transferenciaId?: string | null;
    referencia?: string | null;
    motivo?: string | null;
    idempotencyKey?: string | null;
    createdBy?: string | null;
  },
) {
  const valor = dados.custoUnitario === null ? null : (dados.quantidade * dados.custoUnitario).toFixed(2);
  const [movimento] = await tx.insert(abEstoqueMovimentosTable).values({
    tenantId: dados.tenantId,
    locationId: dados.locationId,
    insumoId: dados.insumoId,
    tipo: dados.tipo,
    direcao: dados.direcao,
    quantidade: String(dados.quantidade),
    unidade: dados.unidade,
    custoUnitario: dados.custoUnitario === null ? null : String(dados.custoUnitario),
    valor,
    lote: dados.lote ?? null,
    validade: dados.validade ?? null,
    transferenciaId: dados.transferenciaId ?? null,
    referencia: dados.referencia ?? null,
    motivo: dados.motivo ?? null,
    idempotencyKey: dados.idempotencyKey ?? null,
    createdBy: dados.createdBy ?? null,
  }).returning();
  return movimento!;
}

async function precoInsumo(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  insumoId: string,
): Promise<{ preco: number | null; unidade: string }> {
  const [insumo] = await tx
    .select({ preco: insumosTable.precoUnitario, unidade: insumosTable.unidade })
    .from(insumosTable)
    .where(and(eq(insumosTable.tenantId, tenantId), eq(insumosTable.id, insumoId)))
    .limit(1);
  if (!insumo) throw new Error("Insumo não encontrado no hotel");
  return {
    preco: insumo.preco === null || insumo.preco === undefined ? null : Number(insumo.preco),
    unidade: insumo.unidade as string,
  };
}

// ─── Posições e saldos ─────────────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/estoque/posicoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const posicoes = linhas<{ id: string; code: string | null; name: string; kind: string; active: boolean }>(await tx.execute(sql`
        SELECT id, code, name, kind, active FROM hotel_stock_locations
         WHERE tenant_id = ${tenantId} ORDER BY active DESC, name ASC
      `));
      const saldos = await tx
        .select({ locationId: abEstoqueInsumosTable.locationId, insumoId: abEstoqueInsumosTable.insumoId, quantidade: abEstoqueInsumosTable.quantidade })
        .from(abEstoqueInsumosTable)
        .where(eq(abEstoqueInsumosTable.tenantId, tenantId));
      const insumos = await tx
        .select({ id: insumosTable.id, nome: insumosTable.nome, preco: insumosTable.precoUnitario })
        .from(insumosTable)
        .where(eq(insumosTable.tenantId, tenantId));
      return { posicoes, saldos, insumos };
    });

    const precoPorInsumo = new Map(dados.insumos.map((item) => [item.id, item.preco === null ? null : Number(item.preco)]));
    const valorPorPosicao = new Map<string, { valor: number; insumos: number; semPreco: number }>();
    for (const saldo of dados.saldos) {
      const atual = valorPorPosicao.get(saldo.locationId) ?? { valor: 0, insumos: 0, semPreco: 0 };
      const preco = precoPorInsumo.get(saldo.insumoId);
      atual.insumos += 1;
      if (preco === null || preco === undefined) atual.semPreco += 1;
      else atual.valor += Number(saldo.quantidade) * preco;
      valorPorPosicao.set(saldo.locationId, atual);
    }

    return res.json({
      posicoes: dados.posicoes.map((posicao) => ({
        ...posicao,
        insumosComSaldo: valorPorPosicao.get(posicao.id)?.insumos ?? 0,
        valorEstimado: Math.round((valorPorPosicao.get(posicao.id)?.valor ?? 0) * 100) / 100,
        insumosSemPreco: valorPorPosicao.get(posicao.id)?.semPreco ?? 0,
      })),
      fonte: "hotel_stock_locations (posições) + ab_estoque_insumos (saldo por insumo)",
    });
  } catch (error) {
    console.error("[ab-estoque] posicoes", error);
    return res.status(500).json({ error: "Não foi possível listar as posições" });
  }
});

// ── PATCH /tenants/:tenantId/ab/estoque/saldos/:insumoId ─────────────────────
//
// Política de reposição do insumo (mínimo, ponto de pedido e lead time).
// Sem estes campos gravados o motor preditivo compara `saldo < 0` e nunca
// sugere compra — era o motivo de "Gerar ordem" voltar vazia (achado 5.2 do
// AB-40). O saldo NÃO é escrito aqui: quem manda no saldo é a consolidação.
router.patch("/tenants/:tenantId/ab/estoque/saldos/:insumoId", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });

  const insumoId = z.uuid().safeParse(req.params.insumoId);
  if (!insumoId.success) return res.status(422).json({ error: "Insumo inválido" });

  const corpo = z
    .object({
      estoqueMinimo: z.number().min(0).max(1_000_000_000).optional(),
      pontoPedido: z.number().min(0).max(1_000_000_000).optional(),
      leadTimeDias: z.number().int().min(0).max(365).optional(),
    })
    .strict()
    .safeParse(req.body ?? {});
  if (!corpo.success) {
    return res.status(422).json({ error: "Política inválida", fields: camposInvalidos(corpo.error) });
  }

  try {
    const salvo = await withTenantTx(tenantId, async (tx) => {
      const [insumo] = await tx
        .select({ id: insumosTable.id, unidade: insumosTable.unidade })
        .from(insumosTable)
        .where(and(eq(insumosTable.tenantId, tenantId), eq(insumosTable.id, insumoId.data)))
        .limit(1);
      if (!insumo) return { erro: "Insumo não encontrado neste hotel" } as const;

      const unidade = unidadeBaseDoInsumo(insumo.unidade);
      if (!unidade) {
        return { erro: `Unidade "${insumo.unidade}" não converte para g/ml/un` } as const;
      }

      const [existente] = await tx
        .select()
        .from(abEstoqueSaldosTable)
        .where(
          and(
            eq(abEstoqueSaldosTable.tenantId, tenantId),
            eq(abEstoqueSaldosTable.insumoId, insumoId.data),
          ),
        )
        .limit(1);

      const minimo = corpo.data.estoqueMinimo ?? Number(existente?.estoqueMinimo ?? 0);
      const ponto = corpo.data.pontoPedido ?? Number(existente?.pontoPedido ?? 0);
      const lead = corpo.data.leadTimeDias ?? Number(existente?.leadTimeDias ?? 0);

      if (ponto < minimo) {
        return {
          erro: `O ponto de pedido (${ponto}) não pode ser menor que o estoque mínimo (${minimo})`,
        } as const;
      }

      const [linha] = await tx
        .insert(abEstoqueSaldosTable)
        .values({
          tenantId,
          insumoId: insumoId.data,
          unidade,
          saldoAtual: existente?.saldoAtual ?? "0",
          estoqueMinimo: String(minimo),
          pontoPedido: String(ponto),
          leadTimeDias: lead,
        })
        .onConflictDoUpdate({
          target: [abEstoqueSaldosTable.tenantId, abEstoqueSaldosTable.insumoId],
          // Política é do gerente: grava só ela. Saldo e unidade continuam
          // sendo da consolidação, que preserva estes campos no upsert.
          set: {
            estoqueMinimo: String(minimo),
            pontoPedido: String(ponto),
            leadTimeDias: lead,
            updatedAt: new Date(),
          },
        })
        .returning();

      return { linha } as const;
    });

    if ("erro" in salvo) return res.status(422).json({ error: salvo.erro });
    return res.json({
      insumoId: salvo.linha.insumoId,
      unidade: salvo.linha.unidade,
      saldoAtual: Number(salvo.linha.saldoAtual),
      estoqueMinimo: Number(salvo.linha.estoqueMinimo),
      pontoPedido: Number(salvo.linha.pontoPedido),
      leadTimeDias: Number(salvo.linha.leadTimeDias),
    });
  } catch (erro) {
    console.error("[ab-estoque] politica", erro);
    return res.status(500).json({ error: "Não foi possível salvar a política de estoque" });
  }
});

router.get("/tenants/:tenantId/ab/estoque/saldos", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({ locationId: z.string().uuid().optional() }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido" });

  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const saldos = await tx
        .select()
        .from(abEstoqueInsumosTable)
        .where(and(
          eq(abEstoqueInsumosTable.tenantId, tenantId),
          ...(filtro.data.locationId ? [eq(abEstoqueInsumosTable.locationId, filtro.data.locationId)] : []),
        ));
      const reservas = await tx
        .select()
        .from(abEstoqueReservasTable)
        .where(and(eq(abEstoqueReservasTable.tenantId, tenantId), eq(abEstoqueReservasTable.status, "ativa")));
      const insumos = await tx
        .select()
        .from(insumosTable)
        .where(eq(insumosTable.tenantId, tenantId));
      return { saldos, reservas, insumos };
    });

    const insumoPorId = new Map(dados.insumos.map((item) => [item.id, item]));
    const reservado = new Map<string, number>();
    for (const reserva of dados.reservas) {
      const chave = `${reserva.locationId}|${reserva.insumoId}`;
      reservado.set(chave, (reservado.get(chave) ?? 0) + Number(reserva.quantidade));
    }

    const linhas = dados.saldos.map((saldo) => {
      const insumo = insumoPorId.get(saldo.insumoId);
      const quantidade = Number(saldo.quantidade);
      const reservadoAqui = reservado.get(`${saldo.locationId}|${saldo.insumoId}`) ?? 0;
      const preco = insumo?.precoUnitario === null || insumo?.precoUnitario === undefined ? null : Number(insumo.precoUnitario);
      return {
        locationId: saldo.locationId,
        insumoId: saldo.insumoId,
        insumoNome: insumo?.nome ?? "(insumo removido)",
        unidade: insumo?.unidade ?? "un",
        quantidade,
        reservado: reservadoAqui,
        disponivel: Math.max(0, quantidade - reservadoAqui),
        estoqueMinimo: insumo?.quantidadeMinimaCompra === null || insumo?.quantidadeMinimaCompra === undefined ? null : Number(insumo.quantidadeMinimaCompra),
        precoUnitario: preco,
        valor: preco === null ? null : Math.round(quantidade * preco * 100) / 100,
      };
    });

    return res.json({
      saldos: linhas.sort((a, b) => a.insumoNome.localeCompare(b.insumoNome, "pt-BR")),
      totalValor: Math.round(linhas.reduce((soma, item) => soma + (item.valor ?? 0), 0) * 100) / 100,
      semPreco: linhas.filter((item) => item.valor === null).length,
    });
  } catch (error) {
    console.error("[ab-estoque] saldos", error);
    return res.status(500).json({ error: "Não foi possível listar os saldos" });
  }
});

// ─── Movimentos ────────────────────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/estoque/movimentos", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    insumoId: z.string().uuid().optional(),
    locationId: z.string().uuid().optional(),
    dataInicio: dataISO.optional(),
    dataFim: dataISO.optional(),
    limite: z.coerce.number().int().min(1).max(500).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });
  try {
    const movimentos = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abEstoqueMovimentosTable)
      .where(and(
        eq(abEstoqueMovimentosTable.tenantId, tenantId),
        ...(filtro.data.insumoId ? [eq(abEstoqueMovimentosTable.insumoId, filtro.data.insumoId)] : []),
        ...(filtro.data.locationId ? [eq(abEstoqueMovimentosTable.locationId, filtro.data.locationId)] : []),
        ...(filtro.data.dataInicio ? [gte(abEstoqueMovimentosTable.createdAt, new Date(`${filtro.data.dataInicio}T00:00:00Z`))] : []),
        ...(filtro.data.dataFim ? [lte(abEstoqueMovimentosTable.createdAt, new Date(`${filtro.data.dataFim}T23:59:59Z`))] : []),
      ))
      .orderBy(desc(abEstoqueMovimentosTable.createdAt))
      .limit(filtro.data.limite ?? 100));
    return res.json({ movimentos });
  } catch (error) {
    console.error("[ab-estoque] movimentos", error);
    return res.status(500).json({ error: "Não foi possível listar os movimentos" });
  }
});

const corpoMovimento = z.object({
  locationId: z.string().uuid(),
  insumoId: z.string().uuid(),
  tipo: z.enum(TIPOS_MOVIMENTO),
  quantidade: z.number().positive().max(100_000_000),
  custoUnitario: z.number().min(0).max(1_000_000).nullable().optional(),
  lote: z.string().trim().max(80).nullable().optional(),
  validade: dataISO.nullable().optional(),
  referencia: z.string().trim().max(200).nullable().optional(),
  motivo: z.string().trim().max(500).nullable().optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
}).strict();

router.post("/tenants/:tenantId/ab/estoque/movimentos", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoMovimento.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Movimento inválido", fields: camposInvalidos(entrada.error) });
  const entradaSaida = ["requisicao", "saida_producao", "consumo", "descarte", "transferencia_saida"].includes(entrada.data.tipo);
  if (["transferencia_saida", "transferencia_entrada"].includes(entrada.data.tipo)) {
    return res.status(422).json({ error: "Transferência deve ser feita pelo endpoint de transferência (duas pontas atômicas)" });
  }

  try {
    const movimento = await withTenantTx(tenantId, async (tx) => {
      const insumo = await precoInsumo(tx, tenantId, entrada.data.insumoId);
      const custo = entrada.data.custoUnitario ?? insumo.preco;

      if (entrada.data.idempotencyKey) {
        const existente = linhas<{ id: string }>(await tx.execute(sql`
          SELECT id FROM ab_estoque_movimentos
           WHERE tenant_id = ${tenantId} AND idempotency_key = ${entrada.data.idempotencyKey} LIMIT 1
        `));
        if (existente[0]) return { idempotente: true, movimento: existente[0] };
      }

      await somarSaldo(tx, tenantId, entrada.data.locationId, entrada.data.insumoId, insumo.unidade, entradaSaida ? -entrada.data.quantidade : entrada.data.quantidade);
      const criado = await registrarMovimento(tx, {
        tenantId,
        locationId: entrada.data.locationId,
        insumoId: entrada.data.insumoId,
        tipo: entrada.data.tipo,
        direcao: entradaSaida ? "saida" : "entrada",
        quantidade: entrada.data.quantidade,
        unidade: insumo.unidade,
        custoUnitario: custo,
        lote: entrada.data.lote,
        validade: entrada.data.validade,
        referencia: entrada.data.referencia,
        motivo: entrada.data.motivo,
        idempotencyKey: entrada.data.idempotencyKey,
        createdBy: req.user?.sub ?? null,
      });
      return { idempotente: false, movimento: criado };
    });
    return res.status(201).json(movimento);
  } catch (error) {
    if (isUniqueViolation(error)) return res.status(409).json({ error: "Movimento já registrado (idempotência)" });
    const mensagem = (error as Error).message;
    if (mensagem.includes("Saldo insuficiente")) return res.status(409).json({ error: mensagem });
    console.error("[ab-estoque] movimento", error);
    return res.status(500).json({ error: "Não foi possível registrar o movimento" });
  }
});

// ─── Transferência interna ─────────────────────────────────────────────────

const corpoTransferencia = z.object({
  origemId: z.string().uuid(),
  destinoId: z.string().uuid(),
  motivo: z.string().trim().max(500).nullable().optional(),
  /** Repetir a mesma chave devolve a transferência já feita em vez de duplicar. */
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
  itens: z.array(z.object({
    insumoId: z.string().uuid(),
    quantidade: z.number().positive().max(100_000_000),
    custoUnitario: z.number().min(0).max(1_000_000).nullable().optional(),
  })).min(1).max(100),
}).strict().refine((item) => item.origemId !== item.destinoId, { path: ["destinoId"], message: "Origem e destino precisam ser diferentes" });

router.post("/tenants/:tenantId/ab/estoque/transferencias", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoTransferencia.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Transferência inválida", fields: camposInvalidos(entrada.error) });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const posicoes = linhas<{ id: string }>(await tx.execute(sql`
        SELECT id FROM hotel_stock_locations
         WHERE tenant_id = ${tenantId} AND id IN (${entrada.data.origemId}, ${entrada.data.destinoId}) AND active = true
      `));
      if (posicoes.length !== 2) throw new Error("POSICAO_INVALIDA");

      // Idempotência: a mesma chave não cria uma segunda transferência. A
      // referência fica gravada nos dois movimentos para permitir a busca.
      if (entrada.data.idempotencyKey) {
        const anterior = linhas<{ transferencia_id: string | null }>(await tx.execute(sql`
          SELECT transferencia_id
            FROM ab_estoque_movimentos
           WHERE tenant_id = ${tenantId}
             AND referencia = ${entrada.data.idempotencyKey}
             AND tipo = 'transferencia_saida'
           LIMIT 1
        `));
        if (anterior[0]?.transferencia_id) {
          return {
            transferenciaId: anterior[0].transferencia_id,
            movimentos: [],
            itens: entrada.data.itens.length,
            valorTotal: 0,
            idempotente: true,
            observacao: "Transferência já registrada para esta chave — nada foi duplicado",
          };
        }
      }

      const transferenciaId = crypto.randomUUID();
      let valorTotal = 0;
      const movimentos: string[] = [];

      for (const item of entrada.data.itens) {
        const insumo = await precoInsumo(tx, tenantId, item.insumoId);
        const custo = item.custoUnitario ?? insumo.preco;
        // Lock da origem + baixa condicional (nunca negativo).
        await saldoComLock(tx, tenantId, entrada.data.origemId, item.insumoId);
        await somarSaldo(tx, tenantId, entrada.data.origemId, item.insumoId, insumo.unidade, -item.quantidade);
        await somarSaldo(tx, tenantId, entrada.data.destinoId, item.insumoId, insumo.unidade, item.quantidade);

        const saida = await registrarMovimento(tx, {
          tenantId,
          locationId: entrada.data.origemId,
          insumoId: item.insumoId,
          tipo: "transferencia_saida",
          direcao: "saida",
          quantidade: item.quantidade,
          unidade: insumo.unidade,
          custoUnitario: custo,
          transferenciaId,
          referencia: entrada.data.idempotencyKey ?? null,
          motivo: entrada.data.motivo ?? null,
          createdBy: req.user?.sub ?? null,
        });
        const entradaMov = await registrarMovimento(tx, {
          tenantId,
          locationId: entrada.data.destinoId,
          insumoId: item.insumoId,
          tipo: "transferencia_entrada",
          direcao: "entrada",
          quantidade: item.quantidade,
          unidade: insumo.unidade,
          custoUnitario: custo,
          transferenciaId,
          referencia: entrada.data.idempotencyKey ?? null,
          motivo: entrada.data.motivo ?? null,
          createdBy: req.user?.sub ?? null,
        });
        movimentos.push(saida.id, entradaMov.id);
        valorTotal += (custo ?? 0) * item.quantidade;
      }

      return {
        transferenciaId,
        movimentos,
        itens: entrada.data.itens.length,
        valorTotal: Math.round(valorTotal * 100) / 100,
        observacao: "Transferência não altera consumo nem valor consolidado",
      };
    });

    return res.status(201).json(resultado);
  } catch (error) {
    const mensagem = (error as Error).message;
    if (mensagem === "POSICAO_INVALIDA") return res.status(422).json({ error: "Posição inativa ou inexistente no hotel" });
    if (mensagem.includes("Saldo insuficiente")) return res.status(409).json({ error: mensagem });
    console.error("[ab-estoque] transferencia", error);
    return res.status(500).json({ error: "Não foi possível concluir a transferência" });
  }
});

// ─── Reservas ──────────────────────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/estoque/reservas", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const reservas = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abEstoqueReservasTable)
      .where(and(eq(abEstoqueReservasTable.tenantId, tenantId), eq(abEstoqueReservasTable.status, "ativa")))
      .orderBy(desc(abEstoqueReservasTable.createdAt)));
    return res.json({ reservas });
  } catch (error) {
    console.error("[ab-estoque] reservas", error);
    return res.status(500).json({ error: "Não foi possível listar as reservas" });
  }
});

const corpoReserva = z.object({
  locationId: z.string().uuid(),
  insumoId: z.string().uuid(),
  quantidade: z.number().positive().max(100_000_000),
  origem: z.enum(["producao", "manual", "evento"]).optional(),
  referencia: z.string().trim().max(200).nullable().optional(),
  expiraEm: z.string().datetime().nullable().optional(),
}).strict();

router.post("/tenants/:tenantId/ab/estoque/reservas", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoReserva.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Reserva inválida", fields: camposInvalidos(entrada.error) });
  try {
    const reserva = await withTenantTx(tenantId, async (tx) => {
      const insumo = await precoInsumo(tx, tenantId, entrada.data.insumoId);
      const saldo = await saldoComLock(tx, tenantId, entrada.data.locationId, entrada.data.insumoId);
      if (saldo === null) throw new Error("SEM_SALDO");
      const ativas = await tx
        .select({ quantidade: abEstoqueReservasTable.quantidade })
        .from(abEstoqueReservasTable)
        .where(and(
          eq(abEstoqueReservasTable.tenantId, tenantId),
          eq(abEstoqueReservasTable.locationId, entrada.data.locationId),
          eq(abEstoqueReservasTable.insumoId, entrada.data.insumoId),
          eq(abEstoqueReservasTable.status, "ativa"),
        ));
      const reservado = ativas.reduce((soma, item) => soma + Number(item.quantidade), 0);
      if (saldo - reservado < entrada.data.quantidade) {
        throw new Error(`Disponível insuficiente: saldo ${saldo}, reservado ${reservado}, pedido ${entrada.data.quantidade}`);
      }
      return tx.insert(abEstoqueReservasTable).values({
        tenantId,
        locationId: entrada.data.locationId,
        insumoId: entrada.data.insumoId,
        quantidade: String(entrada.data.quantidade),
        unidade: insumo.unidade,
        origem: entrada.data.origem ?? "producao",
        referencia: entrada.data.referencia ?? null,
        expiraEm: entrada.data.expiraEm ? new Date(entrada.data.expiraEm) : null,
        createdBy: req.user?.sub ?? null,
      }).returning();
    });
    return res.status(201).json(reserva[0]);
  } catch (error) {
    const mensagem = (error as Error).message;
    if (mensagem === "SEM_SALDO" || mensagem.includes("Disponível insuficiente")) {
      return res.status(409).json({ error: mensagem === "SEM_SALDO" ? "Insumo sem saldo nesta posição" : mensagem });
    }
    console.error("[ab-estoque] reserva", error);
    return res.status(500).json({ error: "Não foi possível reservar" });
  }
});

router.delete("/tenants/:tenantId/ab/estoque/reservas/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  try {
    const [reserva] = await withTenantTx(tenantId, async (tx) => tx.update(abEstoqueReservasTable)
      .set({ status: "liberada", updatedAt: new Date() })
      .where(and(
        eq(abEstoqueReservasTable.tenantId, tenantId),
        eq(abEstoqueReservasTable.id, id),
        eq(abEstoqueReservasTable.status, "ativa"),
      ))
      .returning());
    if (!reserva) return res.status(404).json({ error: "Reserva ativa não encontrada" });
    return res.json(reserva);
  } catch (error) {
    console.error("[ab-estoque] liberar reserva", error);
    return res.status(500).json({ error: "Não foi possível liberar a reserva" });
  }
});

// ─── Inventário cego ───────────────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/estoque/inventarios", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const inventarios = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abInventariosTable)
      .where(eq(abInventariosTable.tenantId, tenantId))
      .orderBy(desc(abInventariosTable.data))
      .limit(50));
    return res.json({ inventarios });
  } catch (error) {
    console.error("[ab-estoque] inventarios", error);
    return res.status(500).json({ error: "Não foi possível listar os inventários" });
  }
});

router.post("/tenants/:tenantId/ab/estoque/inventarios", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    locationId: z.string().uuid(),
    data: dataISO.optional(),
    cego: z.boolean().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Inventário inválido", fields: camposInvalidos(entrada.error) });

  try {
    const inventario = await withTenantTx(tenantId, async (tx) => {
      const [criado] = await tx.insert(abInventariosTable).values({
        tenantId,
        locationId: entrada.data.locationId,
        data: entrada.data.data ?? hojeISO(),
        cego: entrada.data.cego ?? true,
        status: "aberto",
        responsavel: req.user?.sub ?? null,
      }).returning();

      const saldos = await tx
        .select({ insumoId: abEstoqueInsumosTable.insumoId, quantidade: abEstoqueInsumosTable.quantidade })
        .from(abEstoqueInsumosTable)
        .where(and(
          eq(abEstoqueInsumosTable.tenantId, tenantId),
          eq(abEstoqueInsumosTable.locationId, entrada.data.locationId),
        ));
      if (saldos.length > 0) {
        const precos = await tx.select({ id: insumosTable.id, preco: insumosTable.precoUnitario }).from(insumosTable)
          .where(and(eq(insumosTable.tenantId, tenantId), inArray(insumosTable.id, saldos.map((item) => item.insumoId))));
        const precoPorId = new Map(precos.map((item) => [item.id, item.preco === null ? null : Number(item.preco)]));
        await tx.insert(abInventarioItensTable).values(saldos.map((saldo) => ({
          tenantId,
          inventarioId: criado!.id,
          insumoId: saldo.insumoId,
          saldoSistema: saldo.quantidade,
          custoUnitario: precoPorId.get(saldo.insumoId) === null || precoPorId.get(saldo.insumoId) === undefined
            ? null
            : String(precoPorId.get(saldo.insumoId)),
          unidade: "g",
        })));
      }
      return criado!;
    });
    return res.status(201).json(inventario);
  } catch (error) {
    console.error("[ab-estoque] criar inventario", error);
    return res.status(500).json({ error: "Não foi possível abrir o inventário" });
  }
});

router.get("/tenants/:tenantId/ab/estoque/inventarios/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const [inventario] = await tx.select().from(abInventariosTable)
        .where(and(eq(abInventariosTable.tenantId, tenantId), eq(abInventariosTable.id, id))).limit(1);
      if (!inventario) return null;
      const itens = await tx.select().from(abInventarioItensTable)
        .where(and(eq(abInventarioItensTable.tenantId, tenantId), eq(abInventarioItensTable.inventarioId, id)));
      const insumos = await tx.select({ id: insumosTable.id, nome: insumosTable.nome, unidade: insumosTable.unidade }).from(insumosTable)
        .where(eq(insumosTable.tenantId, tenantId));
      return { inventario, itens, insumos };
    });
    if (!dados) return res.status(404).json({ error: "Inventário não encontrado" });
    const insumoPorId = new Map(dados.insumos.map((item) => [item.id, item]));
    return res.json({
      inventario: dados.inventario,
      itens: dados.itens.map((item) => ({
        id: item.id,
        insumoId: item.insumoId,
        insumoNome: insumoPorId.get(item.insumoId)?.nome ?? "(insumo removido)",
        unidade: insumoPorId.get(item.insumoId)?.unidade ?? item.unidade,
        // Inventário cego: enquanto não aprovado, o saldo do sistema é omitido.
        saldoSistema: dados.inventario.cego && dados.inventario.status !== "aprovado" ? null : item.saldoSistema,
        saldoContado: item.saldoContado,
        divergencia: dados.inventario.status === "aprovado" ? item.divergencia : null,
        custoUnitario: item.custoUnitario,
      })),
    });
  } catch (error) {
    console.error("[ab-estoque] detalhe inventario", error);
    return res.status(500).json({ error: "Não foi possível carregar o inventário" });
  }
});

router.post("/tenants/:tenantId/ab/estoque/inventarios/:id/contagem", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    itens: z.array(z.object({
      insumoId: z.string().uuid(),
      saldoContado: z.number().min(0).max(100_000_000),
    })).min(1).max(500),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Contagem inválida", fields: camposInvalidos(entrada.error) });

  try {
    const atualizado = await withTenantTx(tenantId, async (tx) => {
      const [inventario] = await tx.select().from(abInventariosTable)
        .where(and(eq(abInventariosTable.tenantId, tenantId), eq(abInventariosTable.id, id)))
        .limit(1);
      if (!inventario) return { erro: "Inventário não encontrado", status: 404 as const };
      if (inventario.status !== "aberto") return { erro: "Inventário não está aberto para contagem", status: 409 as const };

      for (const item of entrada.data.itens) {
        const existente = await tx.select().from(abInventarioItensTable)
          .where(and(
            eq(abInventarioItensTable.tenantId, tenantId),
            eq(abInventarioItensTable.inventarioId, id),
            eq(abInventarioItensTable.insumoId, item.insumoId),
          )).limit(1);
        const saldoSistema = existente[0]?.saldoSistema === null || existente[0]?.saldoSistema === undefined
          ? null
          : Number(existente[0].saldoSistema);
        const divergencia = saldoSistema === null ? null : item.saldoContado - saldoSistema;
        if (existente[0]) {
          await tx.update(abInventarioItensTable)
            .set({ saldoContado: String(item.saldoContado), divergencia: divergencia === null ? null : String(divergencia) })
            .where(eq(abInventarioItensTable.id, existente[0].id));
        } else {
          await tx.insert(abInventarioItensTable).values({
            tenantId,
            inventarioId: id,
            insumoId: item.insumoId,
            saldoSistema: null,
            saldoContado: String(item.saldoContado),
            divergencia: null,
            unidade: "g",
          });
        }
      }
      const [atual] = await tx.update(abInventariosTable)
        .set({ status: "contado", updatedAt: new Date() })
        .where(and(eq(abInventariosTable.tenantId, tenantId), eq(abInventariosTable.id, id)))
        .returning();
      return { inventario: atual };
    });
    if ("erro" in atualizado && atualizado.status !== undefined) return res.status(atualizado.status).json({ error: atualizado.erro });
    return res.json(atualizado.inventario);
  } catch (error) {
    console.error("[ab-estoque] contagem", error);
    return res.status(500).json({ error: "Não foi possível salvar a contagem" });
  }
});

router.post("/tenants/:tenantId/ab/estoque/inventarios/:id/aprovar", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [inventario] = await tx.select().from(abInventariosTable)
        .where(and(eq(abInventariosTable.tenantId, tenantId), eq(abInventariosTable.id, id)))
        .limit(1);
      if (!inventario) return { erro: "Inventário não encontrado", status: 404 as const };
      if (inventario.status !== "contado") return { erro: "Inventário precisa estar contado antes da aprovação", status: 409 as const };

      const itens = await tx.select().from(abInventarioItensTable)
        .where(and(eq(abInventarioItensTable.tenantId, tenantId), eq(abInventarioItensTable.inventarioId, id)));
      let ajustes = 0;
      let valorAjuste = 0;
      for (const item of itens) {
        if (item.divergencia === null || Number(item.divergencia) === 0) continue;
        const divergencia = Number(item.divergencia);
        const unidade = item.unidade as "g" | "ml" | "un";
        const custo = item.custoUnitario === null ? null : Number(item.custoUnitario);
        await registrarMovimento(tx, {
          tenantId,
          locationId: inventario.locationId,
          insumoId: item.insumoId,
          tipo: "inventario",
          direcao: divergencia > 0 ? "entrada" : "saida",
          quantidade: Math.abs(divergencia),
          unidade,
          custoUnitario: custo,
          referencia: inventario.id,
          motivo: `Inventário ${inventario.data}${inventario.cego ? " (cego)" : ""}`,
          createdBy: req.user?.sub ?? null,
        });
        await somarSaldo(tx, tenantId, inventario.locationId, item.insumoId, unidade, divergencia);
        ajustes += 1;
        valorAjuste += divergencia * (custo ?? 0);
      }

      const [aprovado] = await tx.update(abInventariosTable)
        .set({ status: "aprovado", aprovadoPor: req.user?.sub ?? null, aprovadoEm: new Date(), updatedAt: new Date() })
        .where(and(eq(abInventariosTable.tenantId, tenantId), eq(abInventariosTable.id, id)))
        .returning();

      // Snapshot de avaliação do dia para fechar o CMV (inicial/final).
      const saldosAtuais = await tx.select().from(abEstoqueInsumosTable)
        .where(and(eq(abEstoqueInsumosTable.tenantId, tenantId), eq(abEstoqueInsumosTable.locationId, inventario.locationId)));
      const precos = await tx.select({ id: insumosTable.id, preco: insumosTable.precoUnitario }).from(insumosTable)
        .where(eq(insumosTable.tenantId, tenantId));
      const precoPorId = new Map(precos.map((item) => [item.id, item.preco === null ? null : Number(item.preco)]));
      const valor = saldosAtuais.reduce((soma, saldo) => soma + Number(saldo.quantidade) * (precoPorId.get(saldo.insumoId) ?? 0), 0);
      await tx.execute(sql`
        INSERT INTO ab_estoque_avaliacoes (tenant_id, data, location_id, valor_total, origem, observacao, created_by)
        VALUES (${tenantId}, ${inventario.data}, ${inventario.locationId}, ${valor.toFixed(2)}, 'inventario', ${`Inventário ${inventario.id}`}, ${req.user?.sub ?? null})
        ON CONFLICT (tenant_id, data, coalesce(location_id, ''))
        DO UPDATE SET valor_total = EXCLUDED.valor_total, origem = 'inventario', observacao = EXCLUDED.observacao
      `);

      return { inventario: aprovado, ajustes, valorAjuste: Math.round(valorAjuste * 100) / 100 };
    });
    if (resultado.status !== undefined && "erro" in resultado) return res.status(resultado.status).json({ error: resultado.erro });
    return res.json(resultado);
  } catch (error) {
    const mensagem = (error as Error).message;
    if (mensagem.includes("Saldo insuficiente")) {
      return res.status(409).json({ error: "Ajuste deixaria o saldo negativo; revise a contagem." });
    }
    console.error("[ab-estoque] aprovar inventario", error);
    return res.status(500).json({ error: "Não foi possível aprovar o inventário" });
  }
});

// ─── Avaliação de estoque ─────────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/estoque/avaliacoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const avaliacoes = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abEstoqueAvaliacoesTable)
      .where(eq(abEstoqueAvaliacoesTable.tenantId, tenantId))
      .orderBy(desc(abEstoqueAvaliacoesTable.data))
      .limit(60));
    return res.json({ avaliacoes });
  } catch (error) {
    console.error("[ab-estoque] avaliacoes", error);
    return res.status(500).json({ error: "Não foi possível listar as avaliações" });
  }
});

router.post("/tenants/:tenantId/ab/estoque/avaliacoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    data: dataISO.optional(),
    locationId: z.string().uuid().nullable().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Avaliação inválida" });
  const data = entrada.data.data ?? hojeISO();

  try {
    const avaliacao = await withTenantTx(tenantId, async (tx) => {
      const saldos = await tx.select().from(abEstoqueInsumosTable)
        .where(and(
          eq(abEstoqueInsumosTable.tenantId, tenantId),
          ...(entrada.data.locationId ? [eq(abEstoqueInsumosTable.locationId, entrada.data.locationId)] : []),
        ));
      const precos = await tx.select({ id: insumosTable.id, preco: insumosTable.precoUnitario }).from(insumosTable)
        .where(eq(insumosTable.tenantId, tenantId));
      const precoPorId = new Map(precos.map((item) => [item.id, item.preco === null ? null : Number(item.preco)]));
      const faltam = saldos.filter(s => Number(s.quantidade) > 0 && precoPorId.get(s.insumoId) == null);
      if (faltam.length || !saldos.length) return null;
      const valor = saldos.reduce((soma, saldo) => soma + Number(saldo.quantidade) * (precoPorId.get(saldo.insumoId) ?? 0), 0);

      await tx.execute(sql`
        INSERT INTO ab_estoque_avaliacoes (tenant_id, data, location_id, valor_total, origem, created_by, observacao)
        VALUES (${tenantId}, ${data}, ${entrada.data.locationId ?? null}, ${valor.toFixed(2)}, 'snapshot', ${req.user?.sub ?? null}, NULL)
        ON CONFLICT (tenant_id, data, coalesce(location_id, ''))
        DO UPDATE SET valor_total = EXCLUDED.valor_total, origem = 'snapshot', created_by = EXCLUDED.created_by
      `);
      const [linha] = await tx.select().from(abEstoqueAvaliacoesTable)
        .where(and(
          eq(abEstoqueAvaliacoesTable.tenantId, tenantId),
          eq(abEstoqueAvaliacoesTable.data, data),
          entrada.data.locationId
            ? eq(abEstoqueAvaliacoesTable.locationId, entrada.data.locationId)
            : sql`${abEstoqueAvaliacoesTable.locationId} IS NULL`,
        ))
        .limit(1);
      return linha;
    });
    if (!avaliacao) return res.status(409).json({error:"Confira os saldos e preencha os preços dos insumos em estoque antes da avaliação."});
    return res.status(201).json(avaliacao);
  } catch (error) {
    console.error("[ab-estoque] criar avaliacao", error);
    return res.status(500).json({ error: "Não foi possível registrar a avaliação" });
  }
});

export default router;
