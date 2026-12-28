BEGIN;
ALTER TABLE ab_cardapio_modelos DROP CONSTRAINT IF EXISTS ab_cardapio_modelos_servico_valido, ADD CONSTRAINT ab_cardapio_modelos_servico_valido CHECK (servico IN ('cafe_manha','lanche_manha','almoco','lanche_tarde','jantar','refeitorio','refeitorio_noite','evento','outro'));
ALTER TABLE ab_cardapio_grade DROP CONSTRAINT IF EXISTS ab_cardapio_grade_servico_valido, ADD CONSTRAINT ab_cardapio_grade_servico_valido CHECK (servico IN ('cafe_manha','lanche_manha','almoco','lanche_tarde','jantar','refeitorio','refeitorio_noite','evento','outro'));
ALTER TABLE ab_cardapios DROP CONSTRAINT IF EXISTS ab_cardapios_servico_valido, ADD CONSTRAINT ab_cardapios_servico_valido CHECK (servico IN ('cafe_manha','lanche_manha','almoco','lanche_tarde','jantar','refeitorio','refeitorio_noite','evento','outro'));
ALTER TABLE ab_briffing_previsoes DROP CONSTRAINT IF EXISTS ab_briffing_previsoes_servico_check, ADD CONSTRAINT ab_briffing_previsoes_servico_check CHECK (servico IN ('cafe_manha','lanche_manha','almoco','lanche_tarde','jantar','refeitorio','refeitorio_noite','evento','outro'));
COMMIT;
