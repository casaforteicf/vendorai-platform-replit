import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abCentrosCustoTable,
  abModuloHabilitadoTable,
  abParametrosHistoricoTable,
  abParametrosTable,
  abReceitaAtribuicaoTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import {
  DEFINICOES_PARAMETROS,
  consolidarConfiguracao,
  validarParametro,
} from "../lib/ab/parametros.js";

const router: IRouter = Router();

const SERVICOS = ["cafe_manha", "lanche_manha", "almoco", "lanche_tarde", "jantar", "refeitorio", "refeitorio_noite", "evento", "outro"] as const;

/**
 * Configurações do restaurante — parâmetros, centros de custo, receita
 * atribuída e disponibilidade do módulo.
 *
 * Toda escrita passa por `abAllowed(..., true)` (administrador do hotel) e roda
 * em transação com `app.tenant_id`, então a RLS também filtra. O módulo pode
 * ser desligado por tenant (`ab_modulo_habilitado`); a leitura continua
 * disponível para auditoria.
 */

router.get("/tenants/:tenantId/ab/configuracoes", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const parametros = await tx
        .select()
        .from(abParametrosTable)
        .where(eq(abParametrosTable.tenantId, tenantId))
        .orderBy(asc(abParametrosTable.chave));
      const centros = await tx
        .select()
        .from(abCentrosCustoTable)
        .where(eq(abCentrosCustoTable.tenantId, tenantId))
        .orderBy(asc(abCentrosCustoTable.nome));
      const receita = await tx
        .select()
        .from(abReceitaAtribuicaoTable)
        .where(eq(abReceitaAtribuicaoTable.tenantId, tenantId))
        .orderBy(desc(abReceitaAtribuicaoTable.vigenciaInicio));
      const [modulo] = await tx
        .select()
        .from(abModuloHabilitadoTable)
        .where(eq(abModuloHabilitadoTable.tenantId, tenantId))
        .limit(1);
      return { parametros, centros, receita, modulo };
    });

    const configuracao = consolidarConfiguracao(
      dados.parametros.map((item) => ({ chave: item.chave, servico: item.servico, valor: item.valor })),
    );

    return res.json({
      catalogo: DEFINICOES_PARAMETROS,
      parametros: configuracao,
      linhas: dados.parametros.map((item) => ({
        chave: item.chave,
        servico: item.servico,
        valor: item.valor,
        descricao: item.descricao,
        atualizadoEm: item.updatedAt,
      })),
      centrosCusto: dados.centros,
      receitaAtribuicao: dados.receita,
      moduloHabilitado: dados.modulo?.habilitado ?? true,
    });
  } catch (error) {
    console.error("[ab-config] get", error);
    return res.status(500).json({ error: "Não foi possível carregar as configurações" });
  }
});

const corpoParametro = z.object({
  chave: z.string().trim().min(1).max(120),
  servico: z.enum(SERVICOS).nullable().optional(),
  valor: z.union([z.number(), z.string(), z.boolean()]),
  descricao: z.string().trim().max(500).nullable().optional(),
}).strict();

router.put("/tenants/:tenantId/ab/configuracoes/parametros", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoParametro.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Parâmetro inválido", fields: camposInvalidos(entrada.error) });

  let validado: ReturnType<typeof validarParametro>;
  try {
    validado = validarParametro(entrada.data.chave, entrada.data.valor);
  } catch (erro) {
    return res.status(422).json({ error: (erro as Error).message });
  }
  const servico = entrada.data.servico ?? null;
  if (servico && !validado.definicao.porServico) {
    return res.status(422).json({ error: `Parâmetro ${validado.definicao.chave} não aceita configuração por serviço` });
  }

  try {
    const salvo = await withTenantTx(tenantId, async (tx) => {
      const escopo = servico ? "servico" : "tenant";
      const existente = await tx
        .select()
        .from(abParametrosTable)
        .where(and(
          eq(abParametrosTable.tenantId, tenantId),
          eq(abParametrosTable.escopo, escopo),
          eq(abParametrosTable.chave, validado.definicao.chave),
          servico ? eq(abParametrosTable.servico, servico) : eq(abParametrosTable.escopo, "tenant"),
        ))
        .limit(1);

      let registro;
      if (servico) {
        const linha = existente.find((item) => item.servico === servico);
        if (linha) {
          [registro] = await tx.update(abParametrosTable)
            .set({ valor: validado.valor, updatedBy: req.user?.sub ?? null, updatedAt: new Date() })
            .where(eq(abParametrosTable.id, linha.id))
            .returning();
        } else {
          [registro] = await tx.insert(abParametrosTable).values({
            tenantId,
            escopo,
            servico,
            chave: validado.definicao.chave,
            valor: validado.valor,
            descricao: entrada.data.descricao ?? null,
            updatedBy: req.user?.sub ?? null,
          }).returning();
        }
      } else {
        const linha = existente.find((item) => item.servico === null);
        if (linha) {
          [registro] = await tx.update(abParametrosTable)
            .set({ valor: validado.valor, updatedBy: req.user?.sub ?? null, updatedAt: new Date() })
            .where(eq(abParametrosTable.id, linha.id))
            .returning();
        } else {
          [registro] = await tx.insert(abParametrosTable).values({
            tenantId,
            escopo,
            chave: validado.definicao.chave,
            valor: validado.valor,
            descricao: entrada.data.descricao ?? null,
            updatedBy: req.user?.sub ?? null,
          }).returning();
        }
      }

      await tx.insert(abParametrosHistoricoTable).values({
        tenantId,
        parametroId: registro!.id,
        escopo: registro!.escopo,
        servico: registro!.servico,
        chave: registro!.chave,
        valorAnterior: existente.find((item) => item.servico === servico)?.valor ?? null,
        valorNovo: validado.valor,
        alteradoPor: req.user?.sub ?? null,
      });

      return registro!;
    });

    return res.json({
      chave: salvo.chave,
      servico: salvo.servico,
      valor: salvo.valor,
      atualizadoEm: salvo.updatedAt,
    });
  } catch (error) {
    console.error("[ab-config] put parametro", error);
    return res.status(500).json({ error: "Não foi possível salvar o parâmetro" });
  }
});

router.get("/tenants/:tenantId/ab/configuracoes/parametros/:chave/historico", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const chave = String(req.params.chave);
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const historico = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abParametrosHistoricoTable)
      .where(and(eq(abParametrosHistoricoTable.tenantId, tenantId), eq(abParametrosHistoricoTable.chave, chave)))
      .orderBy(desc(abParametrosHistoricoTable.alteradoEm))
      .limit(100));
    return res.json({ chave, historico });
  } catch (error) {
    console.error("[ab-config] historico", error);
    return res.status(500).json({ error: "Não foi possível carregar o histórico" });
  }
});

// ─── Centros de custo ──────────────────────────────────────────────────────

const corpoCentro = z.object({
  nome: z.string().trim().min(1).max(120),
  tipo: z.enum(["cozinha", "restaurante", "cafe_manha", "almoco", "jantar", "lanches", "refeitorio", "confeitaria", "bar", "quiosque", "eventos", "operacional", "outro"]).optional(),
  ativo: z.boolean().optional(),
}).strict();

router.post("/tenants/:tenantId/ab/centros-custo", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoCentro.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Centro de custo inválido", fields: camposInvalidos(entrada.error) });
  try {
    const [centro] = await withTenantTx(tenantId, async (tx) => tx.insert(abCentrosCustoTable).values({
      tenantId,
      nome: entrada.data.nome,
      tipo: entrada.data.tipo ?? "operacional",
      ativo: entrada.data.ativo ?? true,
    }).returning());
    return res.status(201).json(centro);
  } catch (error) {
    console.error("[ab-config] centro", error);
    return res.status(500).json({ error: "Não foi possível criar o centro de custo" });
  }
});

router.patch("/tenants/:tenantId/ab/centros-custo/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoCentro.partial().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Centro de custo inválido", fields: camposInvalidos(entrada.error) });
  try {
    const [centro] = await withTenantTx(tenantId, async (tx) => tx.update(abCentrosCustoTable)
      .set({ ...entrada.data, updatedAt: new Date() })
      .where(and(eq(abCentrosCustoTable.tenantId, tenantId), eq(abCentrosCustoTable.id, id)))
      .returning());
    if (!centro) return res.status(404).json({ error: "Centro de custo não encontrado" });
    return res.json(centro);
  } catch (error) {
    console.error("[ab-config] patch centro", error);
    return res.status(500).json({ error: "Não foi possível atualizar o centro de custo" });
  }
});

// ─── Receita atribuída (parcela da diária) ─────────────────────────────────

const corpoReceita = z.object({
  pensionamento: z.string().trim().min(1).max(80),
  valorPessoaDia: z.number().min(0).max(1_000_000),
  vigenciaInicio: z.iso.date(),
  vigenciaFim: z.iso.date().nullable().optional(),
  ativo: z.boolean().optional(),
}).strict().refine((item) => !item.vigenciaFim || item.vigenciaFim >= item.vigenciaInicio, {
  path: ["vigenciaFim"],
  message: "Vigência final anterior à inicial",
});

router.post("/tenants/:tenantId/ab/receita-atribuicao", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoReceita.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Receita atribuída inválida", fields: camposInvalidos(entrada.error) });
  try {
    const [registro] = await withTenantTx(tenantId, async (tx) => tx.insert(abReceitaAtribuicaoTable).values({
      tenantId,
      pensionamento: entrada.data.pensionamento,
      valorPessoaDia: entrada.data.valorPessoaDia.toFixed(2),
      vigenciaInicio: entrada.data.vigenciaInicio,
      vigenciaFim: entrada.data.vigenciaFim ?? null,
      ativo: entrada.data.ativo ?? true,
      createdBy: req.user?.sub ?? null,
    }).returning());
    return res.status(201).json(registro);
  } catch (error) {
    console.error("[ab-config] receita", error);
    return res.status(500).json({ error: "Não foi possível registrar a receita atribuída (verifique se já existe vigência nesta data)" });
  }
});

router.patch("/tenants/:tenantId/ab/receita-atribuicao/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    valorPessoaDia: z.number().min(0).max(1_000_000).optional(),
    vigenciaFim: z.iso.date().nullable().optional(),
    ativo: z.boolean().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Receita atribuída inválida", fields: camposInvalidos(entrada.error) });
  try {
    const [registro] = await withTenantTx(tenantId, async (tx) => tx.update(abReceitaAtribuicaoTable)
      .set({
        ...(entrada.data.valorPessoaDia !== undefined ? { valorPessoaDia: entrada.data.valorPessoaDia.toFixed(2) } : {}),
        ...(entrada.data.vigenciaFim !== undefined ? { vigenciaFim: entrada.data.vigenciaFim } : {}),
        ...(entrada.data.ativo !== undefined ? { ativo: entrada.data.ativo } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(abReceitaAtribuicaoTable.tenantId, tenantId), eq(abReceitaAtribuicaoTable.id, id)))
      .returning());
    if (!registro) return res.status(404).json({ error: "Registro não encontrado" });
    return res.json(registro);
  } catch (error) {
    console.error("[ab-config] patch receita", error);
    return res.status(500).json({ error: "Não foi possível atualizar a receita atribuída" });
  }
});

// ─── Disponibilidade do módulo por tenant ──────────────────────────────────

router.put("/tenants/:tenantId/ab/modulo", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  const entrada = z.object({ habilitado: z.boolean() }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Corpo inválido" });
  const podeAdministrar = req.user?.platformRole === "super_admin"
    || (req.user?.tenantId === tenantId && (req.user?.platformRole === "tenant_admin" || req.user?.userFunction === "administrador"));
  if (!podeAdministrar) return res.status(403).json({ error: "Forbidden" });
  try {
    const registro = await withTenantTx(tenantId, async (tx) => {
      const [existente] = await tx.select().from(abModuloHabilitadoTable)
        .where(eq(abModuloHabilitadoTable.tenantId, tenantId)).limit(1);
      if (existente) {
        const [atualizado] = await tx.update(abModuloHabilitadoTable)
          .set({ habilitado: entrada.data.habilitado, updatedBy: req.user?.sub ?? null, updatedAt: new Date() })
          .where(eq(abModuloHabilitadoTable.tenantId, tenantId))
          .returning();
        return atualizado;
      }
      const [criado] = await tx.insert(abModuloHabilitadoTable).values({
        tenantId,
        habilitado: entrada.data.habilitado,
        updatedBy: req.user?.sub ?? null,
      }).returning();
      return criado;
    });
    return res.json(registro);
  } catch (error) {
    console.error("[ab-config] modulo", error);
    return res.status(500).json({ error: "Não foi possível atualizar a disponibilidade do módulo" });
  }
});

export default router;
