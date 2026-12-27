import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { tenantsTable } from "./tenants";

/**
 * A&B — conclusão operacional (migration 20261201).
 *
 * ESPELHO tipado da migration `20261201_ab_conclusao_operacional.sql`. Mesma
 * regra do `operations_ab.ts`: o SQL é a fonte do DDL; este arquivo existe para
 * a API consultar com tipagem forte. Divergência entre os dois é bug.
 *
 * As tabelas de ficha/cardápio/sobra vivem em `operations_ab.ts` (foram
 * estendidas por colunas na migration). Aqui ficam apenas as estruturas novas.
 */

const decimal = (name: string, precision = 15, scale = 4) =>
  numeric(name, { precision, scale });

// ─── Configuração por tenant ────────────────────────────────────────────────

export const abParametrosTable = pgTable(
  "ab_parametros",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    escopo: text("escopo").notNull().default("tenant"),
    servico: text("servico"),
    chave: text("chave").notNull(),
    valor: jsonb("valor").notNull(),
    descricao: text("descricao"),
    updatedBy: text("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ab_parametros_chave_uq").on(table.tenantId, table.escopo, sql`coalesce(${table.servico}, '')`, table.chave),
    check("ab_parametros_escopo_check", sql`(${table.escopo} = 'tenant' AND ${table.servico} IS NULL) OR (${table.escopo} = 'servico' AND ${table.servico} IS NOT NULL)`),
  ],
);

export const abParametrosHistoricoTable = pgTable("ab_parametros_historico", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
  parametroId: text("parametro_id"),
  escopo: text("escopo").notNull(),
  servico: text("servico"),
  chave: text("chave").notNull(),
  valorAnterior: jsonb("valor_anterior"),
  valorNovo: jsonb("valor_novo"),
  alteradoPor: text("alterado_por"),
  alteradoEm: timestamp("alterado_em", { withTimezone: true }).notNull().defaultNow(),
});

export const abModuloHabilitadoTable = pgTable("ab_modulo_habilitado", {
  tenantId: text("tenant_id").primaryKey().references(() => tenantsTable.id, { onDelete: "cascade" }),
  habilitado: boolean("habilitado").notNull().default(true),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const abCentrosCustoTable = pgTable(
  "ab_centros_custo",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    tipo: text("tipo").notNull().default("operacional"),
    ativo: boolean("ativo").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  () => [],
);

// ─── Equipamentos ───────────────────────────────────────────────────────────

export const abEquipamentosTable = pgTable(
  "ab_equipamentos",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    tipo: text("tipo").notNull().default("outro"),
    marca: text("marca"),
    modelo: text("modelo"),
    numeroSerie: text("numero_serie"),
    localizacao: text("localizacao"),
    capacidade: decimal("capacidade"),
    unidadeCapacidade: text("unidade_capacidade"),
    gn: integer("gn"),
    programas: jsonb("programas").notNull().default([]),
    acessorios: text("acessorios"),
    capacidadePorCiclo: decimal("capacidade_por_ciclo"),
    minutosPorCiclo: integer("minutos_por_ciclo"),
    minutosHigienizacao: integer("minutos_higienizacao").notNull().default(0),
    consumoEnergetico: decimal("consumo_energetico"),
    restricoes: text("restricoes"),
    status: text("status").notNull().default("disponivel"),
    ativo: boolean("ativo").notNull().default(true),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("ab_equipamentos_status_check", sql`${table.status} IN ('disponivel','manutencao','inativo')`)],
);

// ─── Produção ───────────────────────────────────────────────────────────────

export const abFichaEquipamentosTable = pgTable(
  "ab_ficha_equipamentos",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    fichaId: text("ficha_id").notNull(),
    equipamentoId: text("equipamento_id").notNull(),
    programa: text("programa"),
    temperaturaC: decimal("temperatura_c", 6, 2),
    tempoMin: integer("tempo_min"),
    umidadePercentual: decimal("umidade_percentual", 5, 2),
    gn: integer("gn"),
    acessorios: text("acessorios"),
    capacidade: decimal("capacidade"),
    observacao: text("observacao"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("ab_ficha_equipamentos_uq").on(table.tenantId, table.fichaId, table.equipamentoId)],
);

export const abProducaoOrdensTable = pgTable(
  "ab_producao_ordens",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    data: date("data", { mode: "string" }).notNull(),
    servico: text("servico").notNull(),
    cardapioId: text("cardapio_id"),
    fichaId: text("ficha_id").notNull(),
    fichaNome: text("ficha_nome").notNull(),
    quantidadePlanejada: decimal("quantidade_planejada").notNull(),
    unidade: text("unidade").notNull().default("g"),
    porcoes: integer("porcoes"),
    lotes: integer("lotes"),
    equipamentoId: text("equipamento_id"),
    /** Horário de parede do hotel (sem fuso): programação não pode mudar de dia pelo UTC. */
    inicioPrevisto: timestamp("inicio_previsto", { withTimezone: false }).notNull(),
    fimPrevisto: timestamp("fim_previsto", { withTimezone: false }),
    responsavel: text("responsavel"),
    equipeNecessaria: integer("equipe_necessaria"),
    prioridade: integer("prioridade").notNull().default(3),
    status: text("status").notNull().default("planejada"),
    quantidadeRealizada: decimal("quantidade_realizada"),
    iniciadoEm: timestamp("iniciado_em", { withTimezone: false }),
    concluidoEm: timestamp("concluido_em", { withTimezone: false }),
    observacoes: text("observacoes"),
    versao: integer("versao").notNull().default(1),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ab_producao_ordens_tenant_id_uq").on(table.tenantId, table.id),
    index("ab_producao_ordens_data_idx").on(table.tenantId, table.data, table.servico),
    check("ab_producao_ordens_status_check", sql`${table.status} IN ('planejada','aguardando_insumos','liberada','em_preparacao','em_coccao','em_finalizacao','concluida','cancelada')`),
    check("ab_producao_ordens_prioridade_check", sql`${table.prioridade} BETWEEN 1 AND 5`),
  ],
);

export const abProducaoEtapasTable = pgTable(
  "ab_producao_etapas",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    ordemId: text("ordem_id").notNull(),
    nome: text("nome").notNull(),
    sequencia: integer("sequencia").notNull().default(0),
    duracaoMin: integer("duracao_min").notNull(),
    higienizacaoMin: integer("higienizacao_min").notNull().default(0),
    equipamentoId: text("equipamento_id"),
    inicioPrevisto: timestamp("inicio_previsto", { withTimezone: false }).notNull(),
    fimPrevisto: timestamp("fim_previsto", { withTimezone: false }).notNull(),
    status: text("status").notNull().default("planejada"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ab_producao_etapas_ordem_idx").on(table.tenantId, table.ordemId, table.sequencia)],
);

// ─── Estoque de insumos por posição ─────────────────────────────────────────

export const abEstoqueMovimentosTable = pgTable(
  "ab_estoque_movimentos",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    locationId: text("location_id").notNull(),
    insumoId: text("insumo_id").notNull(),
    tipo: text("tipo").notNull(),
    direcao: text("direcao").notNull(),
    quantidade: decimal("quantidade").notNull(),
    unidade: text("unidade").notNull(),
    custoUnitario: decimal("custo_unitario"),
    valor: decimal("valor", 15, 2),
    lote: text("lote"),
    validade: date("validade", { mode: "string" }),
    transferenciaId: text("transferencia_id"),
    referencia: text("referencia"),
    motivo: text("motivo"),
    idempotencyKey: text("idempotency_key"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ab_estoque_movimentos_idem_uq").on(table.tenantId, table.idempotencyKey),
    index("ab_estoque_movimentos_insumo_idx").on(table.tenantId, table.insumoId, table.createdAt.desc()),
  ],
);

export const abEstoqueReservasTable = pgTable(
  "ab_estoque_reservas",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    locationId: text("location_id").notNull(),
    insumoId: text("insumo_id").notNull(),
    quantidade: decimal("quantidade").notNull(),
    unidade: text("unidade").notNull(),
    origem: text("origem").notNull().default("producao"),
    referencia: text("referencia"),
    status: text("status").notNull().default("ativa"),
    expiraEm: timestamp("expira_em", { withTimezone: true }),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ab_estoque_reservas_saldo_idx").on(table.tenantId, table.locationId, table.insumoId)],
);

export const abInventariosTable = pgTable(
  "ab_inventarios",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    locationId: text("location_id").notNull(),
    data: date("data", { mode: "string" }).notNull(),
    cego: boolean("cego").notNull().default(true),
    status: text("status").notNull().default("aberto"),
    responsavel: text("responsavel"),
    aprovadoPor: text("aprovado_por"),
    aprovadoEm: timestamp("aprovado_em", { withTimezone: true }),
    observacao: text("observacao"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("ab_inventarios_tenant_id_uq").on(table.tenantId, table.id)],
);

export const abInventarioItensTable = pgTable(
  "ab_inventario_itens",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    inventarioId: text("inventario_id").notNull(),
    insumoId: text("insumo_id").notNull(),
    saldoSistema: decimal("saldo_sistema"),
    saldoContado: decimal("saldo_contado"),
    divergencia: decimal("divergencia"),
    custoUnitario: decimal("custo_unitario"),
    unidade: text("unidade").notNull().default("g"),
    observacao: text("observacao"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("ab_inventario_itens_uq").on(table.tenantId, table.inventarioId, table.insumoId)],
);

export const abEstoqueAvaliacoesTable = pgTable(
  "ab_estoque_avaliacoes",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    data: date("data", { mode: "string" }).notNull(),
    locationId: text("location_id"),
    valorTotal: decimal("valor_total", 15, 2).notNull(),
    origem: text("origem").notNull().default("snapshot"),
    observacao: text("observacao"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ab_estoque_avaliacoes_data_idx").on(table.tenantId, table.data)],
);

// ─── Financeiro ─────────────────────────────────────────────────────────────

export const abReceitaAtribuicaoTable = pgTable(
  "ab_receita_atribuicao",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    pensionamento: text("pensionamento").notNull(),
    valorPessoaDia: decimal("valor_pessoa_dia", 15, 2).notNull(),
    vigenciaInicio: date("vigencia_inicio", { mode: "string" }).notNull(),
    vigenciaFim: date("vigencia_fim", { mode: "string" }),
    ativo: boolean("ativo").notNull().default(true),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("ab_receita_atribuicao_uq").on(table.tenantId, table.pensionamento, table.vigenciaInicio)],
);

export const abDespesasRestauranteTable = pgTable(
  "ab_despesas_restaurante",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    data: date("data", { mode: "string" }).notNull(),
    categoria: text("categoria").notNull(),
    descricao: text("descricao"),
    valor: decimal("valor", 15, 2).notNull(),
    centroCustoId: text("centro_custo_id"),
    origem: text("origem").notNull().default("manual"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ab_despesas_restaurante_idx").on(table.tenantId, table.data.desc(), table.categoria)],
);

// ─── Equipe extra ───────────────────────────────────────────────────────────

export const abExtrasTable = pgTable(
  "ab_extras",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    telefone: text("telefone"),
    whatsapp: text("whatsapp"),
    funcao: text("funcao").notNull(),
    experiencia: text("experiencia"),
    disponibilidade: jsonb("disponibilidade").notNull().default([]),
    valorDiaUtil: decimal("valor_dia_util", 15, 2),
    valorSabado: decimal("valor_sabado", 15, 2),
    valorDomingo: decimal("valor_domingo", 15, 2),
    valorFeriado: decimal("valor_feriado", 15, 2),
    baseValor: text("base_valor").notNull().default("dia"),
    ativo: boolean("ativo").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ab_extras_funcao_idx").on(table.tenantId, table.funcao, table.ativo)],
);

export const abExtrasConvocacoesTable = pgTable(
  "ab_extras_convocacoes",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    extraId: text("extra_id").notNull(),
    data: date("data", { mode: "string" }).notNull(),
    servico: text("servico"),
    tipoDia: text("tipo_dia").notNull(),
    horas: decimal("horas", 6, 2),
    valor: decimal("valor", 15, 2).notNull(),
    status: text("status").notNull().default("prevista"),
    autorizadoPor: text("autorizado_por"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ab_extras_convocacoes_idx").on(table.tenantId, table.data, table.status)],
);

export const abProdutividadeFuncaoTable = pgTable(
  "ab_produtividade_funcao",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    funcao: text("funcao").notNull(),
    refeicoesPorHora: decimal("refeicoes_por_hora", 10, 3).notNull(),
    horasTurno: decimal("horas_turno", 5, 2).notNull().default("8"),
    custoHora: decimal("custo_hora", 15, 2),
    fonte: text("fonte").notNull().default("manual"),
    observacao: text("observacao"),
    updatedBy: text("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("ab_produtividade_funcao_tenant_idx").on(table.tenantId, table.funcao)],
);

// ─── Alertas e aprovação de cardápio ────────────────────────────────────────

export const abAlertasTable = pgTable(
  "ab_alertas",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    chave: text("chave").notNull(),
    origem: text("origem").notNull(),
    gravidade: text("gravidade").notNull(),
    titulo: text("titulo").notNull(),
    detalhe: text("detalhe").notNull(),
    responsavel: text("responsavel"),
    recomendacao: text("recomendacao"),
    prazoEm: date("prazo_em", { mode: "string" }),
    situacao: text("situacao").notNull().default("aberto"),
    evidencias: jsonb("evidencias").notNull().default({}),
    primeiraDeteccao: timestamp("primeira_deteccao", { withTimezone: true }).notNull().defaultNow(),
    ultimaDeteccao: timestamp("ultima_deteccao", { withTimezone: true }).notNull().defaultNow(),
    atualizadoPor: text("atualizado_por"),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("ab_alertas_chave_uq").on(table.tenantId, table.chave)],
);

export const abCardapioAprovacoesTable = pgTable("ab_cardapio_aprovacoes", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
  cardapioId: text("cardapio_id").notNull(),
  versao: integer("versao").notNull(),
  status: text("status").notNull(),
  aprovadoPor: text("aprovado_por"),
  aprovadoEm: timestamp("aprovado_em", { withTimezone: true }),
  observacao: text("observacao"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type AbParametro = typeof abParametrosTable.$inferSelect;
export type AbEquipamento = typeof abEquipamentosTable.$inferSelect;
export type AbProducaoOrdem = typeof abProducaoOrdensTable.$inferSelect;
export type AbEstoqueMovimento = typeof abEstoqueMovimentosTable.$inferSelect;
export type AbEstoqueReserva = typeof abEstoqueReservasTable.$inferSelect;
export type AbInventario = typeof abInventariosTable.$inferSelect;
export type AbAlerta = typeof abAlertasTable.$inferSelect;
export type AbExtra = typeof abExtrasTable.$inferSelect;

// ─── Matriz semanal de cardápio (migration 20261202) ────────────────────────
//
// Documento original estruturado, sem fichas: o vínculo com a ficha técnica é
// feito depois, item a item. `servico = 'outro'` + `finalidadeConfirmada =
// false` é o estado honesto até o hotel confirmar se a matriz é almoço, jantar
// ou semana alternada.

export const abCardapioMatrizesTable = pgTable(
  "ab_cardapio_matrizes",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    nome: text("nome").notNull(),
    origem: text("origem").notNull().default("colagem"),
    origemNomeArquivo: text("origem_nome_arquivo"),
    origemHash: text("origem_hash").notNull(),
    servico: text("servico").notNull().default("outro"),
    finalidadeConfirmada: boolean("finalidade_confirmada").notNull().default(false),
    status: text("status").notNull().default("rascunho"),
    versao: integer("versao").notNull().default(1),
    observacao: text("observacao"),
    createdBy: text("created_by").notNull(),
    confirmadoPor: text("confirmado_por"),
    confirmadoEm: timestamp("confirmado_em", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ab_cardapio_matrizes_tenant_id_uq").on(table.tenantId, table.id),
    uniqueIndex("ab_cardapio_matrizes_origem_uq").on(table.tenantId, table.origemHash),
    index("ab_cardapio_matrizes_tenant_idx").on(table.tenantId, table.status, table.createdAt),
    check("ab_cardapio_matrizes_finalidade_check", sql`NOT ${table.finalidadeConfirmada} OR ${table.servico} <> 'outro'`),
    check("ab_cardapio_matrizes_confirmacao_check", sql`${table.status} <> 'confirmada' OR ${table.finalidadeConfirmada}`),
  ],
);

export const abCardapioMatrizItensTable = pgTable(
  "ab_cardapio_matriz_itens",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    matrizId: text("matriz_id").notNull(),
    secao: text("secao").notNull(),
    posicao: text("posicao"),
    tipo: text("tipo").notNull(),
    grupoExibicao: text("grupo_exibicao"),
    diaSemana: integer("dia_semana"),
    item: text("item").notNull(),
    destinoSobra: text("destino_sobra"),
    fichaId: text("ficha_id"),
    /**
     * Item comprado pronto do fornecedor (chips, coxinha, pão de queijo
     * industrializado…): não existe ficha de produção e o item não entra no
     * briefing da cozinha. Substitui o vínculo de ficha — nunca convive com ele.
     */
    comprado: boolean("comprado").notNull().default(false),
    /**
     * Insumo de compra do item comprado (catálogo `insumos`, preço por unidade
     * base). Só faz sentido com `comprado=true`: é ele que transforma a
     * quantidade em custo. Sem FK dura, como o vínculo de ficha.
     */
    insumoId: text("insumo_id"),
    /** Fatia do grupo (0..100). Obrigatório para item rateado por gramatura. */
    porcentagem: numeric("porcentagem", { precision: 7, scale: 4 }),
    /**
     * Unidades por hóspede (confeitaria: 0,6 pão de queijo por pessoa). É a
     * outra semântica de cardápio — nunca convive com `porcentagem`.
     */
    quantidadePorPax: numeric("quantidade_por_pax", { precision: 10, scale: 4 }),
    medida: text("medida"),
    /** "DIÁRIO", "SÁBADO E QUINTA"… só informativo da pré-produção. */
    diasProducao: text("dias_producao"),
    ativo: boolean("ativo").notNull().default(true),
    ordem: integer("ordem").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ab_cardapio_matriz_itens_tenant_id_uq").on(table.tenantId, table.id),
    uniqueIndex("ab_cardapio_matriz_itens_origem_uq").on(table.tenantId, table.matrizId, table.ordem),
    index("ab_cardapio_matriz_itens_matriz_idx").on(table.tenantId, table.matrizId, table.secao, table.diaSemana, table.posicao),
    check("ab_cardapio_matriz_itens_posicao_secao_check", sql`${table.secao} <> 'churrasco' OR ${table.posicao} IS NULL`),
    check(
      "ab_cardapio_matriz_itens_porcentagem_check",
      sql`${table.porcentagem} IS NULL OR (${table.porcentagem} >= 0 AND ${table.porcentagem} <= 100)`,
    ),
    check(
      "ab_cardapio_matriz_itens_quantidade_pax_check",
      sql`${table.quantidadePorPax} IS NULL OR (${table.quantidadePorPax} >= 0 AND ${table.quantidadePorPax} <= 1000)`,
    ),
    check(
      "ab_cardapio_matriz_itens_medida_check",
      sql`${table.medida} IS NULL OR ${table.medida} IN ('g', 'kg', 'unidade', 'fatia', 'porcao', 'litro', 'inteira')`,
    ),
    check(
      "ab_cardapio_matriz_itens_calculo_check",
      sql`${table.porcentagem} IS NULL OR ${table.quantidadePorPax} IS NULL`,
    ),
    check(
      "ab_cardapio_matriz_itens_comprado_ficha_check",
      sql`NOT ${table.comprado} OR ${table.fichaId} IS NULL`,
    ),
    check(
      "ab_cardapio_matriz_itens_comprado_insumo_check",
      sql`${table.comprado} OR ${table.insumoId} IS NULL`,
    ),
    index("ab_cardapio_matriz_itens_insumo_idx").on(table.tenantId, table.insumoId),
  ],
);

/**
 * Quantitativo calculado do dia (snapshot).
 *
 * Existe para que editar o modelo NÃO reescreva o que já foi produzido: cada
 * geração grava aqui o que foi calculado com a gramatura e o pax daquele dia.
 * É também o "produzido" da conta `consumido = produzido − sobra`, que alimenta
 * a sugestão de percentual.
 *
 * `quantidade_g` é sempre gramas, mesmo quando a medida operacional é unidade —
 * somar quilos com unidades é o erro que este campo evita.
 */
export const abCardapioQuantitativosTable = pgTable(
  "ab_cardapio_quantitativos",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantId: text("tenant_id").notNull().references(() => tenantsTable.id, { onDelete: "cascade" }),
    matrizId: text("matriz_id").notNull(),
    matrizItemId: text("matriz_item_id").notNull(),
    data: date("data", { mode: "string" }).notNull(),
    servico: text("servico").notNull(),
    secao: text("secao").notNull(),
    posicao: text("posicao"),
    diaSemana: integer("dia_semana"),
    item: text("item").notNull(),
    porcentagem: numeric("porcentagem", { precision: 7, scale: 4 }),
    gramaturaG: numeric("gramatura_g", { precision: 10, scale: 3 }),
    paxEquivalente: numeric("pax_equivalente", { precision: 12, scale: 3 }).notNull().default("0"),
    quantidadeG: numeric("quantidade_g", { precision: 14, scale: 3 }).notNull().default("0"),
    medida: text("medida"),
    quantidadePorPax: numeric("quantidade_por_pax", { precision: 10, scale: 4 }),
    pendencias: text("pendencias").array().notNull().default(sql`'{}'::text[]`),
    geradoPor: text("gerado_por"),
    geradoEm: timestamp("gerado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ab_cardapio_quantitativos_item_data_uq").on(table.tenantId, table.matrizItemId, table.data),
    index("ab_cardapio_quantitativos_matriz_data_idx").on(table.tenantId, table.matrizId, table.data),
    index("ab_cardapio_quantitativos_data_idx").on(table.tenantId, table.data),
    check(
      "ab_cardapio_quantitativos_pax_check",
      sql`${table.paxEquivalente} >= 0 AND ${table.quantidadeG} >= 0`,
    ),
  ],
);

export type AbCardapioQuantitativo = typeof abCardapioQuantitativosTable.$inferSelect;
