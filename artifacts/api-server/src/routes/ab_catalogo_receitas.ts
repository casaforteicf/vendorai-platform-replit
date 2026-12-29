import { quantidadeNaUnidadeDoInsumo } from "../lib/ab/comprado-custo.js";
import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abEquipamentosTable,
  abFichaEquipamentosTable,
  abFichaInsumosTable,
  abFichasTecnicasTable,
  insumosTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { escalarReceita, fichaAptaParaCompra } from "../lib/ab/escala-receita.js";

const router: IRouter = Router();

/**
 * Catálogo das 37 fichas técnicas originais (documentos 04 a 40).
 *
 * IMPORTANTE: o documento original não está no repositório. Por isso esta
 * rotina cadastra apenas a IDENTIFICAÇÃO (código, nome, categoria) com status
 * `pendente` e sem ingredientes, pesos ou preços. Isso é deliberado:
 *
 *  - inventar ingrediente/gramatura quebraria a compra e o CMV;
 *  - ficha `pendente` NÃO gera compra automática (ver `fichaAptaParaCompra`);
 *  - quando o PDF original for anexado, a importação existente
 *    (`/restaurante/importacoes`) preenche a ficha e ela pode ser validada.
 *
 * O código é o número do documento (04..40), o que torna a reimportação
 * idempotente: rodar de novo não duplica nem sobrescreve ficha já validada.
 */

export const RECEITAS_ORIGINAIS: ReadonlyArray<{ codigo: string; nome: string; categoria: string }> = [
  { codigo: "04", nome: "Bife a Role – Bracciola", categoria: "carnes_bovinas" },
  { codigo: "05", nome: "Cupim Casquerado", categoria: "carnes_bovinas" },
  { codigo: "06", nome: "Almôndegas", categoria: "carnes_bovinas" },
  { codigo: "07", nome: "Bife Ancho Grelhado", categoria: "carnes_bovinas" },
  { codigo: "08", nome: "Carne de Panela com Mandioca", categoria: "carnes_bovinas" },
  { codigo: "09", nome: "Torresminho Perfeito", categoria: "suinos" },
  { codigo: "10", nome: "Capiau", categoria: "suinos" },
  { codigo: "11", nome: "Polvo Grelhado com Alcachofras", categoria: "peixes_frutos_do_mar" },
  { codigo: "12", nome: "Lula Empanada no Fubá", categoria: "peixes_frutos_do_mar" },
  { codigo: "13", nome: "Moqueca de Dourado", categoria: "peixes_frutos_do_mar" },
  { codigo: "14", nome: "Camarões Grelhados com Manteiga de Ervas e Gengibre", categoria: "peixes_frutos_do_mar" },
  { codigo: "15", nome: "Salmão Grelhado com Molho de Limão", categoria: "peixes_frutos_do_mar" },
  { codigo: "16", nome: "Escabeche de Sardinha", categoria: "peixes_frutos_do_mar" },
  { codigo: "17", nome: "Camarão na Moranga", categoria: "peixes_frutos_do_mar" },
  { codigo: "18", nome: "Jiló Recheado com Creme de Camarões", categoria: "peixes_frutos_do_mar" },
  { codigo: "19", nome: "Iscas de Frango", categoria: "aves" },
  { codigo: "20", nome: "Galinhada", categoria: "aves" },
  { codigo: "21", nome: "Frango à Passarinho", categoria: "aves" },
  { codigo: "22", nome: "Frango com Quiabo", categoria: "aves" },
  { codigo: "23", nome: "Arroz Branco", categoria: "acompanhamentos" },
  { codigo: "24", nome: "Legumes Grelhados", categoria: "acompanhamentos" },
  { codigo: "25", nome: "Legumes Cozidos", categoria: "acompanhamentos" },
  { codigo: "26", nome: "Mandioquinha Assada", categoria: "acompanhamentos" },
  { codigo: "27", nome: "Tempurá de Legumes", categoria: "acompanhamentos" },
  { codigo: "28", nome: "Batatas Rústicas", categoria: "acompanhamentos" },
  { codigo: "29", nome: "Berinjela à Parmeggiana", categoria: "acompanhamentos" },
  { codigo: "30", nome: "Caponatta Clássica", categoria: "acompanhamentos" },
  { codigo: "31", nome: "Batata Gratinada", categoria: "acompanhamentos" },
  { codigo: "32", nome: "Pizza", categoria: "panificacao_massas" },
  { codigo: "33", nome: "Pão de Queijo e Goiabada", categoria: "panificacao_massas" },
  { codigo: "34", nome: "Broa de Milho", categoria: "panificacao_massas" },
  { codigo: "35", nome: "Brownie de Negresco", categoria: "sobremesas" },
  { codigo: "36", nome: "Pudim de Leite no Copinho", categoria: "sobremesas" },
  { codigo: "37", nome: "Pudim de Pão", categoria: "sobremesas" },
  { codigo: "38", nome: "Bolo de Macaxeira", categoria: "sobremesas" },
  { codigo: "39", nome: "Torta de Maçã", categoria: "sobremesas" },
  { codigo: "40", nome: "Profiteroles / Carolinas", categoria: "sobremesas" },
];

router.get("/tenants/:tenantId/ab/catalogo/receitas", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const fichas = await tx
        .select()
        .from(abFichasTecnicasTable)
        .where(and(
          eq(abFichasTecnicasTable.tenantId, tenantId),
          inArray(abFichasTecnicasTable.codigo, RECEITAS_ORIGINAIS.map((item) => item.codigo)),
        ))
        .orderBy(asc(abFichasTecnicasTable.codigo));
      const ids = fichas.map((item) => item.id);
      const insumos = ids.length
        ? await tx.select().from(abFichaInsumosTable).where(and(
            eq(abFichaInsumosTable.tenantId, tenantId),
            inArray(abFichaInsumosTable.fichaId, ids),
          ))
        : [];
      const vinculos = ids.length
        ? await tx.select().from(abFichaEquipamentosTable).where(and(
            eq(abFichaEquipamentosTable.tenantId, tenantId),
            inArray(abFichaEquipamentosTable.fichaId, ids),
          ))
        : [];
      return { fichas, insumos, vinculos };
    });

    const porFicha = new Map<string, typeof dados.insumos>();
    for (const insumo of dados.insumos) {
      const lista = porFicha.get(insumo.fichaId) ?? [];
      lista.push(insumo);
      porFicha.set(insumo.fichaId, lista);
    }

    const fichasPorCodigo = new Map(dados.fichas.map((item) => [item.codigo, item]));
    const itens = RECEITAS_ORIGINAIS.map((original) => {
      const ficha = fichasPorCodigo.get(original.codigo) ?? null;
      const ingredientes = ficha ? porFicha.get(ficha.id) ?? [] : [];
      const equipamentos = ficha ? dados.vinculos.filter((item) => item.fichaId === ficha.id).length : 0;
      const pendencias: string[] = [];
      if (!ficha) pendencias.push("Ficha não cadastrada (documento original ausente).");
      else {
        if (ingredientes.length === 0) pendencias.push("Sem ingredientes mensuráveis.");
        if (!ficha.modoPreparo) pendencias.push("Sem modo de preparo.");
        if (Number(ficha.rendimentoPorcoes) <= 1) pendencias.push("Confirme o rendimento original.");
        if (!(Number(ficha.pesoPorcaoG) > 0)) pendencias.push("Sem peso de porção validado.");
        if (equipamentos === 0) pendencias.push("Sem equipamento associado.");
        if (ficha.status !== "validada") pendencias.push(`Status da ficha: ${ficha.status}.`);
      }
      return {
        codigo: original.codigo,
        nome: original.nome,
        categoria: original.categoria,
        fichaId: ficha?.id ?? null,
        status: ficha?.status ?? "nao_cadastrada",
        ingredientes: ingredientes.length,
        equipamentos,
        pesoPorcaoG: ficha?.pesoPorcaoG ?? null,
        aptaParaCompra: Boolean(ficha && pendencias.length === 0),
        pendencias,
      };
    });

    return res.json({
      total: RECEITAS_ORIGINAIS.length,
      cadastradas: itens.filter((item) => item.fichaId).length,
      validadas: itens.filter((item) => item.status === "validada").length,
      aptasParaCompra: itens.filter((item) => item.aptaParaCompra).length,
      itens,
    });
  } catch (error) {
    console.error("[ab-catalogo] receitas", error);
    return res.status(500).json({ error: "Não foi possível carregar o catálogo de receitas" });
  }
});

router.post("/tenants/:tenantId/ab/catalogo/receitas/importar", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({ sobrescreverNomes: z.boolean().default(false) }).strict().safeParse(req.body ?? {});
  if (!entrada.success) return res.status(422).json({ error: "Corpo inválido" });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const existentes = await tx
        .select()
        .from(abFichasTecnicasTable)
        .where(and(
          eq(abFichasTecnicasTable.tenantId, tenantId),
          inArray(abFichasTecnicasTable.codigo, RECEITAS_ORIGINAIS.map((item) => item.codigo)),
        ));
      const porCodigo = new Map(existentes.map((item) => [item.codigo, item]));
      let criadas = 0;
      let atualizadas = 0;
      let preservadas = 0;

      for (const original of RECEITAS_ORIGINAIS) {
        const existente = porCodigo.get(original.codigo);
        if (!existente) {
          await tx.insert(abFichasTecnicasTable).values({
            tenantId,
            nome: original.nome,
            codigo: original.codigo,
            categoria: original.categoria,
            rendimentoPorcoes: "1",
            status: "pendente",
            ativo: true,
            observacoes: "Cadastro de identificação do documento original. Ingredientes e rendimento precisam ser importados do PDF e validados pelo responsável técnico.",
          });
          criadas += 1;
          continue;
        }
        if (existente.status === "validada") {
          preservadas += 1;
          continue;
        }
        if (entrada.data.sobrescreverNomes) {
          await tx.update(abFichasTecnicasTable)
            .set({ nome: original.nome, categoria: original.categoria, updatedAt: new Date() })
            .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), eq(abFichasTecnicasTable.id, existente.id)));
          atualizadas += 1;
        } else {
          preservadas += 1;
        }
      }

      return { total: RECEITAS_ORIGINAIS.length, criadas, atualizadas, preservadas };
    });
    return res.json(resultado);
  } catch (error) {
    console.error("[ab-catalogo] importar", error);
    return res.status(500).json({ error: "Não foi possível importar o catálogo (ficha homônima já existe?)" });
  }
});

// ─── Escala e validação de ficha ────────────────────────────────────────────

router.post("/tenants/:tenantId/ab/fichas-tecnicas/:id/escala", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    porcoes: z.number().positive().max(1_000_000),
    equipamentoId: z.string().uuid().nullable().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Escala inválida", fields: camposInvalidos(entrada.error) });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [ficha] = await tx.select().from(abFichasTecnicasTable)
        .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), eq(abFichasTecnicasTable.id, id))).limit(1);
      if (!ficha) return null;
      const ingredientes = await tx.select().from(abFichaInsumosTable)
        .where(and(eq(abFichaInsumosTable.tenantId, tenantId), eq(abFichaInsumosTable.fichaId, id)));
      const equipamento = entrada.data.equipamentoId
        ? (await tx.select().from(abEquipamentosTable)
            .where(and(eq(abEquipamentosTable.tenantId, tenantId), eq(abEquipamentosTable.id, entrada.data.equipamentoId)))
            .limit(1))[0] ?? null
        : null;
      const precos = await tx.select({ id: insumosTable.id, unidade: insumosTable.unidade, preco: insumosTable.precoUnitario }).from(insumosTable)
        .where(eq(insumosTable.tenantId, tenantId));
      const precoPorId = new Map(precos.map((item) => [item.id, item.preco === null ? null : Number(item.preco)]));
      return { ficha, ingredientes, equipamento, precoPorId, unidades: new Map(precos.map(x => [x.id, x.unidade])) };
    });
    if (!resultado) return res.status(404).json({ error: "Ficha não encontrada" });

    const escala = escalarReceita({
      id: resultado.ficha.id,
      nome: resultado.ficha.nome,
      rendimentoPorcoes: Number(resultado.ficha.rendimentoPorcoes),
      ingredientes: resultado.ingredientes.map((item) => ({
        id: item.id,
        nome: item.insumoNome,
        unidade: item.unidadeBase as "g" | "ml" | "un",
        quantidadeTotal: Number(item.quantidadePorPorcao) * Number(resultado.ficha.rendimentoPorcoes),
        fatorCorrecao: Number(item.fatorCorrecao),
      })),
    }, entrada.data.porcoes, {
      equipamento: resultado.equipamento
        ? {
            nome: resultado.equipamento.nome,
            porcoesPorLote: resultado.equipamento.capacidadePorCiclo === null ? null : Number(resultado.equipamento.capacidadePorCiclo),
            minutosPorLote: resultado.equipamento.minutosPorCiclo,
          }
        : null,
    });

    // Custo por linha da ficha: quantidade por porção × porções alvo × FC
    // (uma vez). Mesma conta da escala, sem depender do merge por nome.
    const custoPorIngrediente = resultado.ingredientes.map((item) => {
      const tabela = item.insumoId ? resultado.precoPorId.get(item.insumoId) : null;
      const fator = item.insumoId ? quantidadeNaUnidadeDoInsumo(1, item.unidadeBase, resultado.unidades.get(item.insumoId)) : null;
      const preco = tabela == null || fator == null ? null : tabela * fator;
      const bruto = Number(item.quantidadePorPorcao) * entrada.data.porcoes * Number(item.fatorCorrecao || 1);
      return {
        insumoId: item.insumoId,
        insumoNome: item.insumoNome,
        bruto: Math.round(bruto * 1000) / 1000,
        unidade: item.unidadeBase,
        precoUnitario: preco ?? null,
        custo: preco === null || preco === undefined ? null : Math.round(bruto * preco * 100) / 100,
      };
    });
    const custoTotal = custoPorIngrediente.some((item) => item.custo === null)
      ? null
      : Math.round(custoPorIngrediente.reduce((soma, item) => soma + (item.custo ?? 0), 0) * 100) / 100;

    return res.json({
      ficha: { id: resultado.ficha.id, nome: resultado.ficha.nome, status: resultado.ficha.status, rendimentoOriginal: Number(resultado.ficha.rendimentoPorcoes) },
      escala,
      custo: {
        total: custoTotal,
        porPorcao: custoTotal === null ? null : Math.round((custoTotal / entrada.data.porcoes) * 100) / 100,
        ingredientes: custoPorIngrediente,
      },
      compra: resultado.ficha.status !== "validada" || !(Number(resultado.ficha.pesoPorcaoG) > 0) ||
          Number(resultado.ficha.rendimentoPorcoes) <= 1 || !resultado.ficha.modoPreparo || custoTotal === null
        ? { apta: false, motivo: "Confira validação, rendimento, preparo, peso, vínculos e preços da ficha." }
        : fichaAptaParaCompra(escala),
    });
  } catch (error) {
    console.error("[ab-catalogo] escala", error);
    return res.status(500).json({ error: "Não foi possível escalar a receita" });
  }
});

router.post("/tenants/:tenantId/ab/fichas-tecnicas/:id/validar", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [ficha] = await tx.select().from(abFichasTecnicasTable)
        .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), eq(abFichasTecnicasTable.id, id))).limit(1);
      if (!ficha) return { erro: "Ficha não encontrada", status: 404 as const, pendencias: [] as string[] };
      const ingredientes = await tx.select().from(abFichaInsumosTable)
        .where(and(eq(abFichaInsumosTable.tenantId, tenantId), eq(abFichaInsumosTable.fichaId, id)));
      const pendencias: string[] = [];
      if (ingredientes.length === 0) pendencias.push("Sem ingredientes mensuráveis.");
      if (!ficha.modoPreparo) pendencias.push("Sem modo de preparo.");
      if (!ficha.pesoPorcaoG) pendencias.push("Sem peso de porção validado.");
      if (Number(ficha.rendimentoPorcoes) <= 1) pendencias.push("Rendimento original não informado (valor provisório 1).");
      if (pendencias.length > 0) return { erro: "Ficha incompleta para validação", status: 422 as const, pendencias };

      const [validada] = await tx.update(abFichasTecnicasTable)
        .set({ status: "validada", revisaoEm: new Date().toISOString().slice(0, 10), updatedAt: new Date() })
        .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), eq(abFichasTecnicasTable.id, id)))
        .returning();
      return { ficha: validada, pendencias: [] as string[] };
    });
    if (resultado.status !== undefined && "erro" in resultado) return res.status(resultado.status).json({ error: resultado.erro, pendencias: resultado.pendencias });
    return res.json(resultado.ficha);
  } catch (error) {
    console.error("[ab-catalogo] validar", error);
    return res.status(500).json({ error: "Não foi possível validar a ficha" });
  }
});

export default router;
