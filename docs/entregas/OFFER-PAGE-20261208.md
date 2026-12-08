# OFFER-PAGE-20261208 — Geração automática de páginas com a marca do tenant

Atualização: 2026-12-08 · Versão: 1.1 · Branch: `feat/offer-page-brand-generator`
Base: `32dc7f4ab`
Commits do lote: `87ba071ad` (site completo) e `644dc5274` (aplicação em homologação)
Estado: **banco de homologação aplicado + fluxo E2E validado via API**.
A UI/rotas ainda **não foram publicadas** no container de homologação porque ele roda a imagem antiga (`vendorai-api:main-8ab8a55b4`); não houve merge nem deploy de produção.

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

O template **não tem cor fixa de agência**. `paper`, `sand`, `ink`, `muted`, `line`, `brand-deep` e `brand-strong` são derivados do kit aprovado. O contraste do texto do botão e do CTA final é calculado por marca (amarelo → texto escuro; terracota → texto claro).

### 2.4 Cenário aplicado em homologação

`scripts/seed-offer-pages-aj-homolog.sql` usa o **tenant real** `25632d04-dfba-4d51-a43a-554426b12096` (`Aj termas irai`) e cria:

- 6 mídias públicas (logo + 5 fotos oficiais);
- kit `homolog-aj-page-kit` aprovado;
- categoria, 3 produtos e o pacote `homolog-aj-pacote-tiradentes-2027`;
- página `homolog-aj-page-tiradentes-2027` (slug `pacote-tiradentes-2027-aj`), com período 18–21/04/2027, R$ 1.890,00, inclusões e condições.

O seed sintético `scripts/seed-offer-pages-homolog.sql` continua disponível para criar o **Hotel B Serra** como segundo tenant de teste, com outra paleta, fontes, mídia e WhatsApp.

## 3. Aceite — situação

| Critério | Evidência | Situação |
|---|---|---|
| Página do AJ com identidade aprovada, dados cadastrados e WhatsApp correto | Seed no tenant real + migration + E2E: `generate 201`, `approve 200`, `publish 201`; HTML público com `#F2CB16` e título | **Aplicado no banco e validado via API**; falta abrir na UI |
| Conferir 390/768/1280 | Renders do mesmo gerador com imagens carregadas | **Renderizado**; falta conferência na UI publicada |
| Segundo tenant com identidade diferente | Seed Hotel B + testes de isolamento + renders | **Teste/render**; não aplicado no banco de homolog |
| Remover dado obrigatório → pendência e captação | Testes de essenciais e captação de interesse | **Validado em teste** |
| Reaplicar marca, comparar, preservar ajustes e aprovar antes do endereço público | Testes de reaplicação e de publicação (revisão publicada separada) | **Validado em teste**; UI pendente |

## 4. Validação executada

| Verificação | Comando/evidência | Resultado |
|---|---|---|
| Suíte do lote | 7 arquivos de teste | **46/46** |
| Bundle da API | `node ./build.mjs` | **EXIT 0** |
| Typecheck dos arquivos do lote | `tsc -p tsconfig.launch-ci.json` filtrado | **0 erros no lote** |
| Build do frontend | `vite build` | **EXIT 0** |
| Migration 578 em homologação | `psql -1 -v ON_ERROR_STOP=1` em `vendorai_homolog_v2` | **OK**; checksum `d0e8998…b76`; controle `578` |
| Backup antes da migration | `pg_dump -Fc` | **95 MB**, SHA `adc67c4…b339a`, restore list OK |
| Seed no tenant real | `seed-offer-pages-aj-homolog.sql` | **OK**: 6 mídias, kit, pacote, página |
| Fluxo E2E contra homolog | API real + banco real, auth de tenant_admin | **context 200, generate 201, approve 200, publish 201, public 200 (37.749 bytes)** |
| Revisões | consulta em `offer_page_revisions` | **1 published + 1 approved preview**; anteriores superseded |

Detalhes em [OFFER-PAGE-HOMOLOG-APPLY-20261208.txt](../evidencias/OFFER-PAGE-HOMOLOG-APPLY-20261208.txt).

## 5. O que falta (sem fingir execução)

1. **Publicar o código** deste branch no ambiente de homologação (imagem da API + build do frontend). O container atual ainda roda a imagem antiga e não tem `/paginas` nem as rotas públicas.
2. Após o release, abrir `/paginas` como administrador do AJ, gerar/aprovar/publicar pela UI e conferir `/oferta/pacote-tiradentes-2027-aj` em 390/768/1280.
3. Testar reaplicação/diff/restauração na UI e o segundo tenant.
4. Só depois promover para produção, conforme o processo de release.

Nada foi mergeado na `main`, nenhum deploy de produção foi feito e nenhum container existente foi substituído.

## 6. Arquivos principais

- `lib/db/migrations/578_offer_brand_pages.sql`
- `lib/db/src/schema/offer_pages.ts`
- `artifacts/api-server/src/routes/offer_pages.ts`
- `artifacts/api-server/src/services/offer-page-*.ts`
- `artifacts/api-server/src/lib/tenant-context.ts`
- `artifacts/frontend/src/pages/OfferPages.tsx`
- `artifacts/frontend/src/pages/OfferPagePublic.tsx`
- `scripts/seed-offer-pages-aj-homolog.sql`
- `scripts/seed-offer-pages-homolog.sql`
- `docs/evidencias/OFFER-PAGE-HOMOLOG-APPLY-20261208.txt`
