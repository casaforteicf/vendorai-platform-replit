BEGIN;
ALTER TABLE ab_requisicoes ADD COLUMN IF NOT EXISTS data_servico date,
 ADD COLUMN IF NOT EXISTS servico_destino text, ADD COLUMN IF NOT EXISTS chave_pedido text;
CREATE UNIQUE INDEX IF NOT EXISTS ab_requisicoes_chave_pedido_uq ON ab_requisicoes(tenant_id,chave_pedido);
CREATE INDEX IF NOT EXISTS ab_requisicoes_destino_idx ON ab_requisicoes(tenant_id,data_servico,servico_destino);
COMMIT;
