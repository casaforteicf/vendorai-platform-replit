import {alinharPrevisoes} from "../lib/ab/ocupacao-aj.js";
import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { Router, type IRouter } from "express";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  abBriffingPrevisoesTable,
  abCardapioItensTable,
  abCardapiosTable,
  abEquipamentosTable,
  abFichaEquipamentosTable,
  abFichaInsumosTable,
  abFichasTecnicasTable,
  abParametrosTable,
  abProducaoEtapasTable,
  abProducaoOrdensTable,
} from "@workspace/db";
import { abAllowed, camposInvalidos, withTenantTx } from "../lib/ab/escopo.js";
import { detectarConflitos, planejarRetroativamente, type EtapaProgramada, type EtapaProducao } from "../lib/ab/cronograma.js";
import { escalarReceita } from "../lib/ab/escala-receita.js";
import { consolidarConfiguracao, numeroParametro, valorParametro } from "../lib/ab/parametros.js";

const router: IRouter = Router();

const dataISO = z.iso.date();
const SERVICOS = ["cafe_manha", "lanche_manha", "almoco", "lanche_tarde", "jantar", "refeitorio", "refeitorio_noite", "evento", "outro"] as const;
const STATUS_ORDEM = ["planejada", "aguardando_insumos", "liberada", "em_preparacao", "em_coccao", "em_finalizacao", "concluida", "cancelada"] as const;

/**
 * Equipamentos, capacidade e programação da produção.
 *
 * Regras:
 *  - Ordem é por (data, serviço, ficha) e carrega o rastro do cardápio/ficha.
 *  - Programação é retroativa a partir do horário do serviço; receita que
 *    começa na véspera aparece com `inicio_previsto` do dia anterior.
 *  - Conflito de equipamento é ERRO (409), não ajuste silencioso.
 *  - Reprogramar incrementa `versao` e fica registrado (updated_at + versao).
 *  - Sem horário de serviço configurado a geração não inventa horário: 422.
 */

function horarioValido(valor: unknown): string | null {
  return typeof valor === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(valor) ? valor : null;
}

function hojeISO(): string {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

async function carregarConfig(tx: Parameters<Parameters<typeof withTenantTx>[1]>[0], tenantId: string) {
  const linhas = await tx
    .select({ chave: abParametrosTable.chave, servico: abParametrosTable.servico, valor: abParametrosTable.valor })
    .from(abParametrosTable)
    .where(eq(abParametrosTable.tenantId, tenantId));
  return consolidarConfiguracao(linhas);
}

async function ordemConflitante(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  equipamentoId: string,
  inicio: Date,
  fim: Date,
  ignorarId?: string,
) {
  const candidatas = await tx
    .select()
    .from(abProducaoOrdensTable)
    .where(and(
      eq(abProducaoOrdensTable.tenantId, tenantId),
      eq(abProducaoOrdensTable.equipamentoId, equipamentoId),
      inArray(abProducaoOrdensTable.status, ["planejada", "aguardando_insumos", "liberada", "em_preparacao", "em_coccao", "em_finalizacao"]),
      gte(abProducaoOrdensTable.fimPrevisto, inicio),
      lte(abProducaoOrdensTable.inicioPrevisto, fim),
    ));
  return candidatas.find((item) => item.id !== ignorarId) ?? null;
}

// ─── Equipamentos ──────────────────────────────────────────────────────────

const corpoEquipamento = z.object({
  nome: z.string().trim().min(1).max(120),
  tipo: z.string().trim().max(80).optional(),
  marca: z.string().trim().max(80).nullable().optional(),
  modelo: z.string().trim().max(80).nullable().optional(),
  numeroSerie: z.string().trim().max(120).nullable().optional(),
  localizacao: z.string().trim().max(120).nullable().optional(),
  capacidade: z.number().positive().max(1_000_000).nullable().optional(),
  unidadeCapacidade: z.string().trim().max(40).nullable().optional(),
  gn: z.number().int().min(0).max(200).nullable().optional(),
  programas: z.array(z.string().trim().min(1).max(80)).max(100).optional(),
  acessorios: z.string().trim().max(500).nullable().optional(),
  capacidadePorCiclo: z.number().positive().max(1_000_000).nullable().optional(),
  minutosPorCiclo: z.number().int().min(0).max(1440).nullable().optional(),
  minutosHigienizacao: z.number().int().min(0).max(1440).optional(),
  consumoEnergetico: z.number().min(0).max(1_000_000).nullable().optional(),
  restricoes: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(["disponivel", "manutencao", "inativo"]).optional(),
  ativo: z.boolean().optional(),
}).strict();

router.get("/tenants/:tenantId/ab/equipamentos", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  try {
    const equipamentos = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abEquipamentosTable)
      .where(eq(abEquipamentosTable.tenantId, tenantId))
      .orderBy(asc(abEquipamentosTable.nome)));
    return res.json({ equipamentos });
  } catch (error) {
    console.error("[ab-producao] equipamentos", error);
    return res.status(500).json({ error: "Não foi possível listar os equipamentos" });
  }
});

router.post("/tenants/:tenantId/ab/equipamentos", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoEquipamento.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Equipamento inválido", fields: camposInvalidos(entrada.error) });
  try {
    const [equipamento] = await withTenantTx(tenantId, async (tx) => tx.insert(abEquipamentosTable).values({
      tenantId,
      nome: entrada.data.nome,
      tipo: entrada.data.tipo ?? "outro",
      marca: entrada.data.marca ?? null,
      modelo: entrada.data.modelo ?? null,
      numeroSerie: entrada.data.numeroSerie ?? null,
      localizacao: entrada.data.localizacao ?? null,
      capacidade: entrada.data.capacidade === null || entrada.data.capacidade === undefined ? null : String(entrada.data.capacidade),
      unidadeCapacidade: entrada.data.unidadeCapacidade ?? null,
      gn: entrada.data.gn ?? null,
      programas: entrada.data.programas ?? [],
      acessorios: entrada.data.acessorios ?? null,
      capacidadePorCiclo: entrada.data.capacidadePorCiclo === null || entrada.data.capacidadePorCiclo === undefined ? null : String(entrada.data.capacidadePorCiclo),
      minutosPorCiclo: entrada.data.minutosPorCiclo ?? null,
      minutosHigienizacao: entrada.data.minutosHigienizacao ?? 0,
      consumoEnergetico: entrada.data.consumoEnergetico === null || entrada.data.consumoEnergetico === undefined ? null : String(entrada.data.consumoEnergetico),
      restricoes: entrada.data.restricoes ?? null,
      status: entrada.data.status ?? "disponivel",
      ativo: entrada.data.ativo ?? true,
      createdBy: req.user?.sub ?? null,
    }).returning());
    return res.status(201).json(equipamento);
  } catch (error) {
    console.error("[ab-producao] criar equipamento", error);
    return res.status(500).json({ error: "Não foi possível cadastrar o equipamento (nome já existe?)" });
  }
});

router.patch("/tenants/:tenantId/ab/equipamentos/:id", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoEquipamento.partial().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Equipamento inválido", fields: camposInvalidos(entrada.error) });
  try {
    const { capacidade, capacidadePorCiclo, consumoEnergetico, ...campos } = entrada.data;
    const [equipamento] = await withTenantTx(tenantId, async (tx) => tx.update(abEquipamentosTable)
      .set({
        ...campos,
        ...(capacidade !== undefined ? { capacidade: entrada.data.capacidade === null ? null : String(entrada.data.capacidade) } : {}),
        ...(entrada.data.capacidadePorCiclo !== undefined ? { capacidadePorCiclo: entrada.data.capacidadePorCiclo === null ? null : String(entrada.data.capacidadePorCiclo) } : {}),
        ...(entrada.data.consumoEnergetico !== undefined ? { consumoEnergetico: entrada.data.consumoEnergetico === null ? null : String(entrada.data.consumoEnergetico) } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(abEquipamentosTable.tenantId, tenantId), eq(abEquipamentosTable.id, id)))
      .returning());
    if (!equipamento) return res.status(404).json({ error: "Equipamento não encontrado" });
    return res.json(equipamento);
  } catch (error) {
    console.error("[ab-producao] patch equipamento", error);
    return res.status(500).json({ error: "Não foi possível atualizar o equipamento" });
  }
});

// ─── Ficha ↔ equipamento ───────────────────────────────────────────────────

router.post("/tenants/:tenantId/ab/fichas-tecnicas/:fichaId/equipamentos", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const fichaId = String(req.params.fichaId);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    equipamentoId: z.string().uuid(),
    programa: z.string().trim().max(80).nullable().optional(),
    temperaturaC: z.number().min(-100).max(500).nullable().optional(),
    tempoMin: z.number().int().min(0).max(1440).nullable().optional(),
    umidadePercentual: z.number().min(0).max(100).nullable().optional(),
    gn: z.number().int().min(0).max(200).nullable().optional(),
    acessorios: z.string().trim().max(500).nullable().optional(),
    capacidade: z.number().positive().max(1_000_000).nullable().optional(),
    observacao: z.string().trim().max(1000).nullable().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Vínculo inválido", fields: camposInvalidos(entrada.error) });
  try {
    const vinculo = await withTenantTx(tenantId, async (tx) => {
      const [ficha] = await tx.select().from(abFichasTecnicasTable)
        .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), eq(abFichasTecnicasTable.id, fichaId))).limit(1);
      const [equipamento] = await tx.select().from(abEquipamentosTable)
        .where(and(eq(abEquipamentosTable.tenantId, tenantId), eq(abEquipamentosTable.id, entrada.data.equipamentoId))).limit(1);
      if (!ficha || !equipamento) return null;
      const [registro] = await tx.insert(abFichaEquipamentosTable).values({
        tenantId,
        fichaId,
        equipamentoId: entrada.data.equipamentoId,
        programa: entrada.data.programa ?? null,
        temperaturaC: entrada.data.temperaturaC === null || entrada.data.temperaturaC === undefined ? null : String(entrada.data.temperaturaC),
        tempoMin: entrada.data.tempoMin ?? null,
        umidadePercentual: entrada.data.umidadePercentual === null || entrada.data.umidadePercentual === undefined ? null : String(entrada.data.umidadePercentual),
        gn: entrada.data.gn ?? null,
        acessorios: entrada.data.acessorios ?? null,
        capacidade: entrada.data.capacidade === null || entrada.data.capacidade === undefined ? null : String(entrada.data.capacidade),
        observacao: entrada.data.observacao ?? null,
      }).onConflictDoNothing().returning();
      return registro ?? null;
    });
    if (!vinculo) return res.status(404).json({ error: "Ficha/equipamento não encontrado no hotel" });
    return res.status(201).json(vinculo);
  } catch (error) {
    console.error("[ab-producao] vincular equipamento", error);
    return res.status(500).json({ error: "Não foi possível vincular o equipamento à ficha" });
  }
});

// ─── Ordens de produção ────────────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/producao/ordens", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    dataInicio: dataISO.optional(),
    dataFim: dataISO.optional(),
    servico: z.enum(SERVICOS).optional(),
    status: z.enum(STATUS_ORDEM).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido", fields: camposInvalidos(filtro.error) });
  const inicio = filtro.data.dataInicio ?? hojeISO();
  const fim = filtro.data.dataFim ?? inicio;
  try {
    const ordens = await withTenantTx(tenantId, async (tx) => tx
      .select()
      .from(abProducaoOrdensTable)
      .where(and(
        eq(abProducaoOrdensTable.tenantId, tenantId),
        gte(abProducaoOrdensTable.data, inicio),
        lte(abProducaoOrdensTable.data, fim),
        ...(filtro.data.servico ? [eq(abProducaoOrdensTable.servico, filtro.data.servico)] : []),
        ...(filtro.data.status ? [eq(abProducaoOrdensTable.status, filtro.data.status)] : []),
      ))
      .orderBy(asc(abProducaoOrdensTable.inicioPrevisto)));
    return res.json({ periodo: { inicio, fim }, ordens });
  } catch (error) {
    console.error("[ab-producao] ordens", error);
    return res.status(500).json({ error: "Não foi possível listar as ordens" });
  }
});

const corpoOrdem = z.object({
  data: dataISO,
  servico: z.enum(SERVICOS),
  fichaId: z.string().uuid(),
  cardapioId: z.string().uuid().nullable().optional(),
  quantidadePlanejada: z.number().min(0).max(100_000_000),
  unidade: z.enum(["g", "ml", "un"]).optional(),
  porcoes: z.number().int().min(0).max(10_000_000).nullable().optional(),
  equipamentoId: z.string().uuid().nullable().optional(),
  inicioPrevisto: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional(),
  responsavel: z.string().trim().max(120).nullable().optional(),
  equipeNecessaria: z.number().int().min(0).max(500).nullable().optional(),
  prioridade: z.number().int().min(1).max(5).optional(),
  observacoes: z.string().trim().max(2000).nullable().optional(),
  etapas: z.array(z.object({
    nome: z.string().trim().min(1).max(120),
    duracaoMin: z.number().int().min(0).max(10_080),
    higienizacaoMin: z.number().int().min(0).max(1440).optional(),
    dependeDe: z.array(z.string()).optional(),
  })).max(30).optional(),
}).strict();

router.post("/tenants/:tenantId/ab/producao/ordens", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = corpoOrdem.safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Ordem inválida", fields: camposInvalidos(entrada.error) });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [ficha] = await tx.select().from(abFichasTecnicasTable)
        .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), eq(abFichasTecnicasTable.id, entrada.data.fichaId))).limit(1);
      if (!ficha) return { erro: "Ficha técnica não encontrada no hotel", status: 404 as const };

      const config = await carregarConfig(tx, tenantId);
      const horarioServico = entrada.data.inicioPrevisto?.slice(11)
        ?? horarioValido(valorParametro(config, "producao.horario_servico", entrada.data.servico));
      if (!horarioServico) {
        return { erro: `Horário do serviço ${entrada.data.servico} não configurado. Configure em Parâmetros antes de programar.`, status: 422 as const };
      }
      const inicioServico = `${entrada.data.data}T${horarioServico}`;

      const etapasEntrada: EtapaProducao[] = (entrada.data.etapas ?? []).map((etapa, indice) => ({
        id: `etapa-${indice}`,
        nome: etapa.nome,
        duracaoMin: etapa.duracaoMin,
        higienizacaoMin: etapa.higienizacaoMin ?? 0,
        equipamentoId: entrada.data.equipamentoId ?? undefined,
        dependeDe: etapa.dependeDe ?? (indice > 0 ? [`etapa-${indice - 1}`] : undefined),
      }));
      if (etapasEntrada.length === 0) {
        const duracao = numeroParametro(config, "producao.duracao_padrao_min", entrada.data.servico) ?? 90;
        etapasEntrada.push({
          id: "etapa-0",
          nome: "Produção",
          duracaoMin: duracao,
          equipamentoId: entrada.data.equipamentoId ?? undefined,
        });
      }

      let cronograma;
      try {
        cronograma = planejarRetroativamente({ inicioServico, etapas: etapasEntrada });
      } catch (erro) {
        return { erro: (erro as Error).message, status: 422 as const };
      }

      const inicio = new Date(cronograma.inicioNecessario!);
      const fim = new Date(`${inicioServico}:00`);
      if (entrada.data.equipamentoId) {
        const conflito = await ordemConflitante(tx, tenantId, entrada.data.equipamentoId, inicio, fim);
        if (conflito) {
          return {
            erro: `Equipamento ocupado: "${conflito.fichaNome}" de ${conflito.inicioPrevisto.toISOString().slice(0, 16)} a ${conflito.fimPrevisto?.toISOString().slice(0, 16) ?? "?"}.`,
            status: 409 as const,
          };
        }
      }

      // Lotes pela capacidade do equipamento, quando informada.
      let lotes: number | null = null;
      if (entrada.data.equipamentoId) {
        const [equipamento] = await tx.select().from(abEquipamentosTable)
          .where(and(eq(abEquipamentosTable.tenantId, tenantId), eq(abEquipamentosTable.id, entrada.data.equipamentoId))).limit(1);
        if (equipamento?.capacidadePorCiclo && entrada.data.porcoes) {
          lotes = Math.ceil(entrada.data.porcoes / Number(equipamento.capacidadePorCiclo));
        }
      }

      const [ordem] = await tx.insert(abProducaoOrdensTable).values({
        tenantId,
        data: entrada.data.data,
        servico: entrada.data.servico,
        cardapioId: entrada.data.cardapioId ?? null,
        fichaId: ficha.id,
        fichaNome: ficha.nome,
        quantidadePlanejada: String(entrada.data.quantidadePlanejada),
        unidade: entrada.data.unidade ?? "g",
        porcoes: entrada.data.porcoes ?? null,
        lotes,
        equipamentoId: entrada.data.equipamentoId ?? null,
        inicioPrevisto: inicio,
        fimPrevisto: fim,
        responsavel: entrada.data.responsavel ?? null,
        equipeNecessaria: entrada.data.equipeNecessaria ?? null,
        prioridade: entrada.data.prioridade ?? 3,
        observacoes: entrada.data.observacoes ?? null,
        createdBy: req.user?.sub ?? null,
      }).returning();

      const etapasRows = cronograma.etapas.map((etapa, indice) => ({
        tenantId,
        ordemId: ordem!.id,
        nome: etapa.nome,
        sequencia: indice,
        duracaoMin: Math.max(0, Math.round((new Date(etapa.fim).getTime() - new Date(etapa.inicio).getTime()) / 60_000)),
        higienizacaoMin: 0,
        equipamentoId: etapa.equipamentoId,
        inicioPrevisto: new Date(etapa.inicio),
        fimPrevisto: new Date(etapa.fim),
      }));
      if (etapasRows.length > 0) await tx.insert(abProducaoEtapasTable).values(etapasRows);

      return { ordem, cronograma, lotes };
    });

    if (resultado.status !== undefined && "erro" in resultado) return res.status(resultado.status).json({ error: resultado.erro });
    return res.status(201).json(resultado);
  } catch (error) {
    console.error("[ab-producao] criar ordem", error);
    return res.status(500).json({ error: "Não foi possível criar a ordem de produção" });
  }
});

router.patch("/tenants/:tenantId/ab/producao/ordens/:id/status", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    status: z.enum(STATUS_ORDEM),
    quantidadeRealizada: z.number().min(0).max(100_000_000).nullable().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Status inválido", fields: camposInvalidos(entrada.error) });

  const transicoes: Record<string, string[]> = {
    planejada: ["aguardando_insumos", "liberada", "cancelada"],
    aguardando_insumos: ["liberada", "cancelada"],
    liberada: ["em_preparacao", "cancelada"],
    em_preparacao: ["em_coccao", "cancelada"],
    em_coccao: ["em_finalizacao", "cancelada"],
    em_finalizacao: ["concluida", "cancelada"],
    concluida: [],
    cancelada: [],
  };

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [ordem] = await tx.select().from(abProducaoOrdensTable)
        .where(and(eq(abProducaoOrdensTable.tenantId, tenantId), eq(abProducaoOrdensTable.id, id)))
        .limit(1);
      if (!ordem) return { erro: "Ordem não encontrada", status: 404 as const };
      if (!transicoes[ordem.status]?.includes(entrada.data.status)) {
        return { erro: `Transição inválida: ${ordem.status} → ${entrada.data.status}`, status: 409 as const };
      }
      const agora = new Date();
      const [atualizada] = await tx.update(abProducaoOrdensTable)
        .set({
          status: entrada.data.status,
          quantidadeRealizada: entrada.data.quantidadeRealizada === undefined
            ? ordem.quantidadeRealizada
            : entrada.data.quantidadeRealizada === null ? null : String(entrada.data.quantidadeRealizada),
          iniciadoEm: entrada.data.status === "em_preparacao" ? agora : ordem.iniciadoEm,
          concluidoEm: entrada.data.status === "concluida" ? agora : ordem.concluidoEm,
          updatedAt: agora,
        })
        .where(eq(abProducaoOrdensTable.id, id))
        .returning();
      return { ordem: atualizada };
    });
    if (resultado.status !== undefined && "erro" in resultado) return res.status(resultado.status).json({ error: resultado.erro });
    return res.json(resultado.ordem);
  } catch (error) {
    console.error("[ab-producao] status", error);
    return res.status(500).json({ error: "Não foi possível atualizar o status" });
  }
});

router.post("/tenants/:tenantId/ab/producao/ordens/:id/reprogramar", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  const id = String(req.params.id);
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    inicioPrevisto: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    motivo: z.string().trim().max(500),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Reprogramação inválida", fields: camposInvalidos(entrada.error) });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const [ordem] = await tx.select().from(abProducaoOrdensTable)
        .where(and(eq(abProducaoOrdensTable.tenantId, tenantId), eq(abProducaoOrdensTable.id, id)))
        .limit(1);
      if (!ordem) return { erro: "Ordem não encontrada", status: 404 as const };
      if (["concluida", "cancelada"].includes(ordem.status)) {
        return { erro: "Ordem concluída/cancelada não pode ser reprogramada", status: 409 as const };
      }
      const novoInicio = new Date(`${entrada.data.inicioPrevisto}:00`);
      const duracao = ordem.fimPrevisto ? ordem.fimPrevisto.getTime() - ordem.inicioPrevisto.getTime() : 60 * 60_000;
      const novoFim = new Date(novoInicio.getTime() + duracao);
      if (ordem.equipamentoId) {
        const conflito = await ordemConflitante(tx, tenantId, ordem.equipamentoId, novoInicio, novoFim, ordem.id);
        if (conflito) return { erro: `Conflito com "${conflito.fichaNome}" no mesmo equipamento`, status: 409 as const };
      }
      const [atualizada] = await tx.update(abProducaoOrdensTable)
        .set({
          inicioPrevisto: novoInicio,
          fimPrevisto: novoFim,
          versao: ordem.versao + 1,
          observacoes: [ordem.observacoes, `Reprogramado: ${entrada.data.motivo}`].filter(Boolean).join("\n").slice(0, 4000),
          updatedAt: new Date(),
        })
        .where(eq(abProducaoOrdensTable.id, id))
        .returning();
      return { ordem: atualizada };
    });
    if (resultado.status !== undefined && "erro" in resultado) return res.status(resultado.status).json({ error: resultado.erro });
    return res.json(resultado.ordem);
  } catch (error) {
    console.error("[ab-producao] reprogramar", error);
    return res.status(500).json({ error: "Não foi possível reprogramar" });
  }
});

// ─── Geração a partir da demanda + cardápio ────────────────────────────────

router.post("/tenants/:tenantId/ab/producao/gerar", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId, true)) return res.status(403).json({ error: "Forbidden" });
  const entrada = z.object({
    data: dataISO,
    servico: z.enum(SERVICOS),
    cardapioId: z.string().uuid().optional(),
  }).strict().safeParse(req.body);
  if (!entrada.success) return res.status(422).json({ error: "Geração inválida", fields: camposInvalidos(entrada.error) });

  try {
    const resultado = await withTenantTx(tenantId, async (tx) => {
      const config = await carregarConfig(tx, tenantId);
      const horario = horarioValido(valorParametro(config, "producao.horario_servico", entrada.data.servico));
      if (!horario) return { erro: `Horário do serviço ${entrada.data.servico} não configurado`, status: 422 as const, pendencias: [] as string[] };

      const salvas = await tx.select().from(abBriffingPrevisoesTable)
        .where(and(
          eq(abBriffingPrevisoesTable.tenantId, tenantId),
          eq(abBriffingPrevisoesTable.data, entrada.data.data),
          eq(abBriffingPrevisoesTable.servico, entrada.data.servico),
        )).limit(1);
      const [previsao]=await alinharPrevisoes(tx,tenantId,salvas);
      if (!previsao || previsao.ocupacao <= 0) {
        return { erro: "Sem demanda confirmada para a data/serviço", status: 422 as const, pendencias: [] as string[] };
      }

      const menus = await tx.select().from(abCardapiosTable)
        .where(and(
          eq(abCardapiosTable.tenantId, tenantId),
          eq(abCardapiosTable.data, entrada.data.data),
          eq(abCardapiosTable.servico, entrada.data.servico),
          eq(abCardapiosTable.ativo, true),
          ...(entrada.data.cardapioId ? [eq(abCardapiosTable.id, entrada.data.cardapioId)] : []),
        ));
      if (menus.length === 0) return { erro: "Nenhum cardápio ativo para a data/serviço", status: 422 as const, pendencias: [] as string[] };
      const menu = menus[0]!;

      // Serializa gerações concorrentes do mesmo dia/serviço: sem isso, dois
      // cliques criam duas ordens para a mesma ficha (achado de idempotência).
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`producao:${tenantId}:${entrada.data.data}:${entrada.data.servico}`}, 0))`,
      );

      const itens = await tx.select().from(abCardapioItensTable)
        .where(and(eq(abCardapioItensTable.tenantId, tenantId), eq(abCardapioItensTable.cardapioId, menu.id)));
      const fichaIds = itens.map((item) => item.fichaId);
      const fichas = fichaIds.length ? await tx.select().from(abFichasTecnicasTable)
        .where(and(eq(abFichasTecnicasTable.tenantId, tenantId), inArray(abFichasTecnicasTable.id, fichaIds))) : [];
      const fichaPorId = new Map(fichas.map((item) => [item.id, item]));

      // Insumos por ficha para escalar a quantidade de compra.
      const insumosFicha = fichaIds.length ? await tx.select().from(abFichaInsumosTable)
        .where(and(eq(abFichaInsumosTable.tenantId, tenantId), inArray(abFichaInsumosTable.fichaId, fichaIds))) : [];
      const insumosPorFicha = new Map<string, typeof insumosFicha>();
      for (const insumo of insumosFicha) {
        const lista = insumosPorFicha.get(insumo.fichaId) ?? [];
        lista.push(insumo);
        insumosPorFicha.set(insumo.fichaId, lista);
      }
      const equipamentos = await tx.select().from(abEquipamentosTable)
        .where(and(eq(abEquipamentosTable.tenantId, tenantId), eq(abEquipamentosTable.ativo, true)));
      const equipamentoPorFicha = new Map<string, typeof equipamentos[number]>();
      const vinculos = fichaIds.length ? await tx.select().from(abFichaEquipamentosTable)
        .where(and(eq(abFichaEquipamentosTable.tenantId, tenantId), inArray(abFichaEquipamentosTable.fichaId, fichaIds))) : [];
      for (const vinculo of vinculos) {
        const equipamento = equipamentos.find((item) => item.id === vinculo.equipamentoId);
        if (equipamento && !equipamentoPorFicha.has(vinculo.fichaId)) equipamentoPorFicha.set(vinculo.fichaId, equipamento);
      }

      const base = previsao.adultosEquivalentes === null ? previsao.ocupacao : Number(previsao.adultosEquivalentes);
      const pendencias: string[] = [];
      const criadas: string[] = [];
      const jaExistentes: string[] = [];
      const inicioServico = `${entrada.data.data}T${horario}`;
      const duracao = numeroParametro(config, "producao.duracao_padrao_min", entrada.data.servico) ?? 90;

      for (const item of itens) {
        const ficha = fichaPorId.get(item.fichaId);
        if (!ficha) { pendencias.push(`Ficha ${item.fichaNome} não encontrada`); continue; }
        if (ficha.status === "pendente" || ficha.status === "rascunho") {
          pendencias.push(`${ficha.nome}: ficha ${ficha.status} — ordem criada para revisão, compra automática bloqueada.`);
        }
        const porcoes = Math.ceil(base * Number(item.porcoesPorPax));
        const equipamento = equipamentoPorFicha.get(ficha.id) ?? null;
        let quantidade = 0;
        if (ficha.pesoPorcaoG) quantidade = porcoes * Number(ficha.pesoPorcaoG);
        else {
          const escala = escalarReceita({
            id: ficha.id,
            nome: ficha.nome,
            rendimentoPorcoes: Number(ficha.rendimentoPorcoes),
            ingredientes: (insumosPorFicha.get(ficha.id) ?? []).map((insumo) => ({
              nome: insumo.insumoNome,
              unidade: insumo.unidadeBase as "g" | "ml" | "un",
              quantidadeTotal: Number(insumo.quantidadePorPorcao) * Number(ficha.rendimentoPorcoes),
              fatorCorrecao: Number(insumo.fatorCorrecao),
            })),
          }, porcoes);
          quantidade = escala.ingredientes.reduce((soma, linha) => linha.unidade === "g" ? soma + linha.bruto : soma, 0);
          pendencias.push(...escala.pendencias.map((pendencia) => `${ficha.nome}: ${pendencia}`));
        }
        const lotes = equipamento?.capacidadePorCiclo
          ? Math.ceil(porcoes / Number(equipamento.capacidadePorCiclo))
          : null;
        const inicio = new Date(new Date(`${inicioServico}:00`).getTime() - duracao * 60_000);

        if (equipamento) {
          const conflito = await ordemConflitante(tx, tenantId, equipamento.id, inicio, new Date(`${inicioServico}:00`));
          if (conflito) {
            pendencias.push(`${ficha.nome}: equipamento ${equipamento.nome} ocupado no horário — ordem não criada.`);
            continue;
          }
        }

        // Idempotência por (data, serviço, ficha): gerar de novo devolve a ordem
        // existente em vez de duplicar a produção do mesmo prato.
        const [existente] = await tx
          .select({ id: abProducaoOrdensTable.id })
          .from(abProducaoOrdensTable)
          .where(
            and(
              eq(abProducaoOrdensTable.tenantId, tenantId),
              eq(abProducaoOrdensTable.data, entrada.data.data),
              eq(abProducaoOrdensTable.servico, entrada.data.servico),
              eq(abProducaoOrdensTable.fichaId, ficha.id),
            ),
          )
          .limit(1);
        if (existente) {
          jaExistentes.push(existente.id);
          continue;
        }

        const [ordem] = await tx.insert(abProducaoOrdensTable).values({
          tenantId,
          data: entrada.data.data,
          servico: entrada.data.servico,
          cardapioId: menu.id,
          fichaId: ficha.id,
          fichaNome: ficha.nome,
          quantidadePlanejada: String(Number(quantidade.toFixed(3))),
          unidade: "g",
          porcoes,
          lotes,
          equipamentoId: equipamento?.id ?? null,
          inicioPrevisto: inicio,
          fimPrevisto: new Date(`${inicioServico}:00`),
          status: "planejada",
          createdBy: req.user?.sub ?? null,
        }).returning();
        criadas.push(ordem!.id);
      }

      if (jaExistentes.length > 0) {
        pendencias.push(
          `${jaExistentes.length} prato(s) já tinham ordem nesta data/serviço — reaproveitadas, sem duplicar.`,
        );
      }

      return {
        cardapio: menu.nome,
        baseEquivalentes: base,
        ordensCriadas: criadas.length,
        ordens: criadas,
        ordensReaproveitadas: jaExistentes.length,
        pendencias: [...new Set(pendencias)],
      };
    });

    if (resultado.status !== undefined && "erro" in resultado) return res.status(resultado.status).json({ error: resultado.erro, pendencias: resultado.pendencias });
    return res.status(201).json(resultado);
  } catch (error) {
    console.error("[ab-producao] gerar", error);
    return res.status(500).json({ error: "Não foi possível gerar a produção" });
  }
});

// ─── Cronograma e capacidade ───────────────────────────────────────────────

router.get("/tenants/:tenantId/ab/producao/cronograma", async (req, res) => {
  const tenantId = resolveRouteTenant(req);
  if (!tenantId) return res.status(403).json({ error: "Forbidden" });
  if (!abAllowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const filtro = z.object({
    data: dataISO.optional(),
    inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional(),
    fim: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional(),
  }).safeParse(req.query);
  if (!filtro.success) return res.status(422).json({ error: "Filtro inválido" });
  const data = filtro.data.data ?? hojeISO();

  try {
    const dados = await withTenantTx(tenantId, async (tx) => {
      const config = await carregarConfig(tx, tenantId);
      const ordens = await tx.select().from(abProducaoOrdensTable)
        .where(and(
          eq(abProducaoOrdensTable.tenantId, tenantId),
          inArray(abProducaoOrdensTable.status, ["planejada", "aguardando_insumos", "liberada", "em_preparacao", "em_coccao", "em_finalizacao", "concluida"]),
          gte(abProducaoOrdensTable.fimPrevisto, new Date(`${data}T00:00:00`)),
          lte(abProducaoOrdensTable.inicioPrevisto, new Date(`${data}T23:59:59`)),
        ))
        .orderBy(asc(abProducaoOrdensTable.inicioPrevisto));
      const equipamentos = await tx.select().from(abEquipamentosTable)
        .where(and(eq(abEquipamentosTable.tenantId, tenantId), eq(abEquipamentosTable.ativo, true)));
      return { config, ordens, equipamentos };
    });

    const etapas: EtapaProgramada[] = dados.ordens
      .filter((ordem) => ordem.equipamentoId && ordem.fimPrevisto)
      .map((ordem) => ({
        id: ordem.id,
        nome: ordem.fichaNome,
        inicio: ordem.inicioPrevisto.toISOString().slice(0, 16),
        fim: ordem.fimPrevisto!.toISOString().slice(0, 16),
        fimComHigienizacao: new Date(ordem.fimPrevisto!.getTime() + 0).toISOString().slice(0, 16),
        equipamentoId: ordem.equipamentoId,
        diasAntesDoServico: 0,
      }));

    const conflitos = detectarConflitos(etapas);
    const janelaInicio = String(dados.config.valores["producao.janela_inicio"] ?? "06:00");
    const janelaFim = String(dados.config.valores["producao.janela_fim"] ?? "23:00");
    const minutosJanela = Math.max(0, (Number(janelaFim.slice(0, 2)) * 60 + Number(janelaFim.slice(3))) - (Number(janelaInicio.slice(0, 2)) * 60 + Number(janelaInicio.slice(3))));

    const capacidade = dados.equipamentos.map((equipamento) => {
      const usadas = dados.ordens.filter((ordem) => ordem.equipamentoId === equipamento.id && ordem.fimPrevisto);
      const minutos = usadas.reduce((soma, ordem) => soma + Math.round((ordem.fimPrevisto!.getTime() - ordem.inicioPrevisto.getTime()) / 60_000), 0);
      return {
        id: equipamento.id,
        nome: equipamento.nome,
        tipo: equipamento.tipo,
        status: equipamento.status,
        capacidadePorCiclo: equipamento.capacidadePorCiclo === null ? null : Number(equipamento.capacidadePorCiclo),
        minutosOcupados: minutos,
        minutosDisponiveis: minutosJanela,
        ocupacaoPercentual: minutosJanela > 0 ? Math.round((minutos / minutosJanela) * 1000) / 10 : null,
        ordens: usadas.length,
      };
    });

    return res.json({
      data,
      janela: { inicio: janelaInicio, fim: janelaFim, minutos: minutosJanela },
      ordens: dados.ordens,
      equipamentos: capacidade,
      conflitos,
      pendencias: conflitos.map((conflito) => `Equipamento ${conflito.equipamentoId}: ${conflito.etapaA} × ${conflito.etapaB}`),
    });
  } catch (error) {
    console.error("[ab-producao] cronograma", error);
    return res.status(500).json({ error: "Não foi possível montar o cronograma" });
  }
});

export default router;
