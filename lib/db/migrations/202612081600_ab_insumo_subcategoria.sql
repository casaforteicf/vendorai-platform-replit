-- AB-38 (2026-12-08): subcategoria dos insumos do restaurante.
--
-- A lista de compras do hotel segue a taxonomia categoria → subcategoria →
-- item (Carnes/aves/pescados → Carnes bovinas → Carne bovina…). `categoria`
-- já existia como texto livre; `subcategoria` completa o par e permite
-- agrupar/filtrar a compra sem renomear o insumo.
--
-- Regras: aditiva, idempotente, sem apagar nada. Insumo sem cadastro de
-- categoria continua sendo classificado pelo nome na leitura (a API não grava
-- palpite).

ALTER TABLE insumos
  ADD COLUMN IF NOT EXISTS subcategoria text;

COMMENT ON COLUMN insumos.subcategoria IS
  'Subcategoria da taxonomia de A&B (ex.: Carnes bovinas, Queijos).';
