# OFFER-PAGE-20261208 — Geração automática de páginas com a marca do tenant

Atualização: 2026-12-08 · Versão: 2.0 · Branch de release: `release/offer-pages`
Base: `32dc7f4ab` · PR: [#4131](https://github.com/casaforteicf/vendorai-platform-replit/pull/4131)
Deploy: `main @ ec159fdfe` · frontend `4d93ded4f`
Estado: **publicado em produção**.

Página pública: <https://app.appvendorai.com/oferta/pacote-tiradentes-2027-aj>

## 1. Objetivo e escopo

Gerar páginas de oferta com a identidade aprovada e os dados comerciais do tenant, cobrindo:

1. marca aprovada (logo, paleta, tipografia, tom, mídia) e canal oficial;
2. oferta a partir de pacote/campanha, com seleção e conferência de documentos;
3. página completa e responsiva, com CTA oficial e referência da oferta;
4. validação de essenciais, contraste, celular e destino do CTA;
5. reaplicação de marca/dados, histórico, comparação e restauração.

## 2. Implementação

### 2.1 Backend

| Item | Arquivo |
|---|---|
| Tabelas `offer_pages` / `offer_page_revisions`, RLS, revisão publicada separada | `lib/db/migrations/578_offer_brand_pages.sql`, `lib/db/src/schema/offer_pages.ts` |
| Marca aprovada, logo, paleta, tipografia, tom, mídia, localização e contato oficial | `artifacts/api-server/src/services/offer-page-brand.ts` |
| Importação de pacote/campanha, fontes por campo, CTA oficial | `artifacts/api-server/src/services/offer-page-offer.ts` |
| Extração de PDF/DOCX/TXT e divergências | `artifacts/api-server/src/services/offer-page-document.ts` |
| Template completo (hero, acomodações, inclusões, galeria, condições, localização, FAQ) | `artifacts/api-server/src/services/offer-page-generator.ts` |
| Comparação, reaplicação com ajustes manuais preservados | `artifacts/api-server/src/services/offer-page-revisions.ts` |
| Rotas tenant + pública, aprovação, publicação, diff, restauração, marca | `artifacts/api-server/src/routes/offer_pages.ts` |
| Contexto RLS por requisição e fila de consultas por conexão | `artifacts/api-server/src/lib/tenant-context.ts` |
| Registro do router (público antes do auth; tenant depois) | `artifacts/api-server/src/routes/index.ts` |

### 2.2 Frontend

| Item | Arquivo |
|---|---|
| Estúdio: lista, criação, editor, prévia 390/768/1280, pendências, aprovação, publicação, histórico, diff, restauração, documentos, marca | `artifacts/frontend/src/pages/OfferPages.tsx` |
| Rota pública `/oferta/:slug` | `artifacts/frontend/src/pages/OfferPagePublic.tsx` |
| Rotas `/paginas` e `/oferta/:slug` | `artifacts/frontend/src/AppLegacy.tsx` |
| Menu “Páginas de oferta” | `artifacts/frontend/src/components/layout/SidebarLayoutLegacy.tsx` |
| Botão “Gerar página” nos pacotes | `artifacts/frontend/src/pages/Pacotes.tsx` |

### 2.3 Identidade da marca

O AJ não é teal. A identidade usada é a do site oficial [ajtermasirai.com.br](https://ajtermasirai.com.br/):

- amarelo **`#F2CB16`**, navy **`#1A2E40`** e azul **`#0089F7`**;
- **Roboto** como tipografia;
- logo oficial amarelo com `logoBackdrop` navy;
- fotos reais de piscinas, Quarto Master, Cabana Luxo e fachada.

O template **não tem cor fixa de agência**. `paper`, `sand`, `ink`, `muted`, `line`, `brand-deep` e `brand-strong` são derivados do kit aprovado. O contraste do texto do botão e do CTA final é calculado por marca.

### 2.4 Cenário publicado

Tenant real: `25632d04-dfba-4d51-a43a-554426b12096` — **AJ Termas Hotel Iraí**.

- 6 mídias públicas (logo + 5 fotos oficiais);
- kit `homolog-aj-page-kit` aprovado, `logoBackdrop` `#1A2E40`;
- categoria, 3 produtos, pacote `aj-pacote-tiradentes-2027`;
- página `homolog-aj-page-tiradentes-2027` (slug `pacote-tiradentes-2027-aj`);
- período 18–21/04/2027, R$ 1.890,00, inclusões e condições;
- `cidade/estado` corrigidos para `Iraí/RS` e nome fantasia para `AJ Termas Hotel Iraí`.

O seed sintético `scripts/seed-offer-pages-homolog.sql` continua disponível para o **Hotel B Serra** como segundo tenant de teste, com outra paleta, fontes, mídia e WhatsApp.

## 3. Aceite — situação

| Critério | Evidência | Situação |
|---|---|---|
| Página do AJ com identidade aprovada, dados cadastrados e WhatsApp correto | Produção: `generate 201`, `approve 200`, `publish 201`; HTML público 200 com `#F2CB16`, título, localização e FAQ | **Publicado em produção** |
| Conferir 390/768/1280 | Screenshots 1280/390 da URL de produção; render 768 do mesmo template | **Publicado e conferido em 1280/390** |
| Segundo tenant com identidade diferente | Seed Hotel B + testes de isolamento + renders | **Validado em teste/render**; não publicado |
| Remover dado obrigatório → pendência e captação | Testes de essenciais e captação de interesse | **Validado em teste** |
| Reaplicar marca, comparar, preservar ajustes e aprovar antes do endereço público | Testes de reaplicação e de publicação (revisão publicada separada) | **Validado em teste**; UI disponível para conferência manual |

## 4. Validação executada

| Verificação | Comando/evidência | Resultado |
|---|---|---|
| Suíte do lote | 7 arquivos de teste | **46/46** |
| Bundle da API | `node ./build.mjs` | **EXIT 0** |
| Build do frontend | `vite build` | **EXIT 0** |
| Migration 578 em homologação | `vendorai_homolog_v2` | **OK**; checksum `d0e8998…b76` |
| Migration 578 em produção | `vendorai_migration_prepare` | **OK**; checksum idêntico; controle `578` |
| Backup de produção | `pg_dump -Fc` | **96 MB**, SHA `0e75726…08b3`, restore list OK |
| Seed no tenant real | `seed-offer-pages-aj-homolog.sql` | **OK**: 6 mídias, kit, pacote, página |
| E2E com role restrita de produção | `vendorai_app_login` + banco real | **context 200, generate 201, approve 200, publish 201, public 200 (41.543 bytes)** |
| Deploy backend | auto-deploy Contabo | **OK** `vendorai-api:main-ec159fdfe`; healthcheck 200 |
| Deploy frontend | auto-deploy Contabo | **OK** release `4d93ded4f`; `/oferta/...` 200 |
| Revisões | `offer_page_revisions` | **6 revisões; 1 publicada ativa**; anteriores superseded |

Detalhes: [OFFER-PAGE-PROD-APPLY-20261208.txt](../evidencias/OFFER-PAGE-PROD-APPLY-20261208.txt).

## 5. Evidências visuais de produção

- [1280px](../evidencias/OFFER-PAGE-PROD-AJ-1280.png)
- [390px](../evidencias/OFFER-PAGE-PROD-AJ-390.png)

## 6. Pendências reais

1. **Segundo tenant** (Hotel B) validado em teste/render, mas não publicado.
2. **Reaplicação/diff/restauração na UI** têm cobertura de teste e rota publicada; falta a conferência manual no navegador autenticado.
3. Fora isso, o fluxo AJ está publicado.

## 7. Rollback

- Banco: restaurar `.backups/offer-pages-20261208/vendorai_migration_prepare_20261208-1628.dump`.
- Código: reverter o merge na `main`; o auto-deploy mantém a release anterior do frontend e a imagem anterior da API.
- Frontend: `ln -sfn /var/www/vendorai-app/releases/<sha-anterior> /var/www/vendorai-app/current`.
