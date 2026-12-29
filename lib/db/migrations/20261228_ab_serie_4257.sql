-- Referência só para rascunhos novos. Não inferir a série de cardápios históricos pelo nome.
ALTER TABLE ab_cardapios ADD COLUMN IF NOT EXISTS matriz_serie_id text;
