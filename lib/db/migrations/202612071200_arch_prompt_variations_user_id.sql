-- ARQDOR-1207 — arch_prompt_variations: colunas que o código já usa.
--
-- A tabela é legada (não nasceu de migration) e ficou atrás do schema Drizzle em
-- lib/db/src/schema/arch_prompt_variations.ts, que declara `user_id` e
-- `updated_at`. Efeito em produção: GET /api/arch/prompt-variations respondia
-- 500 em toda chamada ("column user_id does not exist").
--
-- Aditivo e idempotente. Em 2026-12-07 a tabela tinha 0 linhas, então nenhum
-- dado existente ficou órfão de dono.

ALTER TABLE arch_prompt_variations ADD COLUMN IF NOT EXISTS user_id text;
ALTER TABLE arch_prompt_variations
  ADD COLUMN IF NOT EXISTS updated_at timestamp without time zone NOT NULL DEFAULT now();
