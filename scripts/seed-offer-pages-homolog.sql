-- seed-offer-pages-homolog.sql
-- Cenário de homologação do lote OFFER-PAGE (NÃO roda em produção).
-- Cria o AJ Termas Hotel Iraí (Pacote Tiradentes 2027) e um segundo tenant
-- com paleta, fontes, mídia e contato diferentes, para conferir isolamento.
--
-- Uso (homologação, via psql):
--   psql "$DATABASE_URL" -f scripts/seed-offer-pages-homolog.sql
--
-- Todos os registros usam IDs determinísticos e ON CONFLICT DO NOTHING.
-- As imagens são SVGs embutidos (data URI) para não depender de upload prévio.

BEGIN;

-- ── Tenant 1: AJ Termas Hotel Iraí ──────────────────────────────────────────
INSERT INTO tenants (id, name, slug, status, nome_empresa, segmento, vertical, cor_primaria, logo_url, site, descricao, cidade, estado)
VALUES (
  'homolog-aj-termas',
  'AJ Termas Hotel Iraí',
  'aj-termas',
  'active',
  'AJ Termas Hotel Iraí',
  'Hotelaria',
  'Hotelaria',
  '#0E7490',
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMjAiIGhlaWdodD0iMTIwIiB2aWV3Qm94PSIwIDAgMzIwIDEyMCI+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsbD0iIzBFNzQ5MCIvPjx0ZXh0IHg9IjUwJSIgeT0iNTIlIiBkb21pbmFudC1iYXNlbGluZT0ibWlkZGxlIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmb250LWZhbWlseT0iR2VvcmdpYSxzZXJpZiIgZm9udC1zaXplPSIyNCIgZmlsbD0iI2ZmZiI+QUogVEVSTUFTPC90ZXh0Pjwvc3ZnPg==',
  'https://ajtermas.com.br',
  'Hotel termal em Iraí, com piscinas de águas termais e hospedagem para a família.',
  'Iraí',
  'RS'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO business_profiles (id, tenant_id, razao_social, nome_fantasia, telefone, email, vertical, discovery_data)
VALUES (
  'bp-aj-termas',
  'homolog-aj-termas',
  'AJ Termas Hotel Iraí Ltda',
  'AJ Termas Hotel Iraí',
  '+55 55 99999-0000',
  'reservas@ajtermas.com.br',
  'Hotelaria',
  $json${
    "posicionamento": "Descanso em família nas águas termais de Iraí",
    "tomVoz": "acolhedor; familiar; direto",
    "mensagensChave": ["termas o ano todo", "hospedagem para a família"],
    "ctaPadrao": "Falar com a recepção"
  }$json$::jsonb
) ON CONFLICT (id) DO NOTHING;

INSERT INTO whatsapp_connections (id, tenant_id, provider, label, display_phone_number, business_name, status, is_default, updated_at)
VALUES (
  'wa-aj-termas',
  'homolog-aj-termas',
  'meta',
  'Recepção',
  '+55 55 99999-0000',
  'AJ Termas Hotel Iraí',
  'active',
  true,
  NOW()
) ON CONFLICT (id) DO NOTHING;

INSERT INTO media_assets (id, tenant_id, type, role, storage_url, mime_type, original_filename, source, metadata)
VALUES
  ('aj-logo', 'homolog-aj-termas', 'image', 'source',
   'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMjAiIGhlaWdodD0iMTIwIiB2aWV3Qm94PSIwIDAgMzIwIDEyMCI+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsbD0iIzBFNzQ5MCIvPjx0ZXh0IHg9IjUwJSIgeT0iNTIlIiBkb21pbmFudC1iYXNlbGluZT0ibWlkZGxlIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmb250LWZhbWlseT0iR2VvcmdpYSxzZXJpZiIgZm9udC1zaXplPSIyNCIgZmlsbD0iI2ZmZiI+QUogVEVSTUFTPC90ZXh0Pjwvc3ZnPg==',
   'image/svg+xml', 'aj-logo.svg', 'imported', $json${"title":"Logo AJ Termas"}$json$::jsonb),
  ('aj-foto-1', 'homolog-aj-termas', 'image', 'source',
   'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNjAwIiBoZWlnaHQ9IjEwMDAiIHZpZXdCb3g9IjAgMCAxNjAwIDEwMDAiPgo8ZGVmcz4KPGxpbmVhckdyYWRpZW50IGlkPSJza3kiIHgxPSIwIiB5MT0iMCIgeDI9IjAiIHkyPSIxIj48c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiMwQTJFMzEiLz48c3RvcCBvZmZzZXQ9IjAuNTUiIHN0b3AtY29sb3I9IiMxNTVFNzUiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiMyQThBOEIiLz48L2xpbmVhckdyYWRpZW50Pgo8bGluZWFyR3JhZGllbnQgaWQ9IndhdGVyIiB4MT0iMCIgeTE9IjAiIHgyPSIwIiB5Mj0iMSI+PHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjMEU3NDkwIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjMDgyQjJFIi8+PC9saW5lYXJHcmFkaWVudD4KPGxpbmVhckdyYWRpZW50IGlkPSJtMSIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIG9mZnNldD0iMCIgc3RvcC1jb2xvcj0iIzBCMkYzMSIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzEyM0Y0MiIvPjwvbGluZWFyR3JhZGllbnQ+CjxsaW5lYXJHcmFkaWVudCBpZD0ibTIiIHgxPSIwIiB5MT0iMCIgeDI9IjEiIHkyPSIxIj48c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiMxNzRBNEMiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiMwQzMyMzQiLz48L2xpbmVhckdyYWRpZW50Pgo8cmFkaWFsR3JhZGllbnQgaWQ9InN1biIgY3g9IjUwJSIgY3k9IjUwJSIgcj0iNTAlIj48c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiNGRkU4QzciIHN0b3Atb3BhY2l0eT0iMC45NSIvPjxzdG9wIG9mZnNldD0iMC40NSIgc3RvcC1jb2xvcj0iI0Y2Qzk4RiIgc3RvcC1vcGFjaXR5PSIwLjM1Ii8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjRjZDOThGIiBzdG9wLW9wYWNpdHk9IjAiLz48L3JhZGlhbEdyYWRpZW50Pgo8bGluZWFyR3JhZGllbnQgaWQ9InN0ZWFtIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMCI+PHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjRkZGRkZGIiBzdG9wLW9wYWNpdHk9IjAiLz48c3RvcCBvZmZzZXQ9IjAuNSIgc3RvcC1jb2xvcj0iI0ZGRkZGRiIgc3RvcC1vcGFjaXR5PSIwLjIyIi8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjRkZGRkZGIiBzdG9wLW9wYWNpdHk9IjAiLz48L2xpbmVhckdyYWRpZW50Pgo8L2RlZnM+CjxyZWN0IHdpZHRoPSIxNjAwIiBoZWlnaHQ9IjEwMDAiIGZpbGw9InVybCgjc2t5KSIvPgo8Y2lyY2xlIGN4PSIxMTMwIiBjeT0iMjUwIiByPSIzMDAiIGZpbGw9InVybCgjc3VuKSIvPgo8cGF0aCBkPSJNMCA2NDAgTDE4MCA1MjAgTDMzMCA2MTAgTDUyMCA0NzAgTDcyMCA2MjAgTDkwMCA1MjAgTDEwODAgNjQwIEwxMjYwIDU2MCBMMTQ1MCA2NTAgTDE2MDAgNTkwIEwxNjAwIDc2MCBMMCA3NjAgWiIgZmlsbD0idXJsKCNtMSkiIG9wYWNpdHk9IjAuODUiLz4KPHBhdGggZD0iTTAgNzAwIEwyMTAgNjEwIEwzOTAgNjkwIEw2MDAgNTgwIEw4MjAgNjkwIEwxMDEwIDYyMCBMMTIxMCA3MTAgTDE0MTAgNjQwIEwxNjAwIDcwMCBMMTYwMCA4MDAgTDAgODAwIFoiIGZpbGw9InVybCgjbTIpIiBvcGFjaXR5PSIwLjkiLz4KPHJlY3QgeT0iNzMwIiB3aWR0aD0iMTYwMCIgaGVpZ2h0PSIyNzAiIGZpbGw9InVybCgjd2F0ZXIpIi8+CjxwYXRoIGQ9Ik0wIDc2MCBRNDAwIDc0MiA4MDAgNzYwIFQxNjAwIDc1OCIgc3Ryb2tlPSIjOEZEM0QwIiBzdHJva2Utb3BhY2l0eT0iMC4zNSIgZmlsbD0ibm9uZSIgc3Ryb2tlLXdpZHRoPSIyIi8+CjxwYXRoIGQ9Ik0wIDgyMCBRMzgwIDgwMCA3NjAgODIwIFQxNjAwIDgxOCIgc3Ryb2tlPSIjOEZEM0QwIiBzdHJva2Utb3BhY2l0eT0iMC4yIiBmaWxsPSJub25lIiBzdHJva2Utd2lkdGg9IjIiLz4KPHBhdGggZD0iTTAgOTAwIFE0MjAgODc4IDg0MCA5MDAgVDE2MDAgODk2IiBzdHJva2U9IiM4RkQzRDAiIHN0cm9rZS1vcGFjaXR5PSIwLjE0IiBmaWxsPSJub25lIiBzdHJva2Utd2lkdGg9IjIiLz4KPGVsbGlwc2UgY3g9IjQyMCIgY3k9IjcyMCIgcng9IjI2MCIgcnk9IjQ2IiBmaWxsPSJ1cmwoI3N0ZWFtKSIgb3BhY2l0eT0iMC44Ii8+CjxlbGxpcHNlIGN4PSIxMDUwIiBjeT0iNzAwIiByeD0iMjIwIiByeT0iMzgiIGZpbGw9InVybCgjc3RlYW0pIiBvcGFjaXR5PSIwLjU1Ii8+CjxnIGZpbGw9IiMwQjJGMzEiIG9wYWNpdHk9IjAuOTIiPgo8cmVjdCB4PSIxMjAiIHk9IjYwMCIgd2lkdGg9IjE0MCIgaGVpZ2h0PSIxMzAiIHJ4PSI4Ii8+CjxwYXRoIGQ9Ik0xMTAgNjAwIEwxOTAgNTUwIEwyNzAgNjAwIFoiLz4KPHJlY3QgeD0iMTMyMCIgeT0iNTkwIiB3aWR0aD0iMTYwIiBoZWlnaHQ9IjE0MCIgcng9IjgiLz4KPHBhdGggZD0iTTEzMDUgNTkwIEwxNDAwIDUzNSBMMTQ5NSA1OTAgWiIvPgo8L2c+CjxnIGZpbGw9IiNGRkU4QzciIG9wYWNpdHk9IjAuOSI+CjxyZWN0IHg9IjE1MCIgeT0iNjMwIiB3aWR0aD0iMTgiIGhlaWdodD0iMjIiIHJ4PSIyIi8+PHJlY3QgeD0iMTkwIiB5PSI2MzAiIHdpZHRoPSIxOCIgaGVpZ2h0PSIyMiIgcng9IjIiLz48cmVjdCB4PSIyMzAiIHk9IjYzMCIgd2lkdGg9IjE4IiBoZWlnaHQ9IjIyIiByeD0iMiIvPgo8cmVjdCB4PSIxMzUwIiB5PSI2MjAiIHdpZHRoPSIxOCIgaGVpZ2h0PSIyMiIgcng9IjIiLz48cmVjdCB4PSIxMzkwIiB5PSI2MjAiIHdpZHRoPSIxOCIgaGVpZ2h0PSIyMiIgcng9IjIiLz48cmVjdCB4PSIxNDMwIiB5PSI2MjAiIHdpZHRoPSIxOCIgaGVpZ2h0PSIyMiIgcng9IjIiLz4KPC9nPgo8L3N2Zz4=',
   'image/svg+xml', 'termas.svg', 'imported', $json${"title":"Piscinas termais"}$json$::jsonb),
  ('aj-foto-2', 'homolog-aj-termas', 'image', 'source',
   'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAwIiBoZWlnaHQ9IjgwMCIgdmlld0JveD0iMCAwIDEyMDAgODAwIj4KPGRlZnM+CjxsaW5lYXJHcmFkaWVudCBpZD0iYmciIHgxPSIwIiB5MT0iMCIgeDI9IjEiIHkyPSIxIj48c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiMwRTc0OTAiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiMwQTJFMzEiLz48L2xpbmVhckdyYWRpZW50Pgo8bGluZWFyR3JhZGllbnQgaWQ9InciIHgxPSIwIiB5MT0iMCIgeDI9IjAiIHkyPSIxIj48c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiMyQThBOEIiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiMwQjNCM0MiLz48L2xpbmVhckdyYWRpZW50Pgo8bGluZWFyR3JhZGllbnQgaWQ9InN0ZWFtIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMCI+PHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjRkZGRkZGIiBzdG9wLW9wYWNpdHk9IjAiLz48c3RvcCBvZmZzZXQ9IjAuNSIgc3RvcC1jb2xvcj0iI0ZGRkZGRiIgc3RvcC1vcGFjaXR5PSIwLjI4Ii8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjRkZGRkZGIiBzdG9wLW9wYWNpdHk9IjAiLz48L2xpbmVhckdyYWRpZW50Pgo8L2RlZnM+CjxyZWN0IHdpZHRoPSIxMjAwIiBoZWlnaHQ9IjgwMCIgZmlsbD0idXJsKCNiZykiLz4KPHJlY3QgeD0iMTAwIiB5PSI5MCIgd2lkdGg9IjEwMDAiIGhlaWdodD0iNjIwIiByeD0iMjQiIGZpbGw9IiMwQTJFMzEiIG9wYWNpdHk9IjAuNTUiLz4KPHJlY3QgeD0iMTQwIiB5PSIxMzAiIHdpZHRoPSI5MjAiIGhlaWdodD0iNTQwIiByeD0iMTgiIGZpbGw9InVybCgjdykiLz4KPGcgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjRkZFOEM3IiBzdHJva2Utb3BhY2l0eT0iMC41NSIgc3Ryb2tlLXdpZHRoPSIzIj4KPHBhdGggZD0iTTI2MCAxMzAgTDI2MCAzNTAgUTM4MCA0MzAgNTAwIDM1MCBMNTAwIDEzMCIvPgo8cGF0aCBkPSJNNzAwIDEzMCBMNzAwIDM1MCBRODIwIDQzMCA5NDAgMzUwIEw5NDAgMTMwIi8+CjwvZz4KPGcgZmlsbD0iI0ZGRThDNyIgb3BhY2l0eT0iMC43NSI+CjxjaXJjbGUgY3g9IjI1MCIgY3k9IjEyMCIgcj0iMTAiLz48Y2lyY2xlIGN4PSI0OTAiIGN5PSIxMjAiIHI9IjEwIi8+PGNpcmNsZSBjeD0iNzEwIiBjeT0iMTIwIiByPSIxMCIvPjxjaXJjbGUgY3g9Ijk1MCIgY3k9IjEyMCIgcj0iMTAiLz4KPC9nPgo8ZWxsaXBzZSBjeD0iNDIwIiBjeT0iNTIwIiByeD0iMjIwIiByeT0iMzYiIGZpbGw9InVybCgjc3RlYW0pIi8+CjxlbGxpcHNlIGN4PSI4MjAiIGN5PSI0NzAiIHJ4PSIxODAiIHJ5PSIzMCIgZmlsbD0idXJsKCNzdGVhbSkiIG9wYWNpdHk9IjAuOCIvPgo8cGF0aCBkPSJNMTQwIDYwMCBRNDIwIDU4MCA3MDAgNjAwIFQxMDYwIDU5OCIgc3Ryb2tlPSIjOEZEM0QwIiBzdHJva2Utb3BhY2l0eT0iMC4zNSIgZmlsbD0ibm9uZSIgc3Ryb2tlLXdpZHRoPSIyIi8+CjxwYXRoIGQ9Ik0xNDAgNjQwIFE0MjAgNjIwIDcwMCA2NDAgVDEwNjAgNjM4IiBzdHJva2U9IiM4RkQzRDAiIHN0cm9rZS1vcGFjaXR5PSIwLjIiIGZpbGw9Im5vbmUiIHN0cm9rZS13aWR0aD0iMiIvPgo8ZyBmaWxsPSIjMDgyQjJFIj4KPHJlY3QgeD0iODAiIHk9IjY0MCIgd2lkdGg9IjEyMCIgaGVpZ2h0PSI1MCIgcng9IjEwIi8+PHJlY3QgeD0iMTAwMCIgeT0iNjQwIiB3aWR0aD0iMTIwIiBoZWlnaHQ9IjUwIiByeD0iMTAiLz4KPC9nPgo8L3N2Zz4=',
   'image/svg+xml', 'piscina.svg', 'imported', $json${"title":"Piscina coberta"}$json$::jsonb),
  ('aj-foto-3', 'homolog-aj-termas', 'image', 'source',
   'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAwIiBoZWlnaHQ9IjgwMCIgdmlld0JveD0iMCAwIDEyMDAgODAwIj4KPGRlZnM+CjxsaW5lYXJHcmFkaWVudCBpZD0iYmciIHgxPSIwIiB5MT0iMCIgeDI9IjEiIHkyPSIxIj48c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiMwQjNCM0MiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiMwNzFGMjEiLz48L2xpbmVhckdyYWRpZW50Pgo8cmFkaWFsR3JhZGllbnQgaWQ9Imdsb3ciIGN4PSI1MCUiIGN5PSI1MCUiIHI9IjUwJSI+PHN0b3Agb2Zmc2V0PSIwIiBzdG9wLWNvbG9yPSIjRkZFOEM3IiBzdG9wLW9wYWNpdHk9IjAuOCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI0ZGRThDNyIgc3RvcC1vcGFjaXR5PSIwIi8+PC9yYWRpYWxHcmFkaWVudD4KPGxpbmVhckdyYWRpZW50IGlkPSJ0YWJsZSIgeDE9IjAiIHkxPSIwIiB4Mj0iMCIgeTI9IjEiPjxzdG9wIG9mZnNldD0iMCIgc3RvcC1jb2xvcj0iIzhBNUEzQiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzRBMkMxQSIvPjwvbGluZWFyR3JhZGllbnQ+CjwvZGVmcz4KPHJlY3Qgd2lkdGg9IjEyMDAiIGhlaWdodD0iODAwIiBmaWxsPSJ1cmwoI2JnKSIvPgo8Y2lyY2xlIGN4PSIzMjAiIGN5PSIxNzAiIHI9IjEyMCIgZmlsbD0idXJsKCNnbG93KSIvPgo8Y2lyY2xlIGN4PSI4ODAiIGN5PSIxOTAiIHI9IjEwMCIgZmlsbD0idXJsKCNnbG93KSIgb3BhY2l0eT0iMC44Ii8+CjxnIHN0cm9rZT0iI0ZGRThDNyIgc3Ryb2tlLW9wYWNpdHk9IjAuNyIgc3Ryb2tlLXdpZHRoPSIyIiBmaWxsPSJub25lIj4KPHBhdGggZD0iTTMyMCAwIEwzMjAgMTEwIi8+PHBhdGggZD0iTTI4MCAxMTAgUTMyMCAxNjAgMzYwIDExMCBaIi8+CjxwYXRoIGQ9Ik04ODAgMCBMODgwIDEzMCIvPjxwYXRoIGQ9Ik04NDUgMTMwIFE4ODAgMTc1IDkxNSAxMzAgWiIvPgo8L2c+CjxyZWN0IHg9IjEyMCIgeT0iNTIwIiB3aWR0aD0iOTYwIiBoZWlnaHQ9IjM0IiByeD0iMTciIGZpbGw9InVybCgjdGFibGUpIi8+CjxyZWN0IHg9IjE4MCIgeT0iNTU0IiB3aWR0aD0iMjYiIGhlaWdodD0iMTIwIiBmaWxsPSIjM0EyMzE1Ii8+PHJlY3QgeD0iOTk0IiB5PSI1NTQiIHdpZHRoPSIyNiIgaGVpZ2h0PSIxMjAiIGZpbGw9IiMzQTIzMTUiLz4KPGcgZmlsbD0iI0Y0RTZDRiI+CjxyZWN0IHg9IjI4MCIgeT0iNDcwIiB3aWR0aD0iMTIwIiBoZWlnaHQ9IjE2IiByeD0iOCIvPjxyZWN0IHg9IjMwMCIgeT0iNDQ2IiB3aWR0aD0iODAiIGhlaWdodD0iMjQiIHJ4PSI2Ii8+PHJlY3QgeD0iMzEwIiB5PSI0MjQiIHdpZHRoPSI2MCIgaGVpZ2h0PSIyMiIgcng9IjExIi8+CjxyZWN0IHg9IjgwMCIgeT0iNDcwIiB3aWR0aD0iMTIwIiBoZWlnaHQ9IjE2IiByeD0iOCIvPjxyZWN0IHg9IjgyMCIgeT0iNDQ2IiB3aWR0aD0iODAiIGhlaWdodD0iMjQiIHJ4PSI2Ii8+PHJlY3QgeD0iODMwIiB5PSI0MjQiIHdpZHRoPSI2MCIgaGVpZ2h0PSIyMiIgcng9IjExIi8+CjwvZz4KPGcgZmlsbD0iI0ZGRDlBOCIgb3BhY2l0eT0iMC45Ij4KPGNpcmNsZSBjeD0iMzQwIiBjeT0iNDEwIiByPSI2Ii8+PGNpcmNsZSBjeD0iNDUwIiBjeT0iNDEwIiByPSI2Ii8+PGNpcmNsZSBjeD0iODYwIiBjeT0iNDEwIiByPSI2Ii8+PGNpcmNsZSBjeD0iOTcwIiBjeT0iNDEwIiByPSI2Ii8+CjwvZz4KPGcgZmlsbD0iIzBBMkUzMSIgb3BhY2l0eT0iMC44NSI+CjxyZWN0IHg9IjYwIiB5PSIzMDAiIHdpZHRoPSIxODAiIGhlaWdodD0iMjIwIiByeD0iMTAiLz48cmVjdCB4PSI5NjAiIHk9IjMwMCIgd2lkdGg9IjE4MCIgaGVpZ2h0PSIyMjAiIHJ4PSIxMCIvPgo8L2c+CjxnIGZpbGw9IiNGRkU4QzciIG9wYWNpdHk9IjAuNDUiPgo8cmVjdCB4PSI5MCIgeT0iMzMwIiB3aWR0aD0iMTIwIiBoZWlnaHQ9IjcwIiByeD0iNiIvPjxyZWN0IHg9Ijk5MCIgeT0iMzMwIiB3aWR0aD0iMTIwIiBoZWlnaHQ9IjcwIiByeD0iNiIvPgo8L2c+CjxwYXRoIGQ9Ik0wIDcwMCBRMzAwIDY4MCA2MDAgNzAwIFQxMjAwIDY5OCIgc3Ryb2tlPSIjOEZEM0QwIiBzdHJva2Utb3BhY2l0eT0iMC4xNiIgZmlsbD0ibm9uZSIgc3Ryb2tlLXdpZHRoPSIyIi8+Cjwvc3ZnPg==',
   'image/svg+xml', 'jantar.svg', 'imported', $json${"title":"Jantar à luz de velas"}$json$::jsonb)
ON CONFLICT (id) DO NOTHING;

INSERT INTO media_brand_video_kits (id, tenant_id, name, status, logo_asset_id, visual_config, metadata)
VALUES (
  'kit-aj-termas',
  'homolog-aj-termas',
  'Kit principal',
  'active',
  'aj-logo',
  $json${
    "brandStudio": {
      "palette": [
        {"name":"Principal","hex":"#0E7490","use":"Cabeçalho, botões e destaques"},
        {"name":"Secundária","hex":"#155E75","use":"Fundos e superfícies"},
        {"name":"Apoio","hex":"#0F766E","use":"Detalhes gráficos"}
      ],
      "typography": {"headline":"Playfair Display","body":"Inter","notes":"Títulos elegantes; corpo legível no celular"}
    }
  }$json$::jsonb,
  $json${
    "brandIdentity": {
      "state": "approved",
      "approvedAt": "2026-12-01T12:00:00.000Z",
      "palette": [
        {"name":"Principal","hex":"#0E7490","use":"Cabeçalho, botões e destaques"},
        {"name":"Secundária","hex":"#155E75","use":"Fundos e superfícies"},
        {"name":"Apoio","hex":"#0F766E","use":"Detalhes gráficos"}
      ],
      "typography": {"headline":"Playfair Display","body":"Inter","notes":"Títulos elegantes; corpo legível no celular"},
      "toneOfVoice": ["acolhedor","familiar","direto"],
      "approvedMediaAssetIds": ["aj-foto-1","aj-foto-2","aj-foto-3"]
    }
  }$json$::jsonb
) ON CONFLICT (id) DO NOTHING;

INSERT INTO produtos_catalogo (id, tenant_id, nome, product_type, descricao, preco_base, unidade, ativo)
VALUES
  ('aj-prod-hospedagem', 'homolog-aj-termas', 'Hospedagem 2 noites', 'service', 'Duas noites em apartamento família', 900.00, 'un', true),
  ('aj-prod-cafe', 'homolog-aj-termas', 'Café da manhã', 'service', 'Café da manhã incluso por pessoa', 120.00, 'un', true),
  ('aj-prod-termas', 'homolog-aj-termas', 'Acesso às termas', 'service', 'Acesso às piscinas termais', 150.00, 'un', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO pacotes (id, tenant_id, nome, descricao, preco_pacote, ativo)
VALUES (
  'aj-pacote-tiradentes-2027',
  'homolog-aj-termas',
  'Pacote Tiradentes 2027',
  'Três dias de descanso nas águas termais, com hospedagem e café da manhã.',
  1890.00,
  true
) ON CONFLICT (id) DO NOTHING;

INSERT INTO pacote_itens (id, pacote_id, produto_id, quantidade)
VALUES
  ('aj-item-1', 'aj-pacote-tiradentes-2027', 'aj-prod-hospedagem', 1),
  ('aj-item-2', 'aj-pacote-tiradentes-2027', 'aj-prod-cafe', 2),
  ('aj-item-3', 'aj-pacote-tiradentes-2027', 'aj-prod-termas', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO offer_pages (
  id, tenant_id, name, slug, status, page_type, source_type, source_id,
  offer_data, field_sources, brand_snapshot
) VALUES (
  'page-aj-tiradentes',
  'homolog-aj-termas',
  'Pacote Tiradentes 2027',
  'pacote-tiradentes-2027-aj',
  'draft',
  'pacote_completo',
  'pacote',
  'aj-pacote-tiradentes-2027',
  $json${
    "title":"Pacote Tiradentes 2027",
    "subtitle":"Três dias nas termas de Iraí",
    "description":"Hospedagem, café da manhã e acesso às piscinas termais para curtir o feriado em família.",
    "startDate":"2027-04-18",
    "endDate":"2027-04-21",
    "price":"R$ 1.890,00",
    "inclusions":["Hospedagem 2 noites","Café da manhã","Acesso às termas"],
    "conditions":["Reserva mediante disponibilidade","Pagamento em até 3x sem juros"],
    "reference":"pacote:aj-pacote-tiradentes-2027",
    "dailyRates":[]
  }$json$::jsonb,
  $json${
    "title":"pacote",
    "description":"pacote",
    "price":"pacote",
    "inclusions":"pacote",
    "startDate":"manual",
    "endDate":"manual",
    "conditions":"manual",
    "contact":"contato_oficial",
    "media":"marca"
  }$json$::jsonb,
  NULL
) ON CONFLICT (id) DO NOTHING;

-- ── Tenant 2: Hotel B (paleta, fontes, mídia e contato diferentes) ──────────
INSERT INTO tenants (id, name, slug, status, nome_empresa, segmento, vertical, cor_primaria, logo_url, site, descricao, cidade, estado)
VALUES (
  'homolog-hotel-b',
  'Hotel B Serra',
  'hotel-b-serra',
  'active',
  'Hotel B Serra',
  'Hotelaria',
  'Hotelaria',
  '#7C2D12',
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMjAiIGhlaWdodD0iMTIwIiB2aWV3Qm94PSIwIDAgMzIwIDEyMCI+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsbD0iIzdDMkQxMiIvPjx0ZXh0IHg9IjUwJSIgeT0iNTIlIiBkb21pbmFudC1iYXNlbGluZT0ibWlkZGxlIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmb250LWZhbWlseT0iR2VvcmdpYSxzZXJpZiIgZm9udC1zaXplPSIyNCIgZmlsbD0iI2ZmZiI+SE9URUwgQjwvdGV4dD48L3N2Zz4=',
  'https://hotelbserra.com.br',
  'Hotel de serra com lareira e trilhas.',
  'Gramado',
  'RS'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO business_profiles (id, tenant_id, razao_social, nome_fantasia, telefone, email, vertical, discovery_data)
VALUES (
  'bp-hotel-b',
  'homolog-hotel-b',
  'Hotel B Serra Ltda',
  'Hotel B Serra',
  '+55 11 98888-7777',
  'contato@hotelbserra.com.br',
  'Hotelaria',
  $json${"tomVoz":"sofisticado; tranquilo","ctaPadrao":"Reservar"}$json$::jsonb
) ON CONFLICT (id) DO NOTHING;

INSERT INTO whatsapp_connections (id, tenant_id, provider, label, display_phone_number, business_name, status, is_default, updated_at)
VALUES ('wa-hotel-b', 'homolog-hotel-b', 'meta', 'Reservas', '+55 11 98888-7777', 'Hotel B Serra', 'active', true, NOW())
ON CONFLICT (id) DO NOTHING;

INSERT INTO media_assets (id, tenant_id, type, role, storage_url, mime_type, original_filename, source, metadata)
VALUES
  ('b-logo', 'homolog-hotel-b', 'image', 'source',
   'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMjAiIGhlaWdodD0iMTIwIiB2aWV3Qm94PSIwIDAgMzIwIDEyMCI+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsbD0iIzdDMkQxMiIvPjx0ZXh0IHg9IjUwJSIgeT0iNTIlIiBkb21pbmFudC1iYXNlbGluZT0ibWlkZGxlIiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmb250LWZhbWlseT0iR2VvcmdpYSxzZXJpZiIgZm9udC1zaXplPSIyNCIgZmlsbD0iI2ZmZiI+SE9URUwgQjwvdGV4dD48L3N2Zz4=',
   'image/svg+xml', 'hotel-b-logo.svg', 'imported', $json${"title":"Logo Hotel B"}$json$::jsonb),
  ('b-foto-1', 'homolog-hotel-b', 'image', 'source',
   'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAwIiBoZWlnaHQ9IjgwMCIgdmlld0JveD0iMCAwIDEyMDAgODAwIj4KPGRlZnM+CjxsaW5lYXJHcmFkaWVudCBpZD0icyIgeDE9IjAiIHkxPSIwIiB4Mj0iMCIgeTI9IjEiPjxzdG9wIG9mZnNldD0iMCIgc3RvcC1jb2xvcj0iIzJCMUExMiIvPjxzdG9wIG9mZnNldD0iMC41NSIgc3RvcC1jb2xvcj0iIzdDMkQxMiIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI0MyNDEwQyIvPjwvbGluZWFyR3JhZGllbnQ+CjxsaW5lYXJHcmFkaWVudCBpZD0ibSIgeDE9IjAiIHkxPSIwIiB4Mj0iMSIgeTI9IjEiPjxzdG9wIG9mZnNldD0iMCIgc3RvcC1jb2xvcj0iIzNBMUQxMCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzVCMjYxNCIvPjwvbGluZWFyR3JhZGllbnQ+CjxyYWRpYWxHcmFkaWVudCBpZD0iZyIgY3g9IjUwJSIgY3k9IjUwJSIgcj0iNTAlIj48c3RvcCBvZmZzZXQ9IjAiIHN0b3AtY29sb3I9IiNGRkU4QzciIHN0b3Atb3BhY2l0eT0iMC43Ii8+PHN0b3Agb2Zmc2V0PSIxIiBzdG9wLWNvbG9yPSIjRkZFOEM3IiBzdG9wLW9wYWNpdHk9IjAiLz48L3JhZGlhbEdyYWRpZW50Pgo8L2RlZnM+CjxyZWN0IHdpZHRoPSIxMjAwIiBoZWlnaHQ9IjgwMCIgZmlsbD0idXJsKCNzKSIvPgo8Y2lyY2xlIGN4PSI5MzAiIGN5PSIxODAiIHI9IjIyMCIgZmlsbD0idXJsKCNnKSIvPgo8cGF0aCBkPSJNMCA1NjAgTDE4MCA0MzAgTDMzMCA1MjAgTDUwMCAzODAgTDcwMCA1MzAgTDkwMCA0NDAgTDEwODAgNTUwIEwxMjAwIDQ4MCBMMTIwMCA3MDAgTDAgNzAwIFoiIGZpbGw9InVybCgjbSkiLz4KPHBhdGggZD0iTTAgNjIwIEwyMjAgNTIwIEw0MDAgNjAwIEw2MjAgNTAwIEw4NDAgNjEwIEwxMDQwIDU0MCBMMTIwMCA2MjAgTDEyMDAgNzYwIEwwIDc2MCBaIiBmaWxsPSIjMkIxNjBEIiBvcGFjaXR5PSIwLjkiLz4KPGcgZmlsbD0iIzFDMEYwOSI+CjxyZWN0IHg9IjQ3MCIgeT0iNTAwIiB3aWR0aD0iMjYwIiBoZWlnaHQ9IjE1MCIgcng9IjYiLz4KPHBhdGggZD0iTTQ1MCA1MDAgTDYwMCA0MjAgTDc1MCA1MDAgWiIvPgo8cmVjdCB4PSI1ODAiIHk9IjU2MCIgd2lkdGg9IjQwIiBoZWlnaHQ9IjkwIiByeD0iNCIvPgo8L2c+CjxnIGZpbGw9IiNGRkQ5QTgiIG9wYWNpdHk9IjAuOSI+CjxyZWN0IHg9IjUwNSIgeT0iNTM1IiB3aWR0aD0iMzgiIGhlaWdodD0iMzQiIHJ4PSIzIi8+PHJlY3QgeD0iNjU1IiB5PSI1MzUiIHdpZHRoPSIzOCIgaGVpZ2h0PSIzNCIgcng9IjMiLz4KPC9nPgo8cGF0aCBkPSJNMCA3MDAgUTMwMCA2ODAgNjAwIDcwMCBUMTIwMCA2OTgiIHN0cm9rZT0iI0ZGRDlBOCIgc3Ryb2tlLW9wYWNpdHk9IjAuMTgiIGZpbGw9Im5vbmUiIHN0cm9rZS13aWR0aD0iMiIvPgo8L3N2Zz4=',
   'image/svg+xml', 'hotel-b.svg', 'imported', $json${"title":"Lareira do Hotel B"}$json$::jsonb)
ON CONFLICT (id) DO NOTHING;

INSERT INTO media_brand_video_kits (id, tenant_id, name, status, logo_asset_id, visual_config, metadata)
VALUES (
  'kit-hotel-b',
  'homolog-hotel-b',
  'Kit principal',
  'active',
  'b-logo',
  $json${"brandStudio":{"palette":[{"name":"Principal","hex":"#7C2D12"},{"name":"Secundária","hex":"#9A3412"}],"typography":{"headline":"Lora","body":"Manrope"}}}$json$::jsonb,
  $json${
    "brandIdentity": {
      "state": "approved",
      "approvedAt": "2026-12-02T12:00:00.000Z",
      "palette": [{"name":"Principal","hex":"#7C2D12"},{"name":"Secundária","hex":"#9A3412"}],
      "typography": {"headline":"Lora","body":"Manrope"},
      "toneOfVoice": ["sofisticado","tranquilo"],
      "approvedMediaAssetIds": ["b-foto-1"]
    }
  }$json$::jsonb
) ON CONFLICT (id) DO NOTHING;

INSERT INTO offer_pages (
  id, tenant_id, name, slug, status, page_type, source_type, source_id,
  offer_data, field_sources, brand_snapshot
) VALUES (
  'page-hotel-b-inverno',
  'homolog-hotel-b',
  'Pacote Inverno 2027',
  'pacote-inverno-2027-hotel-b',
  'draft',
  'pacote_completo',
  'manual',
  NULL,
  $json${
    "title":"Pacote Inverno 2027",
    "subtitle":"Lareira, vinho e trilhas na serra",
    "description":"Dois dias para desacelerar com hospedagem, café colonial e uma trilha guiada.",
    "startDate":"2027-06-10",
    "endDate":"2027-06-12",
    "price":"R$ 2.450,00",
    "inclusions":["Hospedagem 2 noites","Café colonial","Trilha guiada"],
    "conditions":["Reserva mediante disponibilidade"],
    "reference":"manual:hotel-b-inverno-2027",
    "dailyRates":[]
  }$json$::jsonb,
  $json${"title":"manual","description":"manual","price":"manual","inclusions":"manual","startDate":"manual","endDate":"manual","conditions":"manual","contact":"contato_oficial","media":"marca"}$json$::jsonb,
  NULL
) ON CONFLICT (id) DO NOTHING;

COMMIT;
