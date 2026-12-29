import { camposCardapio, documentoAgenda, agendaDisponivel } from "../lib/ab/agenda-coluna.js";
import { alinharPrevisoes, doHotel, usaOcupacaoDoDia } from "../lib/ab/ocupacao-aj.js";
import { isDeepStrictEqual } from "node:util";
import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abFichaInsumosTable, insumosTable, abBriffingPrevisoesTable,
  AB_CATEGORIAS_ITEM_CARDAPIO,
  AB_SERVICOS_CARDAPIO,
  abCardapioItensTable,
  abCardapiosTable,
  abFichasTecnicasTable,
} from "@workspace/db";
import {
  abAllowed, tenantEscritaAb,
  camposInvalidos,
  isForeignKeyViolation,
  isUniqueViolation,
  withTenantTx,
} from "../lib/ab/escopo.js";

const router: IRouter = Router();

class CardapioValidationError extends Error {}

/**
 * A&B — cardápios por data/serviço (AB-10).
 *
 * O cardápio liga a ficha técnica (como produzir) à operação do dia (o que
 * servir e quantas porções por hóspede). O nome da ficha é gravado como
 * snapshot no item; renomear a ficha depois não reescreve cardápios passados.
 */

const dataISO = z.iso.date();

const itemDoCorpo = z
  .object({
    fichaId: z.string().uuid(),
    porcoesPorPax: z
      .union([z.string(), z.number()])
      .transform((valor) => String(valor))
      .pipe(z.string().regex(/^\d+(\.\d+)?$/).refine((valor) => Number(valor) > 0, "Deve ser maior que zero")
          .refine((valor) => Number(valor) <= 20, "Porções por hóspede não pode passar de 20"))
      .optional(),
    categoria: z.enum(AB_CATEGORIAS_ITEM_CARDAPIO).optional(),
    percentualRateio: z.union([z.string(), z.number()]).nullable().optional(),
    ordem: z.number().int().min(0).optional(),
    observacao: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

const corpoCriacao = z
  .object({
    nome: z.string().trim().min(1).max(120),
    data: dataISO,
    servico: z.enum(AB_SERVICOS_CARDAPIO),
    ativo: z.boolean().optional(),
    observacao: z.string().trim().max(2000).nullable().optional(),
    itens: z.array(itemDoCorpo).min(1, "Informe pelo menos um prato").max(200),
  })
  .strict();

// Somente a criação explicitamente inativa admite um cabeçalho sem pratos.
// PATCH mantém a lista mínima para não apagar um menu ao renomeá-lo.
const entradaNovoMenu = z.union([
  corpoCriacao,
  corpoCriacao.extend({ ativo: z.literal(false), itens: z.array(itemDoCorpo).length(0) }),
]);
const corpoEdicao = corpoCriacao.partial().strict();

/** Fichas usadas pelo cardápio, na ordem do corpo e sem repetição. */
function fichasUnicas(itens: Array<{ fichaId: string }>): string[] {
  return [...new Set(itens.map((item) => item.fichaId))];
}

async function carregarFichas(
  tx: any,
  tenantId: string,
  fichaIds: string[],
): Promise<Map<string, { id: string; nome: string }>> {
  if (fichaIds.length === 0) return new Map();
  const fichas = await tx
    .select({ id: abFichasTecnicasTable.id, nome: abFichasTecnicasTable.nome })
    .from(abFichasTecnicasTable)
    .where(
      and(
        eq(abFichasTecnicasTable.tenantId, tenantId),
        inArray(abFichasTecnicasTable.id, fichaIds),
      ),
    );
  return new Map(fichas.map((ficha: { id: string; nome: string }) => [ficha.id, ficha]));
}

function itensParaGravar(
  tenantId: string,
  cardapioId: string,
  itens: Array<{
    fichaId: string;
    porcoesPorPax?: string;
    categoria?: (typeof AB_CATEGORIAS_ITEM_CARDAPIO)[number];
    percentualRateio?: string | number | null;
    ordem?: number;
    observacao?: string | null;
  }>,
  fichas: Map<string, { id: string; nome: string }>,
) {
  return itens.map((item, index) => ({
    tenantId,
    cardapioId,
    fichaId: item.fichaId,
    fichaNome: fichas.get(item.fichaId)!.nome,
    categoria: item.categoria ?? "outro",
    percentualRateio: item.categoria === "outro" || item.percentualRateio === null || item.percentualRateio === undefined
      ? null
      : String(item.percentualRateio),
    porcoesPorPax: item.porcoesPorPax ?? "1",
    ordem: item.ordem ?? index,
    observacao: item.observacao ?? null,
  }));
}

function respostaDetalhe(cardapio: any, itens: any[]) {
  return { ...cardapio, itens };
}

// ── GET /tenants/:tenantId/ab/cardapios?data=&servico= ───────────────────────
router.get("/tenants/:tenantId/ab/cardapios", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });

  const filtros = z
    .object({
      data: dataISO.optional(),
      servico: z.enum(AB_SERVICOS_CARDAPIO).optional(),
      incluirInativos: z.enum(["true", "false"]).optional(),
    })
    .safeParse(req.query);
  if (!filtros.success) {
    return res.status(422).json({ error: "Filtros inválidos", fields: camposInvalidos(filtros.error) });
  }

  try {
    const cardapios = await withTenantTx(tenantId, async (tx) => {
      const condicoes = [eq(abCardapiosTable.tenantId, tenantId)];
      if (filtros.data.data) condicoes.push(eq(abCardapiosTable.data, filtros.data.data));
      if (filtros.data.servico) condicoes.push(eq(abCardapiosTable.servico, filtros.data.servico));
      if (filtros.data.incluirInativos !== "true") condicoes.push(eq(abCardapiosTable.ativo, true));

      const menus = await tx
        .select(camposCardapio)
        .from(abCardapiosTable)
        .where(and(...condicoes))
        .orderBy(asc(abCardapiosTable.data), asc(abCardapiosTable.servico), asc(abCardapiosTable.nome));

      const ids = menus.map((menu) => menu.id);
      const itens = ids.length
        ? await tx
            .select()
            .from(abCardapioItensTable)
            .where(
              and(
                eq(abCardapioItensTable.tenantId, tenantId),
                inArray(abCardapioItensTable.cardapioId, ids),
              ),
            )
            .orderBy(asc(abCardapioItensTable.ordem), asc(abCardapioItensTable.fichaNome))
        : [];

      return menus.map((menu) => respostaDetalhe(menu, itens.filter((item) => item.cardapioId === menu.id)));
    });
    return res.json({ cardapios });
  } catch (erro) {
    console.error("[ab-cardapios] list", erro);
    return res.status(500).json({ error: "Não foi possível listar os cardápios" });
  }
});

// ── GET /tenants/:tenantId/ab/cardapios/:id ─────────────────────────────────
router.get("/tenants/:tenantId/ab/cardapios/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const cardapioId = String(req.params.id);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(cardapioId).success) {
    return res.status(422).json({ error: "Cardápio inválido" });
  }

  try {
    const detalhe = await withTenantTx(tenantId, async (tx) => {
      const [cardapio] = await tx
        .select(camposCardapio)
        .from(abCardapiosTable)
        .where(and(eq(abCardapiosTable.tenantId, tenantId), eq(abCardapiosTable.id, cardapioId)));
      if (!cardapio) return null;
      const itens = await tx
        .select()
        .from(abCardapioItensTable)
        .where(
          and(
            eq(abCardapioItensTable.tenantId, tenantId),
            eq(abCardapioItensTable.cardapioId, cardapioId),
          ),
        )
        .orderBy(asc(abCardapioItensTable.ordem), asc(abCardapioItensTable.fichaNome));
      return respostaDetalhe(cardapio, itens);
    });
    return detalhe ? res.json(detalhe) : res.status(404).json({ error: "Cardápio não encontrado" });
  } catch (erro) {
    console.error("[ab-cardapios] get", erro);
    return res.status(500).json({ error: "Não foi possível carregar o cardápio" });
  }
});

// ── POST /tenants/:tenantId/ab/cardapios ────────────────────────────────────
router.post("/tenants/:tenantId/ab/cardapios", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });

  const parsed = entradaNovoMenu.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({ error: "Cardápio inválido", fields: camposInvalidos(parsed.error) });
  }
  const fichaIds = fichasUnicas(parsed.data.itens);
  if (fichaIds.length !== parsed.data.itens.length) {
    return res.status(422).json({ error: "A mesma ficha não pode aparecer duas vezes no cardápio" });
  }

  try {
    const criado = await withTenantTx(tenantId, async (tx) => {
      const fichas = await carregarFichas(tx, tenantId, fichaIds);
      const faltando = fichaIds.filter((id) => !fichas.has(id));
      if (faltando.length > 0) {
        return { erro: `Ficha não encontrada neste hotel: ${faltando.join(", ")}` };
      }

      const [cardapio] = await tx
        .insert(abCardapiosTable)
        .values({
          tenantId,
          nome: parsed.data.nome,
          data: parsed.data.data,
          servico: parsed.data.servico,
          ativo: parsed.data.ativo ?? true,
          ...(fichaIds.length === 0 ? { status: "rascunho" as const } : {}),
          observacao: parsed.data.observacao ?? null,
          createdBy: req.user!.sub,
        })
        .returning();

      if (!fichaIds.length) return respostaDetalhe(cardapio, []);
      const itens = await tx
        .insert(abCardapioItensTable)
        .values(itensParaGravar(tenantId, cardapio!.id, parsed.data.itens, fichas))
        .returning();

      return respostaDetalhe(cardapio, itens.sort((a, b) => a.ordem - b.ordem));
    });

    if ("erro" in criado) return res.status(422).json({ error: criado.erro });
    return res.status(201).json(criado);
  } catch (erro) {
    if (isUniqueViolation(erro)) {
      return res.status(409).json({ error: "Já existe um cardápio com esse nome para esta data e serviço" });
    }
    if (isForeignKeyViolation(erro)) {
      return res.status(422).json({ error: "Ficha ou usuário não pertence a este hotel" });
    }
    console.error("[ab-cardapios] create", erro);
    return res.status(500).json({ error: "Não foi possível criar o cardápio" });
  }
});

// ── PATCH /tenants/:tenantId/ab/cardapios/:id ───────────────────────────────
router.patch("/tenants/:tenantId/ab/cardapios/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const cardapioId = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(cardapioId).success) {
    return res.status(422).json({ error: "Cardápio inválido" });
  }
  const parsed = corpoEdicao.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({ error: "Cardápio inválido", fields: camposInvalidos(parsed.error) });
  }
  if (Object.keys(parsed.data).length === 0) {
    return res.status(422).json({ error: "Nada para atualizar" });
  }
  if (parsed.data.itens) {
    const fichaIds = fichasUnicas(parsed.data.itens);
    if (fichaIds.length !== parsed.data.itens.length) {
      return res.status(422).json({ error: "A mesma ficha não pode aparecer duas vezes no cardápio" });
    }
  }

  try {
    const atualizado = await withTenantTx(tenantId, async (tx) => {
      const [existente] = await tx
        .select(camposCardapio)
        .from(abCardapiosTable)
        .where(and(eq(abCardapiosTable.tenantId, tenantId), eq(abCardapiosTable.id, cardapioId))).for("update");
      if (!existente) return null;
      if(existente.agendaDia)throw new CardapioValidationError("Edite este evento em Operação do dia.");

      // Valida as fichas ANTES de qualquer escrita: retornar erro no meio da
      // transação sem lançar exceção faria o COMMIT gravar o cabeçalho órfão.
      let fichasParaItens: Map<string, { id: string; nome: string }> | null = null;
      if (parsed.data.itens) {
        const fichaIds = fichasUnicas(parsed.data.itens);
        fichasParaItens = await carregarFichas(tx, tenantId, fichaIds);
        const faltando = fichaIds.filter((id) => !fichasParaItens!.has(id));
        if (faltando.length > 0) {
          throw new CardapioValidationError(`Ficha não encontrada neste hotel: ${faltando.join(", ")}`);
        }
      }

      const alteracoes: Record<string, unknown> = {matrizSerieId:null};
      if (parsed.data.nome !== undefined) alteracoes.nome = parsed.data.nome;
      if (parsed.data.data !== undefined) alteracoes.data = parsed.data.data;
      if (parsed.data.servico !== undefined) alteracoes.servico = parsed.data.servico;
      if (parsed.data.ativo !== undefined) alteracoes.ativo = parsed.data.ativo;
      if (parsed.data.observacao !== undefined) alteracoes.observacao = parsed.data.observacao;

      let cardapio: typeof abCardapiosTable.$inferSelect | undefined = existente;
      if (Object.keys(alteracoes).length > 0) {
        [cardapio] = await tx
          .update(abCardapiosTable)
          .set(alteracoes)
          .where(and(eq(abCardapiosTable.tenantId, tenantId), eq(abCardapiosTable.id, cardapioId)))
          .returning();
      }

      if (parsed.data.itens && fichasParaItens) {
        const anteriores = await tx
          .delete(abCardapioItensTable)
          .where(
            and(
              eq(abCardapioItensTable.tenantId, tenantId),
              eq(abCardapioItensTable.cardapioId, cardapioId),
            ),
          )
          .returning({ fichaId: abCardapioItensTable.fichaId, modeloItemId: abCardapioItensTable.modeloItemId });
        const modeloPorFicha = new Map(anteriores.map((item) => [item.fichaId, item.modeloItemId]));
        await tx
          .insert(abCardapioItensTable)
          .values(itensParaGravar(tenantId, cardapioId, parsed.data.itens, fichasParaItens).map((item) => ({
            ...item,
            modeloItemId: modeloPorFicha.get(item.fichaId) ?? null,
          })));
      }

      const itens = await tx
        .select()
        .from(abCardapioItensTable)
        .where(
          and(
            eq(abCardapioItensTable.tenantId, tenantId),
            eq(abCardapioItensTable.cardapioId, cardapioId),
          ),
        )
        .orderBy(asc(abCardapioItensTable.ordem), asc(abCardapioItensTable.fichaNome));
      if (parsed.data.ativo === true && !itens.length) {
        throw new CardapioValidationError("Adicione um prato antes de ativar o cardápio.");
      }
      return respostaDetalhe(cardapio, itens);
    });

    if (!atualizado) return res.status(404).json({ error: "Cardápio não encontrado" });
    return res.json(atualizado);
  } catch (erro) {
    if (erro instanceof CardapioValidationError) {
      return res.status(422).json({ error: erro.message });
    }
    if (isUniqueViolation(erro)) {
      return res.status(409).json({ error: "Já existe um cardápio com esse nome para esta data e serviço" });
    }
    console.error("[ab-cardapios] update", erro);
    return res.status(500).json({ error: "Não foi possível atualizar o cardápio" });
  }
});

// ── DELETE /tenants/:tenantId/ab/cardapios/:id ──────────────────────────────
router.delete("/tenants/:tenantId/ab/cardapios/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const cardapioId = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  if (!z.string().uuid().safeParse(cardapioId).success) {
    return res.status(422).json({ error: "Cardápio inválido" });
  }
  try {
    const removido = await withTenantTx(tenantId, async (tx) => (
      await tx
        .delete(abCardapiosTable)
        .where(and(isNull(documentoAgenda),eq(abCardapiosTable.tenantId, tenantId), eq(abCardapiosTable.id, cardapioId)))
        .returning({ id: abCardapiosTable.id })
    ).length > 0);
    return removido ? res.status(204).send() : res.status(404).json({ error: "Cardápio não encontrado" });
  } catch (erro) {
    console.error("[ab-cardapios] delete", erro);
    return res.status(500).json({ error: "Não foi possível excluir o cardápio" });
  }
});


// O documento é o retrato do evento, inclusive os preços negociados para esta data.
// As linhas normais continuam disponíveis para a produção e o planejamento de compras.
const nomeAgenda=z.string().trim().min(1).max(120);
const pratoAgenda=z.object({
  nome:nomeAgenda, grupo:nomeAgenda, percentual:z.number().nonnegative().max(2000).multipleOf(0.1),
  preparo:z.string().max(5000).default(""),
  insumos:z.array(z.object({
    id:z.string().min(1).max(120).nullable(),nome:nomeAgenda,
    gramas:z.number().positive().max(1000000).multipleOf(0.0001),
    preco:z.number().nonnegative().max(1000000).nullable()
  }).strict()).max(100).refine(xs=>new Set(xs.map(i=>i.nome.toLowerCase())).size===xs.length)
}).strict();
const menuAgenda=z.object({
  nome:nomeAgenda,grupos:z.array(nomeAgenda).min(1).max(60),pratos:z.array(pratoAgenda).max(150)
}).strict().refine(m=>new Set(m.grupos).size===m.grupos.length && m.pratos.every(p=>m.grupos.includes(p.grupo)));
export const entradaAgenda=z.object({
  id:z.uuid().optional(), atualizado:z.iso.datetime().optional(),
  data:dataISO,servico:z.enum(AB_SERVICOS_CARDAPIO),evento:nomeAgenda,
  hora:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  base:z.number().min(0).max(100000),ativo:z.boolean(),
  menu:menuAgenda,alternativas:z.array(menuAgenda).max(30),
  origemImportacao:z.boolean().optional(),
  arquivar:z.boolean().optional()
}).strict().refine(x=>!!x.id===!!x.atualizado && (!x.arquivar || (!!x.id&&!x.ativo)) &&
  (!x.ativo || (x.menu.pratos.length>0 && x.base>0 && x.menu.pratos.every(p=>p.percentual>0&&p.insumos.length>0))));
router.get("/tenants/:tenantId/ab/agenda-dia", async(req,res)=>{
  const tenantId=resolveRouteTenant(req);
  if(!tenantId||!abAllowed(req,tenantId))return res.status(403).json({error:"Forbidden"});
  try{
    const disponivel=await withTenantTx(tenantId,agendaDisponivel);
    return res.json({disponivel});
  }catch{
    return res.status(503).json({error:"Não foi possível verificar a agenda."});
  }
});
router.post("/tenants/:tenantId/ab/agenda-dia", async(req,res)=>{
  const tenantId=tenantEscritaAb(req);
  if(!tenantId)return res.status(403).json({error:"Forbidden"});
  const parsed=z.object({eventos:z.array(entradaAgenda).min(1).max(60),importacao:z.boolean().optional()}).strict().safeParse(req.body);
  if(!parsed.success)return res.status(422).json({error:"Confira nome, horário, grupos, quantidades e previsão dos eventos."});
  for (const e of parsed.data.eventos) {
    if (!e.ativo) continue;
    const nomes = new Set<string>();
    for (const prato of e.menu.pratos) {
      const nome=prato.nome.trim().toLocaleLowerCase("pt-BR").replace(/\s+/g," ");
      if (/^(principal|sem grupo|sem classifica[cç][aã]o|mesa tem[aá]tica|pendente)$/i.test(prato.grupo.trim()))
        return res.status(422).json({error:"Classifique "+prato.nome+" em um grupo alimentar antes de ativar."});
      if (nomes.has(nome)) return res.status(422).json({error:"Prato repetido no serviço. Confira "+prato.nome+"."});
      nomes.add(nome);
    }
  }
  const importando=parsed.data.importacao===true;
  if(importando && (parsed.data.eventos.some(e=>e.ativo||e.arquivar)||new Set(parsed.data.eventos.map(e=>e.data+"|"+e.servico)).size!==parsed.data.eventos.length))
    return res.status(422).json({error:"A importação deve conter um único rascunho por data e serviço."});
  try{
    const ids=await withTenantTx(tenantId,async tx=>{
      if(!await agendaDisponivel(tx))return null;
      const ids:string[]=[];
      const c=abCardapiosTable;
      const eventos=importando?[...parsed.data.eventos].sort((a,b)=>(a.data+"|"+a.servico).localeCompare(b.data+"|"+b.servico)):parsed.data.eventos;
      for(const e of eventos){
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${tenantId}),hashtext(${e.data+"|"+e.servico}))`);
        const [old]=e.id?await tx.select(camposCardapio).from(c).where(and(eq(c.tenantId,tenantId),eq(c.id,e.id))).for("update"):[];
        if(importando){
          const existentes=await tx.select(camposCardapio).from(c).where(and(eq(c.tenantId,tenantId),eq(c.data,e.data),eq(c.servico,e.servico)));
          const validos=existentes.filter(a=>a.status!=="cancelado");
          const anterior=validos.length===1?validos[0]:undefined;
          if(!e.id && anterior && !anterior.ativo && anterior.agendaDia?.origemImportacao && anterior.agendaDia.hora===e.hora && isDeepStrictEqual(anterior.agendaDia.menu,e.menu)){
            ids.push(anterior.id);continue;
          }
          if(validos.some(a=>a.id!==e.id) || (e.id && (!old?.agendaDia || old.ativo || old.data!==e.data || e.data<new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date()))))
            throw new CardapioValidationError("Já existe cardápio protegido ou histórico em "+e.data+" ("+e.servico+"). Nenhuma importação foi gravada.");
        }
        if(e.id && (!old || old.updatedAt.toISOString()!==e.atualizado || old.servico!==e.servico || old.modeloId || old.status!=="rascunho"))
          throw new CardapioValidationError("Cardápio alterado, protegido ou indisponível. Atualize a agenda.");
        if(e.arquivar && !old?.agendaDia)throw new CardapioValidationError("Só é possível arquivar eventos da agenda.");
        if(e.ativo){
          const outros=await tx.select(camposCardapio).from(c).where(and(eq(c.tenantId,tenantId),eq(c.data,e.data),eq(c.servico,e.servico),eq(c.ativo,true)));
          if(outros.some(o=>o.id!==e.id&&(!o.agendaDia || (e.servico!=="evento"&&e.servico!=="outro") || (o.agendaDia.hora===e.hora&&o.agendaDia.evento===e.evento))))
            throw new CardapioValidationError("Já existe cardápio ativo para este serviço. Edite o existente ou crie outro evento.");
        }
        if(e.arquivar&&old){
          await tx.update(c).set({nome:"Arquivado · "+old.id,status:"cancelado",ativo:false,versao:old.versao+1})
            .where(and(eq(c.tenantId,tenantId),eq(c.id,old.id)));
          ids.push(old.id);continue;
        }
        const itens=e.menu.pratos.flatMap(p=>p.insumos);
        const links=[...new Set(itens.flatMap(i=>i.id?[i.id]:[]))];
        const cat=links.length?await tx.select({id:insumosTable.id,nome:insumosTable.nome,unidade:insumosTable.unidade}).from(insumosTable)
          .where(and(eq(insumosTable.tenantId,tenantId),eq(insumosTable.catalogo,"restaurante"),inArray(insumosTable.id,links))):[];
        for(const i of itens)if(i.id&&!cat.some(a=>a.id===i.id && a.nome.trim()===i.nome && /^(g|gr|gramas?|kg|quilos?)$/i.test(a.unidade.trim())))
          throw new CardapioValidationError("Confira o vínculo por peso de "+i.nome);
        const origemImportacao=importando||old?.agendaDia?.origemImportacao===true;
        let base=e.base;
        if(origemImportacao && doHotel(e.servico)){
          const hoje=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
          if(usaOcupacaoDoDia(tx,tenantId)&&e.data>=hoje){
            const [previsao]=await alinharPrevisoes(tx,tenantId,[{data:e.data,servico:e.servico,ocupacao:0,adultosEquivalentes:null as string|null}],true);
            base=Number(previsao?.adultosEquivalentes??0);
          }else{
            const [previsao]=await tx.select().from(abBriffingPrevisoesTable).where(and(eq(abBriffingPrevisoesTable.tenantId,tenantId),eq(abBriffingPrevisoesTable.data,e.data),eq(abBriffingPrevisoesTable.servico,e.servico)));
            base=Number(previsao?.adultosEquivalentes??0);
          }
          if(!Number.isFinite(base)||base<0)base=0;
          if(e.ativo&&!base)throw new CardapioValidationError("Ocupação oficial pendente para "+e.data+" ("+e.servico+").");
        }
        const agendaDia={evento:e.evento,hora:e.hora,base,menu:e.menu,alternativas:e.alternativas,...(origemImportacao?{origemImportacao:true}:{})};
        const values={matrizSerieId:null,nome:e.menu.nome,data:e.data,servico:e.servico,ativo:e.ativo,updatedAt:new Date(),
          status:"rascunho",versao:(old?.versao??0)+1};
        const [menu]=old?await tx.update(c).set(values).where(and(eq(c.tenantId,tenantId),eq(c.id,old.id))).returning()
          :await tx.insert(c).values({...values,tenantId,createdBy:req.user!.sub}).returning();
        if(!menu)throw new Error("Evento não gravado");
        await tx.execute(sql`update ${c} set agenda_dia = ${JSON.stringify(agendaDia)}::jsonb
          where ${c.tenantId} = ${tenantId} and ${c.id} = ${menu.id}`);
        ids.push(menu.id);
        const it=abCardapioItensTable;

        const anteriores=old?await tx.select().from(it).where(and(eq(it.tenantId,tenantId),eq(it.cardapioId,menu.id))).orderBy(asc(it.ordem)):[];
        if(anteriores.some(a=>a.aprovado||a.modeloItemId||(!old?.agendaDia&&a.observacao)))throw new CardapioValidationError("Itens aprovados ou do modelo precisam de revisão na origem.");
        if(old?.agendaDia && isDeepStrictEqual(old.agendaDia.menu,e.menu))continue;
        if(old)await tx.delete(it).where(and(eq(it.tenantId,tenantId),eq(it.cardapioId,menu.id)));
        for(const [ordem,p] of e.menu.pratos.entries()){
          const antes=(old?.agendaDia as {menu?:{pratos?:unknown[]}}|null)?.menu?.pratos?.[ordem];
          // O documento da agenda preserva os pratos incompletos; não criar itens operacionais sem ficha e porção.
          if(!p.insumos.length||p.percentual<=0)continue;
          let fichaId=anteriores.find(a=>a.ordem===ordem)?.fichaId;
          if(!fichaId||!antes||!isDeepStrictEqual(antes,p)){
            // Ficha específica para a data; nunca editar uma receita compartilhada.
            const [f]=await tx.insert(abFichasTecnicasTable).values({tenantId,nome:p.nome+" · "+crypto.randomUUID().slice(0,8),
              rendimentoPorcoes:"1",modoPreparo:p.preparo||null,categoria:"agenda_dia"}).returning();
            fichaId=f!.id;
            await tx.insert(abFichaInsumosTable).values(p.insumos.map((i,k)=>({
              tenantId,fichaId:f!.id,insumoId:i.id,insumoNome:i.nome,unidadeBase:"g",quantidadePorPorcao:String(i.gramas),fatorCorrecao:"1",ordem:k
            })));
          }
          await tx.insert(it).values({tenantId,cardapioId:menu.id,fichaId,fichaNome:p.nome,ordem,
            categoria:"outro",posicao:p.grupo,porcoesPorPax:(p.percentual/100).toFixed(3)});
        }
      }
      return ids;
    });
    if(!ids)return res.status(503).json({error:"Agenda aguardando atualização do banco. Use os serviços configurados."});
    return res.json({ids});
  }catch(err){
    if(err instanceof CardapioValidationError)return res.status(409).json({error:err.message});
    if(isUniqueViolation(err))return res.status(409).json({error:"Confira se o nome do cardápio já existe nesta data e se há insumos repetidos."});
    return res.status(500).json({error:"A agenda não foi gravada. Confira os dados e tente novamente."});
  }
});

export default router;
