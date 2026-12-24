-- ABINTEGRADO-4239. Aplicar antes de ativar o PDV. Desativação pelas flags, preservando histórico.
BEGIN;
CREATE TABLE IF NOT EXISTS ab_pdv_perfis (
 tenant_id text NOT NULL REFERENCES tenants(id), usuario text NOT NULL,
 perfil text NOT NULL CHECK (perfil IN ('garcom','caixa','auditor','cozinha')),
 PRIMARY KEY(tenant_id,usuario), FOREIGN KEY(tenant_id,usuario) REFERENCES users(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS ab_pdv_produtos (
 tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL, nome text NOT NULL,
 origem text NOT NULL CHECK(origem IN ('ficha','insumo')), origem_id text NOT NULL,
 destino text NOT NULL CHECK(destino IN ('cozinha','bar')), local_id text NOT NULL,
 unidade text NOT NULL CHECK(unidade IN ('g','ml','un')), consumo numeric(15,4) NOT NULL CHECK(consumo>0),
 preco integer NOT NULL CHECK(preco>0), ativo boolean NOT NULL DEFAULT true,
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,local_id) REFERENCES hotel_stock_locations(tenant_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_pdv_produto_ativo ON ab_pdv_produtos(tenant_id,lower(nome)) WHERE ativo;
CREATE TABLE IF NOT EXISTS ab_pdv_turnos (
 tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL, abertura integer NOT NULL CHECK(abertura>=0),
 aberto_em timestamptz NOT NULL DEFAULT now(), fechado_em timestamptz,
 contado bigint, resumo jsonb, PRIMARY KEY(tenant_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_pdv_turno_ativo ON ab_pdv_turnos(tenant_id) WHERE fechado_em IS NULL;
CREATE TABLE IF NOT EXISTS ab_pdv_pedidos (
 tenant_id text NOT NULL REFERENCES tenants(id), id text NOT NULL, turno text NOT NULL,
 mesa text NOT NULL, reserva text, itens jsonb NOT NULL, movimentos jsonb NOT NULL,
 situacao text NOT NULL DEFAULT 'enviado' CHECK(situacao IN ('enviado','pago','cancelado','estornado')),
 criado_em timestamptz NOT NULL DEFAULT now(), pago_em timestamptz, revertido_em timestamptz,
 valores jsonb NOT NULL, meio text CHECK(meio IN ('dinheiro','pix','debito','credito','quarto')),
 recibo text, lancamento text, reversao text, documento text, cancelamento_fiscal text,
 PRIMARY KEY(tenant_id,id), FOREIGN KEY(tenant_id,turno) REFERENCES ab_pdv_turnos(tenant_id,id),
 FOREIGN KEY(tenant_id,reserva) REFERENCES hotel_reservations(tenant_id,id),
 FOREIGN KEY(tenant_id,lancamento) REFERENCES hotel_folio_items(tenant_id,id),
 FOREIGN KEY(tenant_id,reversao) REFERENCES hotel_folio_items(tenant_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ab_pdv_mesa_aberta ON ab_pdv_pedidos(tenant_id,lower(mesa)) WHERE situacao='enviado';
CREATE UNIQUE INDEX IF NOT EXISTS ab_pdv_transacao ON ab_pdv_pedidos(tenant_id,meio,recibo) WHERE recibo IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ab_pdv_documento ON ab_pdv_pedidos(tenant_id,documento) WHERE documento IS NOT NULL;
CREATE INDEX IF NOT EXISTS ab_pdv_turno ON ab_pdv_pedidos(tenant_id,turno);
CREATE TABLE IF NOT EXISTS ab_pdv_eventos (
 tenant_id text NOT NULL REFERENCES tenants(id), chave text NOT NULL, usuario text NOT NULL, acao text NOT NULL,
 alvo text NOT NULL, instante timestamptz NOT NULL DEFAULT now(), dados jsonb NOT NULL,
 PRIMARY KEY(tenant_id,chave), FOREIGN KEY(tenant_id,usuario) REFERENCES users(tenant_id,id)
);
CREATE INDEX IF NOT EXISTS ab_pdv_eventos_data ON ab_pdv_eventos(tenant_id,instante DESC);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['ab_pdv_perfis','ab_pdv_produtos','ab_pdv_turnos','ab_pdv_pedidos','ab_pdv_eventos'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('DROP POLICY IF EXISTS escopo_pdv ON %I',t);
  EXECUTE format('CREATE POLICY escopo_pdv ON %I USING (tenant_id=current_setting(''app.tenant_id'',true)) WITH CHECK (tenant_id=current_setting(''app.tenant_id'',true))',t);
 END LOOP;
END $$;
COMMIT;
