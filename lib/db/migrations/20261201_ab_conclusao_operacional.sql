-- AB-CONCLUSAO (2026-12-01): parâmetros, equipamentos, produção, estoque por
-- insumo, reservas, inventário, CMV, equipe extra, alertas e aprovação de
-- cardápio.
--
-- Regras de segurança desta migration:
--   * IDEMPOTENTE (IF NOT EXISTS / DO blocks): o boot da API aplica pendências e
--     um deploy repetido não pode falhar nem recriar estrutura.
--   * NADA é apagado. Colunas novas são nullable ou têm default compatível.
--   * Toda tabela nova tem RLS por `current_setting('app.tenant_id')` e grant
--     para o role da aplicação quando ele existe.
--   * Fonte de verdade física:
--       - produto de catálogo: hotel_stock_location_balances (HOTEL-01);
--       - insumo de A&B: ab_estoque_insumos, cujas movimentações passam a ser
--         registradas em ab_estoque_movimentos (um único caminho de escrita);
--       - ab_estoque_saldos continua espelho consolidado de leitura.
--     Nenhuma rotina escreve nas duas representações ao mesmo tempo.

-- ─── 1) Configuração auditável por tenant ───────────────────────────────────
CREATE TABLE IF NOT EXISTS ab_parametros (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- 'tenant' = vale para o hotel; 'servico' = específico de refeição.
  escopo text NOT NULL DEFAULT 'tenant' CHECK (escopo IN ('tenant', 'servico')),
  servico text CHECK (servico IN (
    'cafe_manha','lanche_manha','almoco','lanche_tarde','jantar','refeitorio','evento','outro'
  )),
  chave text NOT NULL CHECK (length(btrim(chave)) > 0),
  valor jsonb NOT NULL,
  descricao text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((escopo = 'tenant' AND servico IS NULL) OR (escopo = 'servico' AND servico IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_parametros_chave_uq
  ON ab_parametros (tenant_id, escopo, coalesce(servico, ''), chave);
CREATE INDEX IF NOT EXISTS ab_parametros_tenant_idx ON ab_parametros (tenant_id, chave);

CREATE TABLE IF NOT EXISTS ab_parametros_historico (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  parametro_id text,
  escopo text NOT NULL,
  servico text,
  chave text NOT NULL,
  valor_anterior jsonb,
  valor_novo jsonb,
  alterado_por text,
  alterado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ab_parametros_historico_tenant_idx
  ON ab_parametros_historico (tenant_id, chave, alterado_em DESC);

CREATE TABLE IF NOT EXISTS ab_modulo_habilitado (
  tenant_id text PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  habilitado boolean NOT NULL DEFAULT true,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ab_centros_custo (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(btrim(nome)) > 0),
  tipo text NOT NULL DEFAULT 'operacional' CHECK (tipo IN (
    'cozinha','restaurante','cafe_manha','almoco','jantar','lanches','refeitorio',
    'confeitaria','bar','quiosque','eventos','operacional','outro'
  )),
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_centros_custo_nome_uq ON ab_centros_custo (tenant_id, lower(btrim(nome)));

-- ─── 2) Equipamentos e capacidade produtiva ─────────────────────────────────
CREATE TABLE IF NOT EXISTS ab_equipamentos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(btrim(nome)) > 0),
  tipo text NOT NULL DEFAULT 'outro',
  marca text,
  modelo text,
  numero_serie text,
  localizacao text,
  capacidade numeric(15,4) CHECK (capacidade IS NULL OR capacidade > 0),
  unidade_capacidade text,
  gn integer CHECK (gn IS NULL OR (gn >= 0 AND gn <= 200)),
  programas jsonb NOT NULL DEFAULT '[]'::jsonb,
  acessorios text,
  capacidade_por_ciclo numeric(15,4) CHECK (capacidade_por_ciclo IS NULL OR capacidade_por_ciclo > 0),
  minutos_por_ciclo integer CHECK (minutos_por_ciclo IS NULL OR minutos_por_ciclo >= 0),
  minutos_higienizacao integer NOT NULL DEFAULT 0 CHECK (minutos_higienizacao >= 0),
  consumo_energetico numeric(15,4),
  restricoes text,
  status text NOT NULL DEFAULT 'disponivel' CHECK (status IN ('disponivel','manutencao','inativo')),
  ativo boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_equipamentos_nome_uq ON ab_equipamentos (tenant_id, lower(btrim(nome)));

-- Equipamentos compatíveis com cada ficha (programa/temperatura/acessórios).
CREATE TABLE IF NOT EXISTS ab_ficha_equipamentos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ficha_id text NOT NULL,
  equipamento_id text NOT NULL,
  programa text,
  temperatura_c numeric(6,2),
  tempo_min integer CHECK (tempo_min IS NULL OR tempo_min >= 0),
  umidade_percentual numeric(5,2) CHECK (umidade_percentual IS NULL OR (umidade_percentual >= 0 AND umidade_percentual <= 100)),
  gn integer,
  acessorios text,
  capacidade numeric(15,4),
  observacao text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_ficha_equipamentos_uq
  ON ab_ficha_equipamentos (tenant_id, ficha_id, equipamento_id);

-- ─── 3) Produção: ordens e etapas (horário de parede do hotel) ─────────────
CREATE TABLE IF NOT EXISTS ab_producao_ordens (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  data date NOT NULL,
  servico text NOT NULL CHECK (servico IN (
    'cafe_manha','lanche_manha','almoco','lanche_tarde','jantar','refeitorio','evento','outro'
  )),
  cardapio_id text,
  ficha_id text NOT NULL,
  ficha_nome text NOT NULL,
  quantidade_planejada numeric(15,4) NOT NULL CHECK (quantidade_planejada >= 0),
  unidade text NOT NULL DEFAULT 'g' CHECK (unidade IN ('g','ml','un')),
  porcoes integer CHECK (porcoes IS NULL OR porcoes >= 0),
  lotes integer CHECK (lotes IS NULL OR lotes >= 0),
  equipamento_id text,
  inicio_previsto timestamp NOT NULL,
  fim_previsto timestamp,
  responsavel text,
  equipe_necessaria integer CHECK (equipe_necessaria IS NULL OR equipe_necessaria >= 0),
  prioridade integer NOT NULL DEFAULT 3 CHECK (prioridade BETWEEN 1 AND 5),
  status text NOT NULL DEFAULT 'planejada' CHECK (status IN (
    'planejada','aguardando_insumos','liberada','em_preparacao','em_coccao',
    'em_finalizacao','concluida','cancelada'
  )),
  quantidade_realizada numeric(15,4) CHECK (quantidade_realizada IS NULL OR quantidade_realizada >= 0),
  iniciado_em timestamp,
  concluido_em timestamp,
  observacoes text,
  versao integer NOT NULL DEFAULT 1,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ab_producao_ordens_data_idx
  ON ab_producao_ordens (tenant_id, data, servico);
CREATE INDEX IF NOT EXISTS ab_producao_ordens_equipamento_idx
  ON ab_producao_ordens (tenant_id, equipamento_id, inicio_previsto);

CREATE UNIQUE INDEX IF NOT EXISTS ab_producao_ordens_tenant_id_uq
  ON ab_producao_ordens (tenant_id, id);

CREATE TABLE IF NOT EXISTS ab_producao_etapas (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ordem_id text NOT NULL,
  nome text NOT NULL,
  sequencia integer NOT NULL DEFAULT 0 CHECK (sequencia >= 0),
  duracao_min integer NOT NULL CHECK (duracao_min >= 0),
  higienizacao_min integer NOT NULL DEFAULT 0 CHECK (higienizacao_min >= 0),
  equipamento_id text,
  inicio_previsto timestamp NOT NULL,
  fim_previsto timestamp NOT NULL,
  status text NOT NULL DEFAULT 'planejada',
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, ordem_id)
    REFERENCES ab_producao_ordens (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ab_producao_etapas_ordem_idx
  ON ab_producao_etapas (tenant_id, ordem_id, sequencia);

-- ─── 4) Movimentações de insumo por posição ─────────────────────────────────
CREATE TABLE IF NOT EXISTS ab_estoque_movimentos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  location_id text NOT NULL,
  insumo_id text NOT NULL,
  tipo text NOT NULL CHECK (tipo IN (
    'entrada','recebimento','requisicao','transferencia_saida','transferencia_entrada',
    'aceite','devolucao','saida_producao','consumo','semiacabado','retorno',
    'descarte','inventario','ajuste','reversao'
  )),
  direcao text NOT NULL CHECK (direcao IN ('entrada','saida')),
  quantidade numeric(15,4) NOT NULL CHECK (quantidade > 0),
  unidade text NOT NULL CHECK (unidade IN ('g','ml','un')),
  custo_unitario numeric(15,4),
  valor numeric(15,2),
  lote text,
  validade date,
  -- Agrupa as duas pontas de uma transferência (saída + entrada).
  transferencia_id text,
  referencia text,
  motivo text,
  -- Idempotência: repetir a mesma operação não soma duas vezes.
  idempotency_key text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_estoque_movimentos_idem_uq
  ON ab_estoque_movimentos (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ab_estoque_movimentos_insumo_idx
  ON ab_estoque_movimentos (tenant_id, insumo_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ab_estoque_movimentos_local_idx
  ON ab_estoque_movimentos (tenant_id, location_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ab_estoque_reservas (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  location_id text NOT NULL,
  insumo_id text NOT NULL,
  quantidade numeric(15,4) NOT NULL CHECK (quantidade > 0),
  unidade text NOT NULL CHECK (unidade IN ('g','ml','un')),
  origem text NOT NULL DEFAULT 'producao' CHECK (origem IN ('producao','manual','evento')),
  referencia text,
  status text NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa','consumida','liberada')),
  expira_em timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ab_estoque_reservas_saldo_idx
  ON ab_estoque_reservas (tenant_id, location_id, insumo_id)
  WHERE status = 'ativa';

CREATE TABLE IF NOT EXISTS ab_inventarios (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  location_id text NOT NULL,
  data date NOT NULL,
  cego boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','contado','aprovado','cancelado')),
  responsavel text,
  aprovado_por text,
  aprovado_em timestamptz,
  observacao text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ab_inventarios_tenant_idx ON ab_inventarios (tenant_id, data DESC);

CREATE UNIQUE INDEX IF NOT EXISTS ab_inventarios_tenant_id_uq ON ab_inventarios (tenant_id, id);

CREATE TABLE IF NOT EXISTS ab_inventario_itens (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  inventario_id text NOT NULL,
  insumo_id text NOT NULL,
  saldo_sistema numeric(15,4),
  saldo_contado numeric(15,4) CHECK (saldo_contado IS NULL OR saldo_contado >= 0),
  divergencia numeric(15,4),
  custo_unitario numeric(15,4),
  unidade text NOT NULL DEFAULT 'g' CHECK (unidade IN ('g','ml','un')),
  observacao text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, inventario_id)
    REFERENCES ab_inventarios (tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_inventario_itens_uq
  ON ab_inventario_itens (tenant_id, inventario_id, insumo_id);

-- ─── 5) Avaliação de estoque e financeiro ──────────────────────────────────
CREATE TABLE IF NOT EXISTS ab_estoque_avaliacoes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  data date NOT NULL,
  location_id text,
  valor_total numeric(15,2) NOT NULL CHECK (valor_total >= 0),
  origem text NOT NULL DEFAULT 'snapshot' CHECK (origem IN ('snapshot','inventario')),
  observacao text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_estoque_avaliacoes_uq
  ON ab_estoque_avaliacoes (tenant_id, data, coalesce(location_id, ''));

CREATE TABLE IF NOT EXISTS ab_receita_atribuicao (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  pensionamento text NOT NULL CHECK (length(btrim(pensionamento)) > 0),
  valor_pessoa_dia numeric(15,2) NOT NULL CHECK (valor_pessoa_dia >= 0),
  vigencia_inicio date NOT NULL DEFAULT current_date,
  vigencia_fim date,
  ativo boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (vigencia_fim IS NULL OR vigencia_fim >= vigencia_inicio)
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_receita_atribuicao_uq
  ON ab_receita_atribuicao (tenant_id, pensionamento, vigencia_inicio);

CREATE TABLE IF NOT EXISTS ab_despesas_restaurante (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  data date NOT NULL,
  categoria text NOT NULL CHECK (categoria IN (
    'alimentos','bebidas','mao_de_obra_fixa','extras','energia','gas','agua',
    'limpeza','manutencao','outros'
  )),
  descricao text,
  valor numeric(15,2) NOT NULL CHECK (valor >= 0),
  centro_custo_id text,
  origem text NOT NULL DEFAULT 'manual',
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ab_despesas_restaurante_idx
  ON ab_despesas_restaurante (tenant_id, data DESC, categoria);

-- ─── 6) Equipe extra ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ab_extras (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(btrim(nome)) > 0),
  telefone text,
  whatsapp text,
  funcao text NOT NULL,
  experiencia text,
  disponibilidade jsonb NOT NULL DEFAULT '[]'::jsonb,
  valor_dia_util numeric(15,2) CHECK (valor_dia_util IS NULL OR valor_dia_util >= 0),
  valor_sabado numeric(15,2) CHECK (valor_sabado IS NULL OR valor_sabado >= 0),
  valor_domingo numeric(15,2) CHECK (valor_domingo IS NULL OR valor_domingo >= 0),
  valor_feriado numeric(15,2) CHECK (valor_feriado IS NULL OR valor_feriado >= 0),
  base_valor text NOT NULL DEFAULT 'dia' CHECK (base_valor IN ('dia','hora')),
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ab_extras_funcao_idx ON ab_extras (tenant_id, funcao, ativo);

CREATE TABLE IF NOT EXISTS ab_extras_convocacoes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  extra_id text NOT NULL,
  data date NOT NULL,
  servico text,
  tipo_dia text NOT NULL CHECK (tipo_dia IN ('util','sabado','domingo','feriado')),
  horas numeric(6,2),
  valor numeric(15,2) NOT NULL CHECK (valor >= 0),
  status text NOT NULL DEFAULT 'prevista' CHECK (status IN ('prevista','confirmada','realizada','cancelada')),
  autorizado_por text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ab_extras_convocacoes_idx
  ON ab_extras_convocacoes (tenant_id, data, status);

-- Produtividade e custo por função (base do dimensionamento de equipe).
CREATE TABLE IF NOT EXISTS ab_produtividade_funcao (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  funcao text NOT NULL CHECK (length(btrim(funcao)) > 0),
  refeicoes_por_hora numeric(10,3) NOT NULL CHECK (refeicoes_por_hora > 0),
  horas_turno numeric(5,2) NOT NULL DEFAULT 8 CHECK (horas_turno > 0 AND horas_turno <= 24),
  custo_hora numeric(15,2) CHECK (custo_hora IS NULL OR custo_hora >= 0),
  fonte text NOT NULL DEFAULT 'manual' CHECK (fonte IN ('manual','historico')),
  observacao text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_produtividade_funcao_uq
  ON ab_produtividade_funcao (tenant_id, lower(btrim(funcao)));

-- ─── 7) Alertas persistidos (regra calculada + situação humana) ────────────
CREATE TABLE IF NOT EXISTS ab_alertas (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  chave text NOT NULL,
  origem text NOT NULL,
  gravidade text NOT NULL CHECK (gravidade IN ('critico','alto','medio','baixo')),
  titulo text NOT NULL,
  detalhe text NOT NULL,
  responsavel text,
  recomendacao text,
  prazo_em date,
  situacao text NOT NULL DEFAULT 'aberto' CHECK (situacao IN ('aberto','reconhecido','resolvido','ignorado')),
  evidencias jsonb NOT NULL DEFAULT '{}'::jsonb,
  primeira_deteccao timestamptz NOT NULL DEFAULT now(),
  ultima_deteccao timestamptz NOT NULL DEFAULT now(),
  atualizado_por text,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_alertas_chave_uq ON ab_alertas (tenant_id, chave);
CREATE INDEX IF NOT EXISTS ab_alertas_situacao_idx ON ab_alertas (tenant_id, situacao, gravidade);

-- ─── 8) Aprovação e versão de cardápio ────────────────────────────────────
CREATE TABLE IF NOT EXISTS ab_cardapio_aprovacoes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  cardapio_id text NOT NULL,
  versao integer NOT NULL CHECK (versao > 0),
  status text NOT NULL CHECK (status IN ('enviado','aprovado','rejeitado')),
  aprovado_por text,
  aprovado_em timestamptz,
  observacao text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ab_cardapio_aprovacoes_idx
  ON ab_cardapio_aprovacoes (tenant_id, cardapio_id, versao DESC);

-- ─── 9) Ficha técnica: identificação, versionamento e rendimento ──────────
-- Guardado por to_regclass: homologação pode estar com o módulo A&B ainda não
-- migrado; a migration não pode quebrar o boot por causa disso.
DO $$ BEGIN
  IF to_regclass('public.ab_fichas_tecnicas') IS NULL THEN
    RAISE NOTICE 'ab_fichas_tecnicas ausente: colunas de ficha não aplicadas';
    RETURN;
  END IF;
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS codigo text;
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS categoria text;
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS versao integer NOT NULL DEFAULT 1;
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'rascunho';
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS descricao text;
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS imagem_url text;
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS documento_original text;
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS autor text;
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS revisao_em date;
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS peso_final_g numeric(15,3);
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS peso_porcao_g numeric(15,3);
  ALTER TABLE ab_fichas_tecnicas ADD COLUMN IF NOT EXISTS rendimento_percentual numeric(6,2);
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ab_fichas_tecnicas_status_check'
      AND conrelid = 'ab_fichas_tecnicas'::regclass
  ) THEN
    ALTER TABLE ab_fichas_tecnicas ADD CONSTRAINT ab_fichas_tecnicas_status_check
      CHECK (status IN ('rascunho','pendente','validada','inativa'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ab_fichas_tecnicas_peso_positivo_check'
      AND conrelid = 'ab_fichas_tecnicas'::regclass
  ) THEN
    ALTER TABLE ab_fichas_tecnicas ADD CONSTRAINT ab_fichas_tecnicas_peso_positivo_check
      CHECK ((peso_final_g IS NULL OR peso_final_g > 0)
         AND (peso_porcao_g IS NULL OR peso_porcao_g > 0)
         AND (rendimento_percentual IS NULL OR (rendimento_percentual > 0 AND rendimento_percentual <= 100)));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ab_fichas_tecnicas_codigo_uq
  ON ab_fichas_tecnicas (tenant_id, codigo) WHERE codigo IS NOT NULL;

-- ─── 10) Cardápio: posição de buffet (não substitui categoria/grupo) ───────
DO $$ BEGIN
  IF to_regclass('public.ab_cardapio_itens') IS NULL THEN
    RAISE NOTICE 'ab_cardapio_itens ausente: colunas de posição não aplicadas';
    RETURN;
  END IF;
  ALTER TABLE ab_cardapio_itens ADD COLUMN IF NOT EXISTS posicao text;
  ALTER TABLE ab_cardapio_itens ADD COLUMN IF NOT EXISTS aprovado boolean NOT NULL DEFAULT false;
  ALTER TABLE ab_cardapio_modelo_itens ADD COLUMN IF NOT EXISTS posicao text;
  ALTER TABLE ab_cardapios ADD COLUMN IF NOT EXISTS versao integer NOT NULL DEFAULT 1;
  ALTER TABLE ab_cardapios ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'rascunho';
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ab_cardapios_status_check'
      AND conrelid = 'ab_cardapios'::regclass
  ) THEN
    ALTER TABLE ab_cardapios ADD CONSTRAINT ab_cardapios_status_check
      CHECK (status IN ('rascunho','em_revisao','aprovado','publicado','cancelado'));
  END IF;
END $$;

-- ─── 11) Sobras: classificação, destino e aprovação sanitária ─────────────
DO $$ BEGIN
  IF to_regclass('public.ab_sobras') IS NULL THEN
    RAISE NOTICE 'ab_sobras ausente: colunas de classificação não aplicadas';
    RETURN;
  END IF;
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS classificacao text;
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS servico text;
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS receita_id text;
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS lote text;
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS quantidade numeric(15,4);
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS unidade text NOT NULL DEFAULT 'kg';
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS custo_unitario numeric(15,4);
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS destino text;
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS tempo_exposicao_min integer;
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS temperatura_c numeric(6,2);
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS condicao_sanitaria text;
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS aprovacao_status text NOT NULL DEFAULT 'pendente';
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS aprovado_por text;
  ALTER TABLE ab_sobras ADD COLUMN IF NOT EXISTS aprovado_em timestamptz;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ab_sobras_classificacao_check'
      AND conrelid = 'ab_sobras'::regclass
  ) THEN
    ALTER TABLE ab_sobras ADD CONSTRAINT ab_sobras_classificacao_check
      CHECK (classificacao IS NULL OR classificacao IN (
        'sobra_nao_exposta','sobra_buffet_exposto','resto_prato','perda_preparacao',
        'erro_producao','produto_vencido','produto_deteriorado','nao_conformidade'
      ));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ab_sobras_aprovacao_check'
      AND conrelid = 'ab_sobras'::regclass
  ) THEN
    ALTER TABLE ab_sobras ADD CONSTRAINT ab_sobras_aprovacao_check
      CHECK (aprovacao_status IN ('pendente','aprovado','rejeitado'));
  END IF;
END $$;

-- ─── 12) RLS e grants das tabelas novas ───────────────────────────────────
DO $$
DECLARE
  tabela text;
  tabelas text[] := ARRAY[
    'ab_parametros','ab_parametros_historico','ab_modulo_habilitado','ab_centros_custo',
    'ab_equipamentos','ab_ficha_equipamentos','ab_producao_ordens','ab_producao_etapas','ab_estoque_movimentos',
    'ab_estoque_reservas','ab_inventarios','ab_inventario_itens','ab_estoque_avaliacoes',
    'ab_receita_atribuicao','ab_despesas_restaurante','ab_extras','ab_extras_convocacoes',
    'ab_alertas','ab_cardapio_aprovacoes','ab_produtividade_funcao'
  ];
BEGIN
  FOREACH tabela IN ARRAY tabelas LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', tabela || '_tenant', tabela);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I USING (tenant_id = current_setting(''app.tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true))',
      tabela || '_tenant', tabela
    );
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vendorai_app_login') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO vendorai_app_login', tabela);
    END IF;
  END LOOP;
END $$;
