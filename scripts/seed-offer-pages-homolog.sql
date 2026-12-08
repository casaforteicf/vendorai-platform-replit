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
   'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAwIiBoZWlnaHQ9IjgwMCIgdmlld0JveD0iMCAwIDEyMDAgODAwIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjMTU1RTc1Ii8+PHRleHQgeD0iNTAlIiB5PSI1MiUiIGRvbWluYW50LWJhc2VsaW5lPSJtaWRkbGUiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGZvbnQtZmFtaWx5PSJHZW9yZ2lhLHNlcmlmIiBmb250LXNpemU9IjE2MCIgZmlsbD0iI2ZmZiI+VGVybWFzPC90ZXh0Pjwvc3ZnPg==',
   'image/svg+xml', 'termas.svg', 'imported', $json${"title":"Piscinas termais"}$json$::jsonb),
  ('aj-foto-2', 'homolog-aj-termas', 'image', 'source',
   'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAwIiBoZWlnaHQ9IjgwMCIgdmlld0JveD0iMCAwIDEyMDAgODAwIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjMEY3NjZFIi8+PHRleHQgeD0iNTAlIiB5PSI1MiUiIGRvbWluYW50LWJhc2VsaW5lPSJtaWRkbGUiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGZvbnQtZmFtaWx5PSJHZW9yZ2lhLHNlcmlmIiBmb250LXNpemU9IjE2MCIgZmlsbD0iI2ZmZiI+UGlzY2luYTwvdGV4dD48L3N2Zz4=',
   'image/svg+xml', 'piscina.svg', 'imported', $json${"title":"Piscina coberta"}$json$::jsonb)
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
      "approvedMediaAssetIds": ["aj-foto-1","aj-foto-2"]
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
   'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAwIiBoZWlnaHQ9IjgwMCIgdmlld0JveD0iMCAwIDEyMDAgODAwIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjOUEzNDEyIi8+PHRleHQgeD0iNTAlIiB5PSI1MiUiIGRvbWluYW50LWJhc2VsaW5lPSJtaWRkbGUiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGZvbnQtZmFtaWx5PSJHZW9yZ2lhLHNlcmlmIiBmb250LXNpemU9IjE2MCIgZmlsbD0iI2ZmZiI+SG90ZWwgQjwvdGV4dD48L3N2Zz4=',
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
