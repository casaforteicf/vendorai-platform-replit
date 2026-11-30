-- 578_ad_creatives_video.sql
-- Vídeo do anúncio no criativo (Meta usa vídeo em vez de imagem quando existe).
-- Array porque cada criativo pode ter mais de uma versão de vídeo para escolha.

ALTER TABLE ad_creatives
  ADD COLUMN IF NOT EXISTS videos jsonb NOT NULL DEFAULT '[]'::jsonb;
