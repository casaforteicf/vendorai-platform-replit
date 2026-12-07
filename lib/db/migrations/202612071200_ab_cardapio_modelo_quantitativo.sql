-- AB-MODELO (2026-12-07): cardápio semanal FIXO com percentual por item,
-- quantitativo calculado e fechamento de sobra por prato.
--
-- Contexto: a matriz semanal já existe (`ab_cardapio_matrizes` +
-- `ab_cardapio_matriz_itens`), mas ela só guardava o TEXTO do documento. O
-- hotel trabalha com um cardápio fixo que se repete toda semana; para ele
-- valer como modelo é preciso:
--   * o percentual de cada item dentro do grupo (editável);
--   * a medida do item (g, kg, unidade, fatias…);
--   * itens que se repetem por PORÇÃO POR PESSOA (confeitaria: 0,6 pão de
--     queijo por hóspede) — semântica diferente de "fatia da gramatura";
--   * o quantitativo calculado no dia, CONGELADO (snapshot), para que editar
--     o modelo depois não reescreva o que já foi produzido;
--   * o vínculo da sobra pesada ao PRATO do modelo, e não só ao insumo.
--
-- Regras: aditiva, idempotente, nada é apagado. Toda tabela nova tem RLS por
-- app.tenant_id e grant condicional ao role da API (mesmo padrão da 20261202).

ALTER TABLE ab_cardapio_matriz_itens
  ADD COLUMN IF NOT EXISTS porcentagem numeric(7, 4),
  ADD COLUMN IF NOT EXISTS quantidade_por_pax numeric(10, 4),
  ADD COLUMN IF NOT EXISTS medida text,
  ADD COLUMN IF NOT EXISTS dias_producao text,
  ADD COLUMN IF NOT EXISTS ativo boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ab_cardapio_matriz_itens_porcentagem_check'
       AND conrelid = 'ab_cardapio_matriz_itens'::regclass
  ) THEN
    ALTER TABLE ab_cardapio_matriz_itens ADD CONSTRAINT ab_cardapio_matriz_itens_porcentagem_check
      CHECK (porcentagem IS NULL OR (porcentagem >= 0 AND porcentagem <= 100));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ab_cardapio_matriz_itens_quantidade_pax_check'
       AND conrelid = 'ab_cardapio_matriz_itens'::regclass
  ) THEN
    ALTER TABLE ab_cardapio_matriz_itens ADD CONSTRAINT ab_cardapio_matriz_itens_quantidade_pax_check
      CHECK (quantidade_por_pax IS NULL OR (quantidade_por_pax >= 0 AND quantidade_por_pax <= 1000));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ab_cardapio_matriz_itens_medida_check'
       AND conrelid = 'ab_cardapio_matriz_itens'::regclass
  ) THEN
    ALTER TABLE ab_cardapio_matriz_itens ADD CONSTRAINT ab_cardapio_matriz_itens_medida_check
      CHECK (medida IS NULL OR medida IN ('g', 'kg', 'unidade', 'fatia', 'porcao', 'litro', 'inteira'));
  END IF;

  -- Uma linha de quantitativo sem nenhuma das duas formas de cálculo não
  -- significa nada: ou é percentual de grupo, ou é porção por pessoa.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'ab_cardapio_matriz_itens_calculo_check'
       AND conrelid = 'ab_cardapio_matriz_itens'::regclass
  ) THEN
    ALTER TABLE ab_cardapio_matriz_itens ADD CONSTRAINT ab_cardapio_matriz_itens_calculo_check
      CHECK (porcentagem IS NULL OR quantidade_por_pax IS NULL);
  END IF;
END $$;

-- Uma linha por (item do modelo, dia). Guarda o que foi CALCULADO naquele dia,
-- com a gramatura e o pax vigentes — é a base do "produzido" na conta da sobra.
CREATE TABLE IF NOT EXISTS ab_cardapio_quantitativos (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- sem FK dura: a matriz pode ser arquivada sem levar o histórico junto.
  matriz_id text NOT NULL,
  matriz_item_id text NOT NULL,
  data date NOT NULL,
  servico text NOT NULL,
  secao text NOT NULL,
  posicao text,
  dia_semana integer CHECK (dia_semana IS NULL OR dia_semana BETWEEN 1 AND 7),
  item text NOT NULL CHECK (length(btrim(item)) > 0),
  -- percentual vigente no momento do cálculo (0..100), quando o item é rateado
  porcentagem numeric(7, 4),
  -- gramatura pronta por adulto equivalente do grupo, em gramas
  gramatura_g numeric(10, 3),
  pax_equivalente numeric(12, 3) NOT NULL DEFAULT 0 CHECK (pax_equivalente >= 0),
  -- quantidade a produzir, SEMPRE em gramas, para permitir somar entre itens
  quantidade_g numeric(14, 3) NOT NULL DEFAULT 0 CHECK (quantidade_g >= 0),
  medida text,
  -- a mesma regra do item: percentual e porção por pessoa não coexistem
  quantidade_por_pax numeric(10, 4),
  pendencias text[] NOT NULL DEFAULT '{}',
  gerado_por text,
  gerado_em timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ab_cardapio_quantitativos_item_data_uq
  ON ab_cardapio_quantitativos (tenant_id, matriz_item_id, data);
CREATE INDEX IF NOT EXISTS ab_cardapio_quantitativos_matriz_data_idx
  ON ab_cardapio_quantitativos (tenant_id, matriz_id, data DESC);
CREATE INDEX IF NOT EXISTS ab_cardapio_quantitativos_data_idx
  ON ab_cardapio_quantitativos (tenant_id, data DESC);

-- A sobra passa a poder apontar para o PRATO do modelo. Sem isso, pesar "arroz"
-- não diz se o excesso é do arroz branco ou do risoto, e o ajuste de
-- percentual fica preso ao grupo.
ALTER TABLE ab_sobras
  ADD COLUMN IF NOT EXISTS matriz_item_id text,
  ADD COLUMN IF NOT EXISTS matriz_id text,
  ADD COLUMN IF NOT EXISTS secao text,
  ADD COLUMN IF NOT EXISTS posicao text;

CREATE INDEX IF NOT EXISTS ab_sobras_tenant_matriz_item_idx
  ON ab_sobras (tenant_id, matriz_item_id, data DESC);

DO $$
DECLARE
  tabela text;
  tabelas text[] := ARRAY['ab_cardapio_quantitativos'];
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
