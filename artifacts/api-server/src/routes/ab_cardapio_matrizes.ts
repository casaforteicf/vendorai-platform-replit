import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abCardapioItensTable,
  abCardapioMatrizItensTable,
  abCardapioMatrizesTable,
  abCardapiosTable,
  abFichasTecnicasTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { parseMatrizCardapio } from "../lib/ab/matriz-cardapio.js";

const router: IRouter = Router();

/**
 * Importação da matriz semanal de cardápio.
 *
 * Fluxo obrigatório (item 6 da missão): receber → identificar → extrair →
 * estruturar → apontar pendências → prévia → confirmação → gravar com autoria.
 *
 * A prévia é a MESMA função que a gravação usa. Não existe caminho em que o
 * que o operador revisou difira do que foi persistido.
 *
 * A finalidade (almoço/jantar/semana alternada) NÃO é presumida: a matriz
 * nasce com `servico='outro'` e `finalidadeConfirmada=false`. Só depois de
 * confirmação humana ela pode gerar cardápio de um serviço.
 */

const SERVICOS = [
  "cafe_manha",
  "lanche_manha",
  "almoco",
  "lanche_tarde",
  "jantar",
  "refeitorio",
  "evento",
  "outro",
] as const;

const corpoPrevia = z.object({
  texto: z.string().min(1, "Cole o conteúdo da matriz").max(2_000_000),
  nome: z.string().trim().min(1).max(120).optional(),
  origem: z.enum(["upload_markdown", "colagem", "upload_csv", "outra_origem"]).optional(),
  origemNomeArquivo: z.string().trim().max(255).nullable().optional(),
}).strict();

const corpoCriacao = corpoPrevia.extend({
  nome: z.string().trim().min(1).max(120),
  observacao: z.string().trim().max(2000).nullable().optional(),
}).strict();

const corpoEdicao = z.object({
  nome: z.string().trim().min(1).max(120).optional(),
  servico: z.enum(SERVICOS).optional(),
  finalidadeConfirmada: z.boolean().optional(),
  status: z.enum(["rascunho", "confirmada", "arquivada"]).optional(),
  observacao: z.string().trim().max(2000).nullable().optional(),
}).strict();

const corpoVinculo = z.object({
  fichaId: z.string().uuid().nullable().optional(),
  item: z.string().trim().min(1).max(500).optional(),
  tipo: z.string().trim().min(1).max(120).optional(),
  posicao: z.string().trim().max(20).nullable().optional(),
  diaSemana: z.number().int().min(1).max(7).nullable().optional(),
}).strict().refine((valor) => Object.values(valor).some((v) => v !== undefined), {
  message: "Informe ao menos um campo para alterar",
});

const corpoItemNovo = z.object({
  secao: z.enum(["buffet", "churrasco", "saladas", "refeitorio"]),
  posicao: z.string().trim().max(20).nullable().optional(),
  tipo: z.string().trim().min(1).max(120),
  diaSemana: z.number().int().min(1).max(7).nullable().optional(),
  item: z.string().trim().min(1).max(500),
  fichaId: z.string().uuid().nullable().optional(),
}).strict();

const corpoGeracao = z.object({
  data: z.iso.date(),
}).strict();

function hashDocumento(texto: string): string {
  // Normaliza quebra de linha/CRLF: o mesmo arquivo salvo em Windows e Linux
  // tem o mesmo hash e não vira matriz duplicada.
  return createHash("sha256").update(texto.replace(/\r\n/g, "\n")).digest("hex");
}

function detalheMatriz(tx: any, tenantId: string, matrizId: string) {
  return (async () => {
    const [matriz] = await tx
      .select()
      .from(abCardapioMatrizesTable)
      .where(and(eq(abCardapioMatrizesTable.tenantId, tenantId), eq(abCardapioMatrizesTable.id, matrizId)));
    if (!matriz) return null;
    const itens = await tx
      .select()
      .from(abCardapioMatrizItensTable)
      .where(and(eq(abCardapioMatrizItensTable.tenantId, tenantId), eq(abCardapioMatrizItensTable.matrizId, matrizId)))
      .orderBy(asc(abCardapioMatrizItensTable.ordem));
    return { ...matriz, itens };
  })();
}

// GET /tenants/:tenantId/ab/cardapios/matrizes
router.get("/tenants/:tenantId/ab/cardapios/matrizes", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const matrizes = await withTenantTx(tenantId, async (tx) => {
      const lista = await tx
        .select({
          id: abCardapioMatrizesTable.id,
          nome: abCardapioMatrizesTable.nome,
          origem: abCardapioMatrizesTable.origem,
          origemNomeArquivo: abCardapioMatrizesTable.origemNomeArquivo,
          servico: abCardapioMatrizesTable.servico,
          finalidadeConfirmada: abCardapioMatrizesTable.finalidadeConfirmada,
          status: abCardapioMatrizesTable.status,
          versao: abCardapioMatrizesTable.versao,
          observacao: abCardapioMatrizesTable.observacao,
          createdAt: abCardapioMatrizesTable.createdAt,
          confirmadoEm: abCardapioMatrizesTable.confirmadoEm,
        })
        .from(abCardapioMatrizesTable)
        .where(eq(abCardapioMatrizesTable.tenantId, tenantId))
        .orderBy(asc(abCardapioMatrizesTable.nome));

      const contagens = await tx
        .select({
          matrizId: abCardapioMatrizItensTable.matrizId,
          secao: abCardapioMatrizItensTable.secao,
          total: sql<number>`count(*)::int`,
          vinculados: sql<number>`count(${abCardapioMatrizItensTable.fichaId})::int`,
        })
        .from(abCardapioMatrizItensTable)
        .where(eq(abCardapioMatrizItensTable.tenantId, tenantId))
        .groupBy(abCardapioMatrizItensTable.matrizId, abCardapioMatrizItensTable.secao);

      return lista.map((matriz) => {
        const doModelo = contagens.filter((item) => item.matrizId === matriz.id);
        return {
          ...matriz,
          resumo: {
            itens: doModelo.reduce((soma, item) => soma + item.total, 0),
            vinculados: doModelo.reduce((soma, item) => soma + item.vinculados, 0),
            buffet: doModelo.find((item) => item.secao === "buffet")?.total ?? 0,
            churrasco: doModelo.find((item) => item.secao === "churrasco")?.total ?? 0,
            saladas: doModelo.find((item) => item.secao === "saladas")?.total ?? 0,
            refeitorio: doModelo.find((item) => item.secao === "refeitorio")?.total ?? 0,
          },
        };
      });
    });
    return res.json({ matrizes });
  } catch (erro) {
    console.error("[ab-matriz] list", erro);
    return res.status(500).json({ error: "Não foi possível listar as matrizes" });
  }
});

// GET /tenants/:tenantId/ab/cardapios/matrizes/:id
router.get("/tenants/:tenantId/ab/cardapios/matrizes/:id", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  try {
    const matriz = await withTenantTx(tenantId, (tx) => detalheMatriz(tx, tenantId, String(req.params.id)));
    return matriz ? res.json(matriz) : res.status(404).json({ error: "Matriz não encontrada" });
  } catch (erro) {
    console.error("[ab-matriz] get", erro);
    return res.status(500).json({ error: "Não foi possível carregar a matriz" });
  }
});

// POST /tenants/:tenantId/ab/cardapios/matrizes/previa
router.post("/tenants/:tenantId/ab/cardapios/matrizes/previa", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const parsed = corpoPrevia.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Documento inválido", fields: camposInvalidos(parsed.error) });
  try {
    const matriz = parseMatrizCardapio(parsed.data.texto);
    return res.json({
      ...matriz,
      origemHash: hashDocumento(parsed.data.texto),
      // Nada foi gravado: a prévia é só leitura.
      gravado: false,
    });
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : "Não foi possível ler a matriz";
    return res.status(422).json({ error: mensagem });
  }
});

// POST /tenants/:tenantId/ab/cardapios/matrizes
router.post("/tenants/:tenantId/ab/cardapios/matrizes", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const parsed = corpoCriacao.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Matriz inválida", fields: camposInvalidos(parsed.error) });

  let matriz;
  try {
    matriz = parseMatrizCardapio(parsed.data.texto);
  } catch (erro) {
    return res.status(422).json({ error: erro instanceof Error ? erro.message : "Documento inválido" });
  }

  const origemHash = hashDocumento(parsed.data.texto);
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [existente] = await tx
        .select()
        .from(abCardapioMatrizesTable)
        .where(and(eq(abCardapioMatrizesTable.tenantId, tenantId), eq(abCardapioMatrizesTable.origemHash, origemHash)));
      if (existente) {
        const detalhe = await detalheMatriz(tx, tenantId, existente.id);
        return { matriz: detalhe, reutilizada: true };
      }

      const [criada] = await tx
        .insert(abCardapioMatrizesTable)
        .values({
          id: crypto.randomUUID(),
          tenantId,
          nome: parsed.data.nome,
          origem: parsed.data.origem ?? "colagem",
          origemNomeArquivo: parsed.data.origemNomeArquivo ?? null,
          origemHash,
          // Finalidade não presumida — ver comentário do topo.
          servico: "outro",
          finalidadeConfirmada: false,
          status: "rascunho",
          observacao: parsed.data.observacao ?? null,
          createdBy: req.user!.sub,
        })
        .returning();

      await tx.insert(abCardapioMatrizItensTable).values(
        matriz.itens.map((item) => ({
          id: crypto.randomUUID(),
          tenantId,
          matrizId: criada!.id,
          secao: item.secao,
          posicao: item.posicao,
          tipo: item.tipo,
          diaSemana: item.diaSemana,
          item: item.item,
          destinoSobra: item.destinoSobra,
          ordem: item.ordem,
        })),
      );

      return { matriz: await detalheMatriz(tx, tenantId, criada!.id), reutilizada: false };
    });
    return res.status(resultado.reutilizada ? 200 : 201).json({
      ...resultado,
      resumo: matriz.resumo,
      avisos: matriz.avisos,
    });
  } catch (erro) {
    console.error("[ab-matriz] create", erro);
    return res.status(500).json({ error: "Não foi possível gravar a matriz" });
  }
});

// PATCH /tenants/:tenantId/ab/cardapios/matrizes/:id
router.patch("/tenants/:tenantId/ab/cardapios/matrizes/:id", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = corpoEdicao.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Alteração inválida", fields: camposInvalidos(parsed.error) });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [atual] = await tx
        .select()
        .from(abCardapioMatrizesTable)
        .where(and(eq(abCardapioMatrizesTable.tenantId, tenantId), eq(abCardapioMatrizesTable.id, String(req.params.id))));
      if (!atual) return { erro: "nao_encontrada" as const };

      const servico = parsed.data.servico ?? atual.servico;
      const finalidadeConfirmada = parsed.data.finalidadeConfirmada ?? atual.finalidadeConfirmada;
      const status = parsed.data.status ?? atual.status;

      if (finalidadeConfirmada && servico === "outro") {
        return { erro: "servico_pendente" as const };
      }
      if (status === "confirmada" && !finalidadeConfirmada) {
        return { erro: "finalidade_pendente" as const };
      }

      await tx
        .update(abCardapioMatrizesTable)
        .set({
          nome: parsed.data.nome ?? atual.nome,
          servico,
          finalidadeConfirmada,
          status,
          observacao: parsed.data.observacao === undefined ? atual.observacao : parsed.data.observacao,
          confirmadoPor: finalidadeConfirmada && !atual.finalidadeConfirmada ? req.user!.sub : atual.confirmadoPor,
          confirmadoEm: finalidadeConfirmada && !atual.finalidadeConfirmada ? new Date() : atual.confirmadoEm,
          updatedAt: new Date(),
        })
        .where(and(eq(abCardapioMatrizesTable.tenantId, tenantId), eq(abCardapioMatrizesTable.id, atual.id)));

      return { matriz: await detalheMatriz(tx, tenantId, atual.id) };
    });

    if ("erro" in resultado) {
      if (resultado.erro === "nao_encontrada") return res.status(404).json({ error: "Matriz não encontrada" });
      if (resultado.erro === "servico_pendente") {
        return res.status(422).json({ error: "Informe o serviço (almoço, jantar…) antes de confirmar a finalidade da matriz." });
      }
      return res.status(422).json({ error: "Confirme a finalidade antes de marcar a matriz como confirmada." });
    }
    return res.json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] patch", erro);
    return res.status(500).json({ error: "Não foi possível alterar a matriz" });
  }
});

// PATCH /tenants/:tenantId/ab/cardapios/matrizes/:id/itens/:itemId
router.patch("/tenants/:tenantId/ab/cardapios/matrizes/:id/itens/:itemId", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success || !z.string().uuid().safeParse(req.params.itemId).success) {
    return res.status(422).json({ error: "Matriz ou item inválido" });
  }
  const parsed = corpoVinculo.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Vínculo inválido", fields: camposInvalidos(parsed.error) });
  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [item] = await tx
        .select()
        .from(abCardapioMatrizItensTable)
        .where(and(
          eq(abCardapioMatrizItensTable.tenantId, tenantId),
          eq(abCardapioMatrizItensTable.id, String(req.params.itemId)),
          eq(abCardapioMatrizItensTable.matrizId, String(req.params.id)),
        ));
      if (!item) return { erro: "nao_encontrado" as const };

      let ficha: { id: string; nome: string; status: string } | null = null;
      if (parsed.data.fichaId) {
        const [encontrada] = await tx
          .select({ id: abFichasTecnicasTable.id, nome: abFichasTecnicasTable.nome, status: abFichasTecnicasTable.status })
          .from(abFichasTecnicasTable)
          .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), eq(abFichasTecnicasTable.id, parsed.data.fichaId)));
        if (!encontrada) return { erro: "ficha_de_outro_tenant" as const };
        ficha = encontrada;
      }

      const alteracoes: Record<string, unknown> = { updatedAt: new Date() };
      if (parsed.data.fichaId !== undefined) alteracoes.fichaId = parsed.data.fichaId;
      if (parsed.data.item !== undefined) alteracoes.item = parsed.data.item;
      if (parsed.data.tipo !== undefined) alteracoes.tipo = parsed.data.tipo;
      if (parsed.data.posicao !== undefined) alteracoes.posicao = parsed.data.posicao;
      if (parsed.data.diaSemana !== undefined) alteracoes.diaSemana = parsed.data.diaSemana;

      const [atualizado] = await tx
        .update(abCardapioMatrizItensTable)
        .set(alteracoes)
        .where(and(eq(abCardapioMatrizItensTable.tenantId, tenantId), eq(abCardapioMatrizItensTable.id, item.id)))
        .returning();

      return {
        item: atualizado,
        ficha,
        aviso: ficha && ficha.status !== "validada"
          ? `A ficha "${ficha.nome}" está com status "${ficha.status}" e não libera compra até ser validada.`
          : null,
      };
    });
    if ("erro" in resultado) {
      return resultado.erro === "nao_encontrado"
        ? res.status(404).json({ error: "Item não encontrado" })
        : res.status(422).json({ error: "A ficha informada não existe neste hotel" });
    }
    return res.json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] vincular", erro);
    return res.status(500).json({ error: "Não foi possível vincular a ficha" });
  }
});

// POST /tenants/:tenantId/ab/cardapios/matrizes/:id/itens
router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/itens", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = corpoItemNovo.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Item inválido", fields: camposInvalidos(parsed.error) });
  try {
    const item = await withTenantTx(tenantId, async (tx) => {
      const [matriz] = await tx.select({ id: abCardapioMatrizesTable.id }).from(abCardapioMatrizesTable)
        .where(and(eq(abCardapioMatrizesTable.tenantId, tenantId), eq(abCardapioMatrizesTable.id, String(req.params.id))));
      if (!matriz) return null;
      const [max] = await tx.select({ ordem: sql<number>`coalesce(max(${abCardapioMatrizItensTable.ordem}), -1)` })
        .from(abCardapioMatrizItensTable)
        .where(and(eq(abCardapioMatrizItensTable.tenantId, tenantId), eq(abCardapioMatrizItensTable.matrizId, matriz.id)));
      const [criado] = await tx.insert(abCardapioMatrizItensTable).values({
        tenantId,
        matrizId: matriz.id,
        secao: parsed.data.secao,
        posicao: parsed.data.posicao ?? null,
        tipo: parsed.data.tipo,
        diaSemana: parsed.data.diaSemana ?? null,
        item: parsed.data.item,
        fichaId: parsed.data.fichaId ?? null,
        ordem: Number(max?.ordem ?? -1) + 1,
      }).returning();
      return criado;
    });
    if (!item) return res.status(404).json({ error: "Matriz não encontrada" });
    return res.status(201).json({ item });
  } catch (erro) {
    console.error("[ab-matriz] adicionar item", erro);
    return res.status(500).json({ error: "Não foi possível adicionar o item" });
  }
});

// DELETE /tenants/:tenantId/ab/cardapios/matrizes/:id/itens/:itemId
router.delete("/tenants/:tenantId/ab/cardapios/matrizes/:id/itens/:itemId", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success || !z.string().uuid().safeParse(req.params.itemId).success) {
    return res.status(422).json({ error: "Matriz ou item inválido" });
  }
  try {
    const apagado = await withTenantTx(tenantId, async (tx) => {
      const [item] = await tx.delete(abCardapioMatrizItensTable)
        .where(and(
          eq(abCardapioMatrizItensTable.tenantId, tenantId),
          eq(abCardapioMatrizItensTable.id, String(req.params.itemId)),
          eq(abCardapioMatrizItensTable.matrizId, String(req.params.id)),
        )).returning({ id: abCardapioMatrizItensTable.id });
      return item?.id ?? null;
    });
    if (!apagado) return res.status(404).json({ error: "Item não encontrado" });
    return res.status(204).send();
  } catch (erro) {
    console.error("[ab-matriz] remover item", erro);
    return res.status(500).json({ error: "Não foi possível remover o item" });
  }
});

// POST /tenants/:tenantId/ab/cardapios/matrizes/:id/gerar-cardapio
router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/gerar-cardapio", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = corpoGeracao.safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Data inválida", fields: camposInvalidos(parsed.error) });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const matriz = await detalheMatriz(tx, tenantId, String(req.params.id));
      if (!matriz) return { erro: "nao_encontrada" as const };
      if (!matriz.finalidadeConfirmada || matriz.servico === "outro") return { erro: "finalidade_pendente" as const };

      // getUTCDay(): 0=domingo..6=sábado → ISO 1..7.
      const diaSemana = new Date(`${parsed.data.data}T12:00:00Z`).getUTCDay() || 7;
      const doDia = matriz.itens.filter(
        (item: any) => item.diaSemana === diaSemana && item.fichaId,
      );
      const vinculados = new Map<string, any>();
      for (const item of doDia) {
        if (!vinculados.has(item.fichaId)) vinculados.set(item.fichaId, item);
      }
      if (vinculados.size === 0) {
        return {
          erro: "sem_fichas" as const,
          pendentes: matriz.itens
            .filter((item: any) => item.diaSemana === diaSemana)
            .map((item: any) => ({ item: item.item, secao: item.secao, motivo: "Sem ficha técnica vinculada" })),
        };
      }

      const fichas = await tx
        .select({ id: abFichasTecnicasTable.id, nome: abFichasTecnicasTable.nome, status: abFichasTecnicasTable.status })
        .from(abFichasTecnicasTable)
        .where(and(
          eq(abFichasTecnicasTable.tenantId, tenantId),
          inArray(abFichasTecnicasTable.id, [...vinculados.keys()]),
        ));
      const fichaPorId = new Map(fichas.map((ficha) => [ficha.id, ficha]));

      const nome = matriz.nome;
      const [existente] = await tx
        .select({ id: abCardapiosTable.id })
        .from(abCardapiosTable)
        .where(and(
          eq(abCardapiosTable.tenantId, tenantId),
          eq(abCardapiosTable.data, parsed.data.data),
          eq(abCardapiosTable.servico, matriz.servico),
          eq(abCardapiosTable.nome, nome),
        ));
      if (existente) return { erro: "cardapio_existente" as const, cardapioId: existente.id };

      const [cardapio] = await tx
        .insert(abCardapiosTable)
        .values({
          id: crypto.randomUUID(),
          tenantId,
          nome,
          data: parsed.data.data,
          servico: matriz.servico,
          status: "rascunho",
          versao: 1,
          observacao: `Gerado da matriz ${matriz.nome} (${matriz.itens.length} itens no documento).`,
          createdBy: req.user!.sub,
        })
        .returning();

      const itens = [...vinculados.values()].map((item, indice) => {
        const ficha = fichaPorId.get(item.fichaId)!;
        const proteina = item.secao === "churrasco" || /gado|carne|frango|peixe|suíno|cordeiro/i.test(item.tipo);
        return {
          id: crypto.randomUUID(),
          tenantId,
          cardapioId: cardapio!.id,
          fichaId: ficha.id,
          fichaNome: ficha.nome,
          categoria: proteina ? "proteina" : "outro",
          posicao: item.posicao,
          ordem: indice,
        };
      });
      await tx.insert(abCardapioItensTable).values(itens);

      return {
        cardapioId: cardapio!.id,
        servico: matriz.servico,
        data: parsed.data.data,
        criados: itens.length,
        pendentes: matriz.itens
          .filter((item: any) => item.diaSemana === diaSemana && !item.fichaId)
          .map((item: any) => ({ item: item.item, secao: item.secao, motivo: "Sem ficha técnica vinculada" })),
      };
    });

    if ("erro" in resultado) {
      if (resultado.erro === "nao_encontrada") return res.status(404).json({ error: "Matriz não encontrada" });
      if (resultado.erro === "finalidade_pendente") {
        return res.status(422).json({ error: "Confirme o serviço da matriz antes de gerar cardápio." });
      }
      if (resultado.erro === "cardapio_existente") {
        return res.status(409).json({ error: "Já existe cardápio com este nome/data/serviço", cardapioId: resultado.cardapioId });
      }
      return res.status(422).json({
        error: "Nenhum item do dia tem ficha técnica vinculada. Vincule fichas antes de gerar o cardápio.",
        pendentes: resultado.pendentes,
      });
    }
    return res.status(201).json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] gerar", erro);
    return res.status(500).json({ error: "Não foi possível gerar o cardápio" });
  }
});


// POST /tenants/:tenantId/ab/cardapios/matrizes/:id/gerar-periodo
// O cardápio é SEMANAL e repete: gera uma ocorrência por dia do período,
// usando os itens do dia da semana correspondente na matriz.
router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/gerar-periodo", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = z.object({
    dataInicio: z.iso.date(),
    dataFim: z.iso.date(),
    sobrescrever: z.boolean().optional().default(false),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Período inválido", fields: camposInvalidos(parsed.error) });
  if (parsed.data.dataFim < parsed.data.dataInicio) return res.status(422).json({ error: "Data final menor que a inicial" });

  const dias: string[] = [];
  const cursor = new Date(`${parsed.data.dataInicio}T12:00:00Z`);
  const limite = new Date(`${parsed.data.dataFim}T12:00:00Z`);
  while (cursor <= limite && dias.length < 62) {
    dias.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  if (dias.length === 0 || dias.length >= 62) return res.status(422).json({ error: "Período máximo de 62 dias." });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const matriz = await detalheMatriz(tx, tenantId, String(req.params.id));
      if (!matriz) return { erro: "nao_encontrada" as const };
      if (!matriz.finalidadeConfirmada || matriz.servico === "outro") return { erro: "finalidade_pendente" as const };

      const fichas = await tx
        .select({ id: abFichasTecnicasTable.id, nome: abFichasTecnicasTable.nome })
        .from(abFichasTecnicasTable)
        .where(eq(abFichasTecnicasTable.tenantId, tenantId));
      const fichaPorId = new Map(fichas.map((ficha) => [ficha.id, ficha]));

      let criados = 0;
      let pulados = 0;
      const criadas: string[] = [];
      const ignoradas: string[] = [];

      for (const data of dias) {
        const diaSemana = new Date(`${data}T12:00:00Z`).getUTCDay() || 7;
        const porFicha = new Map<string, any>();
        for (const item of matriz.itens) {
          if (item.diaSemana === diaSemana && item.fichaId && !porFicha.has(item.fichaId)) porFicha.set(item.fichaId, item);
        }
        if (porFicha.size === 0) {
          pulados += 1;
          ignoradas.push(`${data}: sem ficha vinculada`);
          continue;
        }

        const [existente] = await tx.select().from(abCardapiosTable).where(and(
          eq(abCardapiosTable.tenantId, tenantId),
          eq(abCardapiosTable.data, data),
          eq(abCardapiosTable.servico, matriz.servico),
          eq(abCardapiosTable.nome, matriz.nome),
        ));
        if (existente) {
          if (!parsed.data.sobrescrever || !["rascunho", "em_revisao"].includes(existente.status)) {
            pulados += 1;
            ignoradas.push(`${data}: já existe (${existente.status})`);
            continue;
          }
          await tx.delete(abCardapioItensTable).where(and(
            eq(abCardapioItensTable.tenantId, tenantId),
            eq(abCardapioItensTable.cardapioId, existente.id),
          ));
          await tx.delete(abCardapiosTable).where(and(
            eq(abCardapiosTable.tenantId, tenantId),
            eq(abCardapiosTable.id, existente.id),
          ));
        }

        const [cardapio] = await tx.insert(abCardapiosTable).values({
          id: crypto.randomUUID(),
          tenantId,
          nome: matriz.nome,
          data,
          servico: matriz.servico,
          status: "rascunho",
          versao: 1,
          observacao: `Gerado da matriz semanal ${matriz.nome} (${data}).`,
          createdBy: req.user!.sub,
        }).returning();

        const itens = [...porFicha.values()].map((item, indice) => {
          const ficha = fichaPorId.get(item.fichaId)!;
          const proteina = item.secao === "churrasco" || /gado|carne|frango|peixe|suíno|cordeiro/i.test(item.tipo);
          return {
            id: crypto.randomUUID(),
            tenantId,
            cardapioId: cardapio!.id,
            fichaId: ficha.id,
            fichaNome: ficha.nome,
            categoria: proteina ? "proteina" : "outro",
            posicao: item.posicao,
            ordem: indice,
          };
        });
        await tx.insert(abCardapioItensTable).values(itens);
        criados += 1;
        criadas.push(data);
      }

      return { criados, pulados, criadas, ignoradas: ignoradas.slice(0, 15), servico: matriz.servico };
    });

    if ("erro" in resultado) {
      if (resultado.erro === "nao_encontrada") return res.status(404).json({ error: "Matriz não encontrada" });
      return res.status(422).json({ error: "Confirme o serviço da matriz antes de gerar os cardápios." });
    }
    return res.status(201).json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] gerar-periodo", erro);
    return res.status(500).json({ error: "Não foi possível gerar os cardápios do período" });
  }
});


// POST /tenants/:tenantId/ab/cardapios/matrizes/:id/gerar-periodo
// O cardápio é SEMANAL e repete: gera uma ocorrência por dia do período,
// usando os itens do dia da semana correspondente na matriz.
router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/gerar-periodo", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = z.object({
    dataInicio: z.iso.date(),
    dataFim: z.iso.date(),
    sobrescrever: z.boolean().optional().default(false),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Período inválido", fields: camposInvalidos(parsed.error) });
  if (parsed.data.dataFim < parsed.data.dataInicio) return res.status(422).json({ error: "Data final menor que a inicial" });

  const dias: string[] = [];
  const cursor = new Date(`${parsed.data.dataInicio}T12:00:00Z`);
  const limite = new Date(`${parsed.data.dataFim}T12:00:00Z`);
  while (cursor <= limite && dias.length < 62) {
    dias.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  if (dias.length === 0 || dias.length >= 62) return res.status(422).json({ error: "Período máximo de 62 dias." });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const matriz = await detalheMatriz(tx, tenantId, String(req.params.id));
      if (!matriz) return { erro: "nao_encontrada" as const };
      if (!matriz.finalidadeConfirmada || matriz.servico === "outro") return { erro: "finalidade_pendente" as const };

      const fichas = await tx
        .select({ id: abFichasTecnicasTable.id, nome: abFichasTecnicasTable.nome })
        .from(abFichasTecnicasTable)
        .where(eq(abFichasTecnicasTable.tenantId, tenantId));
      const fichaPorId = new Map(fichas.map((ficha) => [ficha.id, ficha]));

      let criados = 0;
      let pulados = 0;
      const criadas: string[] = [];
      const ignoradas: string[] = [];

      for (const data of dias) {
        const diaSemana = new Date(`${data}T12:00:00Z`).getUTCDay() || 7;
        const porFicha = new Map<string, any>();
        for (const item of matriz.itens) {
          if (item.diaSemana === diaSemana && item.fichaId && !porFicha.has(item.fichaId)) porFicha.set(item.fichaId, item);
        }
        if (porFicha.size === 0) {
          pulados += 1;
          ignoradas.push(`${data}: sem ficha vinculada`);
          continue;
        }

        const [existente] = await tx.select().from(abCardapiosTable).where(and(
          eq(abCardapiosTable.tenantId, tenantId),
          eq(abCardapiosTable.data, data),
          eq(abCardapiosTable.servico, matriz.servico),
          eq(abCardapiosTable.nome, matriz.nome),
        ));
        if (existente) {
          if (!parsed.data.sobrescrever || !["rascunho", "em_revisao"].includes(existente.status)) {
            pulados += 1;
            ignoradas.push(`${data}: já existe (${existente.status})`);
            continue;
          }
          await tx.delete(abCardapioItensTable).where(and(
            eq(abCardapioItensTable.tenantId, tenantId),
            eq(abCardapioItensTable.cardapioId, existente.id),
          ));
          await tx.delete(abCardapiosTable).where(and(
            eq(abCardapiosTable.tenantId, tenantId),
            eq(abCardapiosTable.id, existente.id),
          ));
        }

        const [cardapio] = await tx.insert(abCardapiosTable).values({
          id: crypto.randomUUID(),
          tenantId,
          nome: matriz.nome,
          data,
          servico: matriz.servico,
          status: "rascunho",
          versao: 1,
          observacao: `Gerado da matriz semanal ${matriz.nome} (${data}).`,
          createdBy: req.user!.sub,
        }).returning();

        const itens = [...porFicha.values()].map((item, indice) => {
          const ficha = fichaPorId.get(item.fichaId)!;
          const proteina = item.secao === "churrasco" || /gado|carne|frango|peixe|suíno|cordeiro/i.test(item.tipo);
          return {
            id: crypto.randomUUID(),
            tenantId,
            cardapioId: cardapio!.id,
            fichaId: ficha.id,
            fichaNome: ficha.nome,
            categoria: proteina ? "proteina" : "outro",
            posicao: item.posicao,
            ordem: indice,
          };
        });
        await tx.insert(abCardapioItensTable).values(itens);
        criados += 1;
        criadas.push(data);
      }

      return { criados, pulados, criadas, ignoradas: ignoradas.slice(0, 15), servico: matriz.servico };
    });

    if ("erro" in resultado) {
      if (resultado.erro === "nao_encontrada") return res.status(404).json({ error: "Matriz não encontrada" });
      return res.status(422).json({ error: "Confirme o serviço da matriz antes de gerar os cardápios." });
    }
    return res.status(201).json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] gerar-periodo", erro);
    return res.status(500).json({ error: "Não foi possível gerar os cardápios do período" });
  }
});


// POST /tenants/:tenantId/ab/cardapios/matrizes/:id/duplicar
// Copia a matriz semanal para outro serviço (ex.: almoço -> jantar). A cópia
// nasce confirmada no serviço escolhido e pode ser editada/vincular fichas
// separadamente, sem alterar a original.
router.post("/tenants/:tenantId/ab/cardapios/matrizes/:id/duplicar", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(req.params.id).success) return res.status(422).json({ error: "Matriz inválida" });
  const parsed = z.object({
    nome: z.string().trim().min(1).max(120),
    servico: z.enum(SERVICOS.filter((servico) => servico !== "outro") as [string, ...string[]]),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(422).json({ error: "Duplicação inválida", fields: camposInvalidos(parsed.error) });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const matriz = await detalheMatriz(tx, tenantId, String(req.params.id));
      if (!matriz) return { erro: "nao_encontrada" as const };
      const [existente] = await tx.select({ id: abCardapioMatrizesTable.id }).from(abCardapioMatrizesTable).where(and(
        eq(abCardapioMatrizesTable.tenantId, tenantId),
        eq(abCardapioMatrizesTable.nome, parsed.data.nome),
      ));
      if (existente) return { erro: "nome_existente" as const };

      const novoId = crypto.randomUUID();
      const [criada] = await tx.insert(abCardapioMatrizesTable).values({
        id: novoId,
        tenantId,
        nome: parsed.data.nome,
        origem: "outra_origem",
        origemNomeArquivo: `duplicada de ${matriz.nome}`,
        origemHash: hashDocumento(`${matriz.origemHash}|${parsed.data.servico}|${novoId}`),
        servico: parsed.data.servico,
        finalidadeConfirmada: true,
        status: "confirmada",
        versao: 1,
        observacao: `Duplicada de "${matriz.nome}" (${matriz.itens.length} itens). Revise antes de usar.`,
        createdBy: req.user!.sub,
        confirmadoPor: req.user!.sub,
        confirmadoEm: new Date(),
      }).returning();

      await tx.insert(abCardapioMatrizItensTable).values(
        matriz.itens.map((item: any) => ({
          id: crypto.randomUUID(),
          tenantId,
          matrizId: criada!.id,
          secao: item.secao,
          posicao: item.posicao,
          tipo: item.tipo,
          diaSemana: item.diaSemana,
          item: item.item,
          destinoSobra: item.destinoSobra,
          fichaId: item.fichaId,
          ordem: item.ordem,
        })),
      );

      return { matriz: await detalheMatriz(tx, tenantId, criada!.id) };
    });

    if ("erro" in resultado) {
      if (resultado.erro === "nao_encontrada") return res.status(404).json({ error: "Matriz não encontrada" });
      return res.status(409).json({ error: "Já existe uma matriz com esse nome." });
    }
    return res.status(201).json(resultado);
  } catch (erro) {
    console.error("[ab-matriz] duplicar", erro);
    return res.status(500).json({ error: "Não foi possível duplicar a matriz" });
  }
});

export default router;
