-- AB-MATRIZ (2026-12-02): importação da matriz semanal de cardápio do hotel.
--
-- O documento original (planilha colada em Markdown) traz o texto de cada
-- posição do buffet, a lista de churrasco, as saladas com o destino sugerido da
-- sobra e o refeitório dos colaboradores. Ele NÃO traz fichas técnicas.
--
-- Por isso a matriz é persistida como documento estruturado em rascunho:
--   * preserva o texto original e a seção de origem;
--   * NÃO presume serviço (almoço/jantar) nem semana alternada — `servico`
--     começa em 'outro' e `finalidade_confirmada` em false;
--   * vincula ficha técnica depois, item a item, sem inventar prato;
--   * reimportar o mesmo arquivo é idempotente por (tenant, origem_hash).
--
-- Regras de segurança (mesmas da 20261201): idempotente, nada é apagado, toda
-- tabela nova tem RLS por app.tenant_id e grant condicional ao role da API.

CREATE TABLE IF NOT EXISTS ab_cardapio_matrizes (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  nome text NOT NULL CHECK (length(btrim(nome)) > 0),
  -- como o documento chegou: upload_markdown | colagem | outra_origem
  origem text NOT NULL DEFAULT 'colagem'
    CHECK (origem IN ('upload_markdown', 'colagem', 'upload_csv', 'outra_origem')),
  origem_nome_arquivo text,
  -- sha256 do texto normalizado: impede duplicar a mesma matriz sem avisar.
  origem_hash text NOT NULL,
  -- 'outro' = finalidade ainda não confirmada. Não presumir refeição.
  servico text NOT NULL DEFAULT 'outro'
    CHECK (servico IN ('cafe_manha','lanche_manha','almoco','lanche_tarde','jantar','refeitorio','evento','outro')),
  finalidade_confirmada boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'rascunho'
    CHECK (status IN ('rascunho', 'confirmada', 'arquivada')),
  versao integer NOT NULL DEFAULT 1 CHECK (versao > 0),
  observacao text,
  created_by text NOT NULL,
  confirmado_por text,
  confirmado_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ab_cardapio_matrizes_finalidade_check
    CHECK (NOT finalidade_confirmada OR servico <> 'outro'),
  CONSTRAINT ab_cardapio_matrizes_confirmacao_check
    CHECK (status <> 'confirmada' OR finalidade_confirmada)
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_cardapio_matrizes_tenant_id_uq
  ON ab_cardapio_matrizes (tenant_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS ab_cardapio_matrizes_origem_uq
  ON ab_cardapio_matrizes (tenant_id, origem_hash);
CREATE INDEX IF NOT EXISTS ab_cardapio_matrizes_tenant_idx
  ON ab_cardapio_matrizes (tenant_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS ab_cardapio_matriz_itens (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  tenant_id text NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  matriz_id text NOT NULL,
  secao text NOT NULL
    CHECK (secao IN ('buffet', 'churrasco', 'saladas', 'refeitorio')),
  -- posição no documento ("1".."22" no buffet, "1".."9" no refeitório);
  -- nula em churrasco e saladas, que não variam por posição de buffet.
  posicao text,
  -- categoria original da linha ("Gado", "PROTEÍNA", "MAIONESE DE BATATA")
  tipo text NOT NULL CHECK (length(btrim(tipo)) > 0),
  -- ISO 1..7 (segunda..domingo). Nulo em churrasco e saladas.
  dia_semana integer CHECK (dia_semana IS NULL OR dia_semana BETWEEN 1 AND 7),
  item text NOT NULL CHECK (length(btrim(item)) > 0),
  destino_sobra text,
  -- vínculo posterior com a ficha técnica; sem FK dura porque a ficha pode
  -- ser criada depois (mesmo padrão de ab_cardapio_modelo_itens).
  ficha_id text,
  ordem integer NOT NULL DEFAULT 0 CHECK (ordem >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ab_cardapio_matriz_itens_posicao_secao_check
    CHECK (secao <> 'churrasco' OR posicao IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_cardapio_matriz_itens_tenant_id_uq
  ON ab_cardapio_matriz_itens (tenant_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS ab_cardapio_matriz_itens_origem_uq
  ON ab_cardapio_matriz_itens (tenant_id, matriz_id, ordem);
CREATE INDEX IF NOT EXISTS ab_cardapio_matriz_itens_matriz_idx
  ON ab_cardapio_matriz_itens (tenant_id, matriz_id, secao, dia_semana, posicao);

-- Impede item apontando para ficha de outro hotel, quando ambas existem.
CREATE OR REPLACE FUNCTION ab_valida_ficha_da_matriz() RETURNS trigger AS $$
BEGIN
  -- Ambiente de homologação pode não ter o módulo A&B migrado: sem a tabela,
  -- não há como validar o vínculo e o item deve continuar aceitando ficha nula.
  IF NEW.ficha_id IS NOT NULL AND to_regclass('public.ab_fichas_tecnicas') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM ab_fichas_tecnicas f
       WHERE f.id = NEW.ficha_id AND f.tenant_id = NEW.tenant_id
    ) THEN
      RAISE EXCEPTION 'ficha % não pertence ao tenant %', NEW.ficha_id, NEW.tenant_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ab_cardapio_matriz_itens_ficha_tenant ON ab_cardapio_matriz_itens;
CREATE TRIGGER ab_cardapio_matriz_itens_ficha_tenant
  BEFORE INSERT OR UPDATE OF ficha_id ON ab_cardapio_matriz_itens
  FOR EACH ROW EXECUTE FUNCTION ab_valida_ficha_da_matriz();

DO $$
DECLARE
  tabela text;
  tabelas text[] := ARRAY['ab_cardapio_matrizes', 'ab_cardapio_matriz_itens'];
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
