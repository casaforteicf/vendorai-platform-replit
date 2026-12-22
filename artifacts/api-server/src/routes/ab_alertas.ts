import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abAlertasTable,
  abCardapioItensTable,
  abCardapiosTable,
  abEquipamentosTable,
  abEstoqueAvaliacoesTable,
  abEstoqueSaldosTable,
  abFichasTecnicasTable,
  abOrdensCompraTable,
  abParametrosTable,
  abProducaoOrdensTable,
  abRecebimentosTable,
  abSobrasTable,
  insumosTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { gerarAlertas, type EntradaAlertas } from "../lib/ab/alertas.js";
import { consolidarConfiguracao, numeroParametro } from "../lib/ab/parametros.js";

const router: IRouter = Router();

const dataISO = z.iso.date();

/**
 * Central de alertas: calcula as regras determinísticas, persiste por chave e
 * mantém a situação humana (reconhecido/resolvido/ignorado).
 *
 * O alerta é sempre reproduzível a partir dos dados. Nada aqui é gerado por
 * modelo de linguagem; o Vendi CONSOME esta lista para explicar prioridades.
 */

function hojeISO(): string {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function diasAtras(iso: string, dias: number): string {
  const base = new Date(`${iso}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() - dias);
  return base.toISOString().slice(0, 10);
}

function diasEntre(a: string, b: string): number {
  return Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 86_400_000);
}

async function montarEntrada(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  hoje: string,
): Promise<EntradaAlertas> {
  const parametros = await tx
    .select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
    .from(abParametrosTable)
    .where(eq(abParametrosTable.tenantId, tenantId));
  const config = consolidarConfiguracao(parametros);
  const diasVencimento = numeroParametro(config, "desperdicio.dias_vencimento_alerta") ?? 3;

  const [saldos, insumos, recebimentos, menus, itensMenu, fichas, ordensCompra, producao, equipamentos, sobras, avaliacoes] = await Promise.all([
    tx.select().from(abEstoqueSaldosTable).where(eq(abEstoqueSaldosTable.tenantId, tenantId)),
    tx.select({ id: insumosTable.id, nome: insumosTable.nome, unidade: insumosTable.unidade, preco: insumosTable.precoUnitario })
      .from(insumosTable).where(eq(insumosTable.tenantId, tenantId)),
    tx.select().from(abRecebimentosTable).where(and(
      eq(abRecebimentosTable.tenantId, tenantId),
      eq(abRecebimentosTable.status, "aprovado"),
      gte(abRecebimentosTable.dataValidade, diasAtras(hoje, 1)),
      lte(abRecebimentosTable.dataValidade, new Date(new Date(`${hoje}T12:00:00Z`).getTime() + diasVencimento * 86_400_000).toISOString().slice(0, 10)),
    )).limit(200),
    tx.select().from(abCardapiosTable).where(and(
      eq(abCardapiosTable.tenantId, tenantId),
      eq(abCardapiosTable.ativo, true),
      gte(abCardapiosTable.data, hoje),
      lte(abCardapiosTable.data, new Date(new Date(`${hoje}T12:00:00Z`).getTime() + 7 * 86_400_000).toISOString().slice(0, 10)),
    )),
    tx.select().from(abCardapioItensTable).where(eq(abCardapioItensTable.tenantId, tenantId)),
    tx.select().from(abFichasTecnicasTable).where(eq(abFichasTecnicasTable.tenantId, tenantId)),
    tx.select().from(abOrdensCompraTable).where(and(
      eq(abOrdensCompraTable.tenantId, tenantId),
      inArray(abOrdensCompraTable.status, ["aprovada", "pendente_entrega", "parcialmente_recebida"]),
    )),
    tx.select().from(abProducaoOrdensTable).where(and(
      eq(abProducaoOrdensTable.tenantId, tenantId),
      eq(abProducaoOrdensTable.data, hoje),
    )),
    tx.select().from(abEquipamentosTable).where(and(eq(abEquipamentosTable.tenantId, tenantId), eq(abEquipamentosTable.ativo, true))),
    tx.select().from(abSobrasTable).where(and(
      eq(abSobrasTable.tenantId, tenantId),
      gte(abSobrasTable.data, diasAtras(hoje, 7)),
    )),
    tx.select().from(abEstoqueAvaliacoesTable)
      .where(and(eq(abEstoqueAvaliacoesTable.tenantId, tenantId), lte(abEstoqueAvaliacoesTable.data, hoje)))
      .orderBy(desc(abEstoqueAvaliacoesTable.data))
      .limit(2),
  ]);

  const insumoPorId = new Map(insumos.map((item) => [item.id, item]));
  const fichaPorId = new Map(fichas.map((item) => [item.id, item]));

  const estoque = saldos
    .filter((saldo) => Number(saldo.estoqueMinimo) > 0 || Number(saldo.pontoPedido) > 0)
    .map((saldo) => ({
      insumoNome: insumoPorId.get(saldo.insumoId)?.nome ?? "(insumo removido)",
      disponivel: Number(saldo.saldoAtual),
      minimo: Number(saldo.estoqueMinimo),
      unidade: saldo.unidade,
    }));

  const vencimentos = recebimentos.map((item) => ({
    produtoNome: item.insumoId
      ? insumoPorId.get(item.insumoId)?.nome ?? item.lote
      : item.lote,
    validade: item.dataValidade,
    diasParaVencer: diasEntre(hoje, item.dataValidade),
  }));

  const cardapiosSemFicha = menus.flatMap((menu) => {
    const itens = itensMenu.filter((item) => item.cardapioId === menu.id);
    const invalidos = itens.filter((item) => {
      const ficha = fichaPorId.get(item.fichaId);
      return !ficha || ficha.status === "pendente" || ficha.status === "rascunho" || Number(ficha.rendimentoPorcoes) <= 0;
    });
    return invalidos.length > 0 ? [{ data: menu.data, servico: menu.servico }] : [];
  });

  const comprasAtrasadas = ordensCompra
    .filter((ordem) => ordem.dataEntregaPrevista && ordem.dataEntregaPrevista < hoje)
    .map((ordem) => ({
      fornecedor: ordem.fornecedor ?? null,
      dataPrevista: ordem.dataEntregaPrevista!,
      diasAtraso: diasEntre(ordem.dataEntregaPrevista!, hoje),
    }));

  const equipamentosSobrecarregados = equipamentos.map((equipamento) => {
    const minutos = producao
      .filter((ordem) => ordem.equipamentoId === equipamento.id && ordem.fimPrevisto)
      .reduce((soma, ordem) => soma + Math.round((ordem.fimPrevisto!.getTime() - ordem.inicioPrevisto.getTime()) / 60_000), 0);
    const inicio = String(config.valores["producao.janela_inicio"] ?? "06:00");
    const fim = String(config.valores["producao.janela_fim"] ?? "23:00");
    const minutosJanela = Math.max(1, (Number(fim.slice(0, 2)) * 60 + Number(fim.slice(3))) - (Number(inicio.slice(0, 2)) * 60 + Number(inicio.slice(3))));
    return { nome: equipamento.nome, ocupacaoPercentual: Math.round((minutos / minutosJanela) * 1000) / 10 };
  });

  const precoPorInsumo = new Map(insumos.map((item) => [item.id, item.preco === null ? null : Number(item.preco)]));
  const desperdicioKg = sobras.reduce((soma, item) => soma + Number(item.pesoKg), 0);
  const desperdicioCusto = sobras.reduce((soma, item) => {
    if (item.custoUnitario !== null && item.custoUnitario !== undefined) return soma + Number(item.pesoKg) * Number(item.custoUnitario);
    if (!item.insumoId) return soma;
    const preco = precoPorInsumo.get(item.insumoId);
    const unidade = insumoPorId.get(item.insumoId)?.unidade ?? "";
    return preco === null || preco === undefined ? soma : unidade === "g" || unidade === "ml" ? soma + Number(item.pesoKg) * 1000 * preco : soma;
  }, 0);

  const metaKg = numeroParametro(config, "desperdicio.meta_kg");
  const metaCusto = numeroParametro(config, "desperdicio.meta_custo");
  const metaCmv = numeroParametro(config, "cmv.meta_percentual");

  // CMV estimado entre os dois últimos snapshots (se existirem).
  let cmv: EntradaAlertas["cmv"] = null;
  const [atual, anterior] = avaliacoes;
  if (atual && anterior) {
    const compras = await tx.select({ quantidade: abRecebimentosTable.quantidade, insumoId: abRecebimentosTable.insumoId })
      .from(abRecebimentosTable)
      .where(and(
        eq(abRecebimentosTable.tenantId, tenantId),
        eq(abRecebimentosTable.status, "aprovado"),
        gte(abRecebimentosTable.createdAt, new Date(`${anterior.data}T00:00:00Z`)),
        lte(abRecebimentosTable.createdAt, new Date(`${atual.data}T23:59:59Z`)),
      ));
    // O CMV em valor depende de snapshots + compras; o alerta compara o
    // PERCENTUAL com a meta, que exige receita atribuível. Sem receita
    // configurada o percentual fica "não apurado" — não inventamos alerta.
    const comprasValor = compras.reduce((soma, item) => {
      const preco = item.insumoId ? precoPorInsumo.get(item.insumoId) : null;
      return preco === null || preco === undefined ? soma : soma + Number(item.quantidade) * preco;
    }, 0);
    const cmvValor = Number(anterior.valorTotal) + comprasValor - Number(atual.valorTotal);
    cmv = { real: null, meta: metaCmv };
    void cmvValor;
  } else if (metaCmv !== null) {
    cmv = { real: null, meta: metaCmv };
  }

  return {
    hoje,
    estoque,
    vencimentos,
    cmv,
    desperdicio: { custo: Math.round(desperdicioCusto * 100) / 100, metaCusto, kg: Math.round(desperdicioKg * 1000) / 1000, metaKg },
    cardapiosSemFicha,
    comprasAtrasadas,
    equipamentosSobrecarregados,
    equipe: [],
    producaoAcimaDaNecessidade: [],
    receitasCustoElevado: [],
    dadosInconsistentes: fichas
      .filter((ficha) => ficha.status === "pendente" || ficha.status === "rascunho")
      .slice(0, 20)
      .map((ficha) => ({ descricao: `Ficha "${ficha.nome}" em ${ficha.status} — não pode gerar compra`, origem: "fichas" })),
  };
}

router.post("/tenants/:tenantId/ab/alertas/recalcular", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const hoje = hojeISO();
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const entrada = await montarEntrada(tx, tenantId, hoje);
      const alertas = gerarAlertas(entrada);
      let novos = 0;
      let atualizados = 0;
      for (const alerta of alertas) {
        const prazo = new Date(new Date(`${hoje}T12:00:00Z`).getTime() + alerta.prazoDias * 86_400_000).toISOString().slice(0, 10);
        const existente = await tx.select({ id: abAlertasTable.id }).from(abAlertasTable)
          .where(and(eq(abAlertasTable.tenantId, tenantId), eq(abAlertasTable.chave, alerta.chave)))
          .limit(1);
        if (existente[0]) {
          await tx.update(abAlertasTable).set({
            origem: alerta.origem,
            gravidade: alerta.gravidade,
            titulo: alerta.titulo,
            detalhe: alerta.detalhe,
            recomendacao: alerta.recomendacao,
            prazoEm: prazo,
            evidencias: alerta.evidencias,
            ultimaDeteccao: new Date(),
            atualizadoEm: new Date(),
          }).where(eq(abAlertasTable.id, existente[0].id));
          atualizados += 1;
        } else {
          await tx.insert(abAlertasTable).values({
            tenantId,
            chave: alerta.chave,
            origem: alerta.origem,
            gravidade: alerta.gravidade,
            titulo: alerta.titulo,
            detalhe: alerta.detalhe,
            responsavel: alerta.responsavelSugerido,
            recomendacao: alerta.recomendacao,
            prazoEm: prazo,
            situacao: "aberto",
            evidencias: alerta.evidencias,
          });
          novos += 1;
        }
      }
      return { detectados: alertas.length, novos, atualizados };
    });
    return res.json(resultado);
  } catch (error) {
    console.error("[ab-alertas] recalcular", error);
    return res.status(500).json({ error: "Não foi possível recalcular os alertas" });
  }
});

router.get("/tenants/:tenantId/ab/alertas", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    situacao: z.enum(["aberto", "reconhecido", "resolvido", "ignorado"]).optional(),
    gravidade: z.enum(["critico", "alto", "medio", "baixo"]).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });
  try {
    const alertas = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abAlertasTable)
      .where(and(
        eq(abAlertasTable.tenantId, tenantId),
        ...(filtro.data.situacao ? [eq(abAlertasTable.situacao, filtro.data.situacao)] : []),
        ...(filtro.data.gravidade ? [eq(abAlertasTable.gravidade, filtro.data.gravidade)] : []),
      ))
      .orderBy(desc(abAlertasTable.ultimaDeteccao))
      .limit(300));
    const ordemGravidade: Record<string, number> = { critico: 0, alto: 1, medio: 2, baixo: 3 };
    return res.json({
      alertas: alertas.sort((a, b) => (ordemGravidade[a.gravidade] ?? 9) - (ordemGravidade[b.gravidade] ?? 9)),
      geradoEm: new Date().toISOString(),
      metodo: "regras determinísticas; a situação é humana e auditável",
    });
  } catch (error) {
    console.error("[ab-alertas] listar", error);
    return res.status(500).json({ error: "Não foi possível listar os alertas" });
  }
});

router.patch("/tenants/:tenantId/ab/alertas/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    situacao: z.enum(["aberto", "reconhecido", "resolvido", "ignorado"]).optional(),
    responsavel: z.string().trim().max(120).nullable().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Atualização inválida", fields: camposInvalidos(entrada.error) });
  try {
    const [alerta] = await withTenantTx(tenantId, async (tx) => tx.update(abAlertasTable)
      .set({
        ...(entrada.data.situacao ? { situacao: entrada.data.situacao } : {}),
        ...(entrada.data.responsavel !== undefined ? { responsavel: entrada.data.responsavel } : {}),
        atualizadoPor: req.user?.sub ?? null,
        atualizadoEm: new Date(),
      })
      .where(and(eq(abAlertasTable.tenantId, tenantId), eq(abAlertasTable.id, id)))
      .returning());
    if (!alerta) return res.status(404).json({ error: "Alerta não encontrado" });
    return res.json(alerta);
  } catch (error) {
    console.error("[ab-alertas] atualizar", error);
    return res.status(500).json({ error: "Não foi possível atualizar o alerta" });
  }
});

export default router;
