-- seed-offer-pages-aj-homolog.sql
-- Aplica o cenário do Pacote Tiradentes 2027 no TENANT REAL do AJ já
-- existente no banco de homologação (não cria tenant duplicado).
--
-- Uso (psql):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/seed-offer-pages-aj-homolog.sql
--
-- Requer a migration 578 aplicada. Idempotente: atualiza os mesmos IDs.

\set ON_ERROR_STOP on

SELECT id AS aj_tenant
  FROM tenants
 WHERE name ILIKE '%aj termas%' OR nome_empresa ILIKE '%aj termas%'
 ORDER BY created_at ASC
 LIMIT 1
\gset

\if :{?aj_tenant}
\else
  \echo 'Tenant AJ Termas não encontrado neste banco.'
  \quit 1
\endif

BEGIN;

-- ── Ativos públicos da marca (logo e fotos) ────────────────────────────────
INSERT INTO media_assets (id, tenant_id, type, role, storage_url, mime_type, original_filename, source, metadata)
VALUES
  ('homolog-aj-page-logo', :'aj_tenant', 'image', 'source',
   'https://ajtermasirai.com.br/wp-content/uploads/2025/11/LOGO-AJ-TERMAS-600PX-1.png',
   'image/png', 'aj-logo.png', 'imported', $json${"title":"Logo AJ Termas","approved":true}$json$::jsonb),
  ('homolog-aj-page-foto-1', :'aj_tenant', 'image', 'source',
   'https://ajtermasirai.com.br/wp-content/uploads/2026/10/FOTO-PRAIA-AJ-1-scaled.jpg',
   'image/jpeg', 'piscinas-termas.jpg', 'imported', $json${"title":"Piscinas termais","approved":true}$json$::jsonb),
  ('homolog-aj-page-foto-2', :'aj_tenant', 'image', 'source',
   'https://ajtermasirai.com.br/wp-content/uploads/2026/04/QUARTO-MASTER-ok.jpg',
   'image/jpeg', 'quarto-master.jpg', 'imported', $json${"title":"Quarto Master","approved":true}$json$::jsonb),
  ('homolog-aj-page-foto-3', :'aj_tenant', 'image', 'source',
   'https://ajtermasirai.com.br/wp-content/uploads/2026/04/Cabana-Luxo.jpg',
   'image/jpeg', 'cabana-luxo.jpg', 'imported', $json${"title":"Cabana Luxo","approved":true}$json$::jsonb),
  ('homolog-aj-page-foto-4', :'aj_tenant', 'image', 'source',
   'https://ajtermasirai.com.br/wp-content/uploads/2026/10/FOTO-FRENTE-AJ-TERMAS-scaled.jpg',
   'image/jpeg', 'fachada.jpg', 'imported', $json${"title":"Fachada","approved":true}$json$::jsonb),
  ('homolog-aj-page-foto-5', :'aj_tenant', 'image', 'source',
   'https://ajtermasirai.com.br/wp-content/uploads/2026/10/FOTO-PRAIA-AJ-2-scaled.jpg',
   'image/jpeg', 'piscinas-externas.jpg', 'imported', $json${"title":"Piscinas externas","approved":true}$json$::jsonb)
ON CONFLICT (id) DO UPDATE SET
  tenant_id = EXCLUDED.tenant_id,
  storage_url = EXCLUDED.storage_url,
  mime_type = EXCLUDED.mime_type,
  original_filename = EXCLUDED.original_filename,
  metadata = EXCLUDED.metadata;

-- ── Kit de marca aprovado para a página ────────────────────────────────────
INSERT INTO media_brand_video_kits (id, tenant_id, name, status, logo_asset_id, visual_config, metadata)
VALUES (
  'homolog-aj-page-kit',
  :'aj_tenant',
  'Kit público AJ Termas',
  'active',
  'homolog-aj-page-logo',
  $json${
    "brandStudio": {
      "palette": [
        {"name":"Principal","hex":"#F2CB16","use":"CTAs, destaques e carimbo"},
        {"name":"Secundária","hex":"#1A2E40","use":"Textos, rodapé e superfícies escuras"},
        {"name":"Apoio","hex":"#0089F7","use":"Detalhes e links"}
      ],
      "typography": {"headline":"Roboto","body":"Roboto","notes":"Títulos de impacto; corpo legível no celular"}
    }
  }$json$::jsonb,
  $json${
    "brandIdentity": {
      "state": "approved",
      "approvedAt": "2026-12-08T19:00:00.000Z",
      "palette": [
        {"name":"Principal","hex":"#F2CB16","use":"CTAs, destaques e carimbo"},
        {"name":"Secundária","hex":"#1A2E40","use":"Textos, rodapé e superfícies escuras"},
        {"name":"Apoio","hex":"#0089F7","use":"Detalhes e links"}
      ],
      "typography": {"headline":"Roboto","body":"Roboto","notes":"Títulos de impacto; corpo legível no celular"},
      "logoBackdrop": "#1A2E40",
      "toneOfVoice": ["acolhedor","familiar","direto"],
      "approvedMediaAssetIds": [
        "homolog-aj-page-foto-1",
        "homolog-aj-page-foto-2",
        "homolog-aj-page-foto-3",
        "homolog-aj-page-foto-4",
        "homolog-aj-page-foto-5"
      ]
    }
  }$json$::jsonb
)
ON CONFLICT (id) DO UPDATE SET
  tenant_id = EXCLUDED.tenant_id,
  logo_asset_id = EXCLUDED.logo_asset_id,
  visual_config = EXCLUDED.visual_config,
  metadata = EXCLUDED.metadata,
  status = 'active';

-- ── Catálogo e pacote ──────────────────────────────────────────────────────
INSERT INTO categorias_produto (id, tenant_id, nome, slug, ativo, nivel, oficial)
VALUES ('homolog-aj-page-cat-pacotes', :'aj_tenant', 'Pacotes', 'pacotes', true, 'categoria', true)
ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, nome = EXCLUDED.nome, ativo = true;

INSERT INTO produtos_catalogo (id, tenant_id, nome, product_type, descricao, preco_base, unidade, ativo, categoria_id)
VALUES
  ('homolog-aj-page-prod-hospedagem', :'aj_tenant', 'Hospedagem 2 noites', 'service', 'Duas noites em apartamento família', 900.00, 'un', true, 'homolog-aj-page-cat-pacotes'),
  ('homolog-aj-page-prod-cafe', :'aj_tenant', 'Café da manhã', 'service', 'Café da manhã incluso por pessoa', 120.00, 'un', true, 'homolog-aj-page-cat-pacotes'),
  ('homolog-aj-page-prod-termas', :'aj_tenant', 'Acesso às termas', 'service', 'Acesso às piscinas termais', 150.00, 'un', true, 'homolog-aj-page-cat-pacotes')
ON CONFLICT (id) DO UPDATE SET
  tenant_id = EXCLUDED.tenant_id,
  nome = EXCLUDED.nome,
  preco_base = EXCLUDED.preco_base,
  categoria_id = EXCLUDED.categoria_id,
  ativo = true;

INSERT INTO pacotes (id, tenant_id, nome, descricao, preco_pacote, ativo)
VALUES (
  'homolog-aj-pacote-tiradentes-2027',
  :'aj_tenant',
  'Pacote Tiradentes 2027',
  'Três dias de descanso nas águas termais, com hospedagem e café da manhã.',
  1890.00,
  true
)
ON CONFLICT (id) DO UPDATE SET
  tenant_id = EXCLUDED.tenant_id,
  nome = EXCLUDED.nome,
  descricao = EXCLUDED.descricao,
  preco_pacote = EXCLUDED.preco_pacote,
  ativo = true;

INSERT INTO pacote_itens (id, pacote_id, produto_id, quantidade)
VALUES
  ('homolog-aj-page-item-1', 'homolog-aj-pacote-tiradentes-2027', 'homolog-aj-page-prod-hospedagem', 1),
  ('homolog-aj-page-item-2', 'homolog-aj-pacote-tiradentes-2027', 'homolog-aj-page-prod-cafe', 2),
  ('homolog-aj-page-item-3', 'homolog-aj-pacote-tiradentes-2027', 'homolog-aj-page-prod-termas', 1)
ON CONFLICT (id) DO UPDATE SET
  pacote_id = EXCLUDED.pacote_id,
  produto_id = EXCLUDED.produto_id,
  quantidade = EXCLUDED.quantidade;

-- ── Página em rascunho ─────────────────────────────────────────────────────
INSERT INTO offer_pages (
  id, tenant_id, name, slug, status, page_type, source_type, source_id,
  offer_data, field_sources, brand_snapshot
) VALUES (
  'homolog-aj-page-tiradentes-2027',
  :'aj_tenant',
  'Pacote Tiradentes 2027',
  'pacote-tiradentes-2027-aj',
  'draft',
  'pacote_completo',
  'pacote',
  'homolog-aj-pacote-tiradentes-2027',
  $json${
    "title":"Pacote Tiradentes 2027",
    "subtitle":"Três dias nas termas de Iraí",
    "description":"Hospedagem, café da manhã e acesso às piscinas termais para curtir o feriado em família.",
    "startDate":"2027-04-18",
    "endDate":"2027-04-21",
    "price":"R$ 1.890,00",
    "inclusions":["Hospedagem 2 noites","Café da manhã","Acesso às termas"],
    "conditions":["Reserva mediante disponibilidade","Pagamento em até 3x sem juros"],
    "reference":"pacote:homolog-aj-pacote-tiradentes-2027",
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
)
ON CONFLICT (id) DO UPDATE SET
  tenant_id = EXCLUDED.tenant_id,
  name = EXCLUDED.name,
  slug = EXCLUDED.slug,
  status = 'draft',
  page_type = EXCLUDED.page_type,
  source_type = EXCLUDED.source_type,
  source_id = EXCLUDED.source_id,
  offer_data = EXCLUDED.offer_data,
  field_sources = EXCLUDED.field_sources,
  updated_at = NOW();

COMMIT;

SELECT 'ok' AS status,
       :'aj_tenant' AS tenant_id,
       (SELECT count(*) FROM media_assets WHERE tenant_id = :'aj_tenant' AND id LIKE 'homolog-aj-page-%') AS media,
       (SELECT count(*) FROM offer_pages WHERE tenant_id = :'aj_tenant' AND id = 'homolog-aj-page-tiradentes-2027') AS page;
