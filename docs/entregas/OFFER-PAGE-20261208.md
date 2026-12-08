# OFFER-PAGE-20261208 — Geração automática de páginas com a marca do tenant

Atualização: 2026-12-08 · Versão: 1.0 · Branch: `feat/offer-page-brand-generator`
Base: `32dc7f4ab` (worktree com alterações de outros lotes preservadas, não commitadas).
Commits do lote: `90c7c2353` e `1c32fd8c4` (+ ajustes finais de robustez).
Estado: **validado tecnicamente (build + testes locais)**. **Homologação e publicação pendentes** — não houve acesso à base Supabase de produção/homologação nem à Contabo nesta sessão.

## 1. Objetivo e escopo autorizado

Entregar o fluxo de geração de páginas de oferta com a identidade visual e os dados comerciais do tenant ativo, cobrindo:

1. carga automática da marca aprovada (logo, paleta, tipografia, tom de voz e mídia) e do canal oficial de atendimento;
2. carga da oferta a partir de pacote/campanha em contexto, com seleção quando houver mais de uma e conferência de documentos anexados;
3. geração de página responsiva com tokens de marca, período/inclusões no topo e CTA com o canal cadastrado + referência da oferta;
4. validação antes da publicação (pendências de marca/oferta, contraste, celular, destino do CTA, campos essenciais por tipo de página, aprovação explícita e captação de interesse);
5. correção de páginas existentes via “Reaplicar marca e dados”, com preservação de ajustes manuais, indicação do que muda, histórico de revisões, comparação com a publicação e restauração.

## 2. O que foi implementado

### 2.1 Backend

| Item | Arquivo |
|---|---|
| Tabelas `offer_pages` e `offer_page_revisions` (prévia e publicação separadas, RLS por tenant, FKs, índices) | `lib/db/src/schema/offer_pages.ts`, `lib/db/migrations/578_offer_brand_pages.sql` |
| Carga de marca aprovada + contato oficial + mídia, extração de cores do logo como sugestão e aprovação única pelo administrador | `artifacts/api-server/src/services/offer-page-brand.ts` |
| Importação de pacote/campanha, normalização, fontes por campo, seleção de oferta, CTA oficial e bloqueio de destino externo | `artifacts/api-server/src/services/offer-page-offer.ts` |
| Extração de PDF/DOCX/TXT, comparação com o cadastro e aplicação somente dos campos confirmados | `artifacts/api-server/src/services/offer-page-document.ts` |
| Template editorial responsivo e completo (hero imersivo, cartão de reserva, acomodações, inclusões, galeria, condições, localização, FAQ, CTA fixo no celular) com tokens de marca, copy por IA com revisão de alegações, captação de interesse e validação (essenciais/contraste/celular/CTA/marca) | `artifacts/api-server/src/services/offer-page-generator.ts` |
| Diferença entre revisões, reaplicação com preservação de ajustes manuais e resumo da comparação | `artifacts/api-server/src/services/offer-page-revisions.ts` |
| Rotas de estúdio, aprovação, publicação, restauração, diff, documentos, marca e rota pública (`/api/public/offer-pages/:slug` + mídia pública) | `artifacts/api-server/src/routes/offer_pages.ts` |
| Registro do router (tenant após auth; público antes do auth) | `artifacts/api-server/src/routes/index.ts` |
| Contexto de RLS por requisição (`app.tenant_id` + reset da conexão) e consultas escopadas | `artifacts/api-server/src/lib/tenant-context.ts` |
| Export do schema | `lib/db/src/schema/index.ts` |

Decisões de implementação relevantes:

- **Prévia ≠ publicação.** `offer_page_revisions.kind` separa `preview` de `published`; publicar cria uma nova revisão publicada e marca a anterior como `superseded`. Regenerar ou reaplicar nunca altera o HTML público sem nova aprovação.
- **Marca não aprovada = prévia neutra identificada.** Cores extraídas do logo ficam em `metadata.logoColorSuggestions` até a aprovação; a renderização usa a paleta neutra e mostra o aviso. Pacote completo exige marca aprovada; captação de interesse pode publicar em identidade neutra identificada.
- **Dados comerciais estruturados.** Datas, preço, diárias e inclusões vêm dos campos estruturados. A IA só escreve título/subtítulo/descrição/CTA e tem as alegações numéricas/promocionais varridas contra os fatos da oferta.
- **Contato oficial.** O CTA é derivado de `whatsapp_connections` (ou telefone/e-mail do perfil) e sempre inclui a referência da oferta. Destino divergente do número oficial é corrigido e sinalizado; domínio externo é rejeitado.
- **Fontes por campo e rastreabilidade.** `field_sources` registra `pacote`, `campanha`, `marca`, `documento`, `manual`, `contato_oficial` ou `ausente`, exibido como pendência no editor. Cada revisão guarda `sourceRef` (tipo, id e versão da oferta) e o snapshot da marca (kit, versão, logo e IDs de mídia).
- **Mídia pública.** A versão publicada reescreve fotos/logo para `/api/public/offer-pages/:slug/media/:assetId`, que só entrega assets da revisão publicada e do tenant dono.
- **RLS.** As rotas autenticadas reservam uma conexão, definem `app.tenant_id` e usam `scopedQuery`; a conexão é resetada antes de voltar ao pool. As rotas públicas são montadas antes do `authenticate` e usam políticas de leitura apenas para a página/revisão efetivamente publicadas.

### 2.2 Frontend

| Item | Arquivo |
|---|---|
| Estúdio de páginas: lista, criação por pacote/campanha, editor, prévia em 390/768/1280px, pendências, validação, aprovação, publicação, histórico, diff, restauração, documentos e aprovação de marca | `artifacts/frontend/src/pages/OfferPages.tsx` |
| Endereço público `/oferta/:slug` (HTML publicado em iframe de documento inteiro) | `artifacts/frontend/src/pages/OfferPagePublic.tsx` |
| Rotas `/paginas` (protegida) e `/oferta/:slug` (pública) | `artifacts/frontend/src/AppLegacy.tsx` |
| Entrada “Páginas de oferta” no menu e item no allowlist de verticais | `artifacts/frontend/src/components/layout/SidebarLayoutLegacy.tsx` |
| Botão “Gerar página” em cada pacote, levando o `pacoteId` em contexto | `artifacts/frontend/src/pages/Pacotes.tsx` |

### 2.3 Cenário de homologação

`scripts/seed-offer-pages-homolog.sql` cria, de forma idempotente e **somente para homologação**:

- **AJ Termas Hotel Iraí** (`homolog-aj-termas`): identidade real do site oficial — amarelo `#F2CB16`, navy `#1A2E40`, azul `#0089F7`, Roboto, logo oficial amarelo com `logoBackdrop` navy, fotos reais de piscinas/Quarto Master/Cabana, WhatsApp `+55 55 99999-0000` e o **Pacote Tiradentes 2027** (18–21/04/2027, R$ 1.890,00) com página `pacote-tiradentes-2027-aj`;
- **Hotel B Serra** (`homolog-hotel-b`): paleta terracota (`#7C2D12`/`#9A3412`), Bodoni Moda/DM Sans, tom sofisticado, WhatsApp `+55 11 98888-7777`, duas fotos de banco e página `pacote-inverno-2027-hotel-b`.

O seed do AJ usa logo e fotos do site público da marca; o Hotel B usa imagens de banco apenas para o cenário sintético. Em um tenant real, a mesma marca é montada pelo editor (“Importar / aprovar marca”) usando a biblioteca de mídia existente.

### 2.4 Identidade da marca — correção de fidelidade

A primeira versão do template usava uma paleta teal e uma tipografia de teste que **não eram a identidade do AJ**. A identidade foi corrigida com base no site oficial [ajtermasirai.com.br](https://ajtermasirai.com.br/):

- **Paleta oficial:** amarelo `#F2CB16` (principal), navy `#1A2E40` (secundária) e azul `#0089F7` (apoio).
- **Tipografia:** `Roboto`, carregada via Google Fonts, com fallback local.
- **Logo real:** `LOGO-AJ-TERMAS-600PX-1.png` do site oficial, com `logoBackdrop` navy para o amarelo manter contraste.
- **Fotografia real:** piscinas, Quarto Master e Cabana Luxo do próprio AJ. O Hotel B usa imagens de banco apenas para o cenário sintético de segundo tenant.

O template deixou de ter cores fixas de “agência” (areia, floresta, creme). Agora **todos os neutros e superfícies são derivados do kit**:

- `--paper` e `--sand` = mistura do `primary` com branco/creme;
- `--brand-deep` e `--brand-strong` = `secondary` escuro ou mistura do `primary` com tinta;
- `--ink`, `--muted` e `--line` derivam de `deep`/`secondary`;
- texto de botão (`--on-brand`) é calculado por contraste (amarelo → texto escuro; terracota → texto claro);
- CTA final escolhe entre `primary` e branco conforme o contraste contra o fundo;
- `logoBackdrop` é configurável no editor de marca para logos claros sobre fundo escuro.

Um teste específico cobre marca clara (amarelo AJ), garantindo contraste e texto escuro.

## 3. Aceite — mapeamento e evidência

| Critério de aceite | Evidência local | Situação |
|---|---|---|
| Gerar página do AJ com identidade aprovada, somente dados cadastrados e WhatsApp correto | Testes `resolveBrandProfile` (marca aprovada + WhatsApp), `buildOfferPageHtml` (cor, tipografia, período, inclusões, `wa.me/5555999990000`) e seed do AJ | **Validado em teste unitário**; falta execução no navegador/homologação |
| Conferir sob diferentes larguras de tela | Preview com 390/768/1280px; template com `viewport` e breakpoint; validação de celular no servidor | **Validado em build/teste**; falta conferência visual humana |
| Segundo tenant com paleta, fontes, mídia e contato diferentes e isolamento | Seed do Hotel B + testes `resolveBrandProfile` com dois fixtures e teste de loader comprovando que todas as 5 consultas usam o `tenantId` pedido | **Validado em teste unitário**; falta execução no navegador |
| Remover dado obrigatório e conferir pendência + captação de interesse | Teste “bloqueia pacote completo sem período, valor e inclusões” e “permite prévia de captação de interesse com dados faltantes” | **Validado em teste unitário** |
| Reaplicar marca, comparar versões, preservar ajustes manuais e aprovar antes de atualizar o endereço | Testes de `reapplyOfferPage`/`compareRevisionConfigs` + testes de rota “publica prévia aprovada criando revisão publicada separada”, “recusa publicar prévia não aprovada” e “aprova prévia sem publicar” | **Validado em teste unitário/contrato de rota**; falta homologação |

## 4. Testes e gates executados

| Verificação | Comando | Resultado |
|---|---|---|
| Suíte do lote (7 arquivos) | `npx vitest run src/services/offer-page-*.test.ts src/routes/offer_pages.test.ts` | **46/46 passando** |
| Gate de bundle da API | `node ./build.mjs` (em `artifacts/api-server`) | **EXIT 0** |
| Typecheck dos arquivos novos | `tsc -p tsconfig.launch-ci.json --noEmit` filtrado por `offer-page|offer_pages|schema/offer` | **0 erros nos arquivos do lote** (o repositório tem erros pré-existentes de dependências em outros arquivos) |
| Tipo do frontend nos arquivos do lote | `tsc -p tsconfig.json --noEmit` filtrado por `OfferPage|Pacotes(` | **0 erros** |
| Build do frontend | `npx vite build --config vite.config.ts` | **EXIT 0** (1m43s) |
| Sintaxe/aplicação da migration 578 | `psql -v ON_ERROR_STOP=1 -f 578_offer_brand_pages.sql` em banco temporário no container de homologação | **OK**: tabelas, checks, índices, FKs, RLS e políticas criadas; banco temporário removido |

Logs resumidos em `docs/evidencias/OFFER-PAGE-20261208-testes.txt`.

### Revisão de qualidade visual (2026-12-08 — direção de arte + identidade da marca)

A primeira versão era estruturalmente correta, mas genérica. A versão final foi tratada como peça de agência:

- **Fotografia real** no cenário de homologação (AJ: piscina ao entardecer, quarto, café da manhã; Hotel B: chalé na serra e quarto). Em produção entram apenas `media_assets` aprovados do tenant; as fotos do seed são de banco (Unsplash) e servem só para homologação.
- **Tipografia autoral**: Fraunces + Manrope no AJ e Bodoni Moda + DM Sans no Hotel B, com Google Fonts e fallback local.
- **Hero editorial** com carimbo circular do período (18—21 ABR / 2027), navegação por capítulos e fatos rápidos com ícones SVG.
- **Cartão de reserva sobreposto** ao hero, criando profundidade entre a imagem e a seção “01 · A experiência”.
- **Capítulos numerados** (01–04) como estrutura de leitura, não decoração.
- **Faixa de inclusões em areia quente**, quebrando o monocromático do teal.
- **Galeria em mosaico** com legendas e proporções estáveis; placeholders com gradiente da marca.
- **CTA final** com monograma fantasma e **wordmark gigante no rodapé**.
- **Site mais completo**: “Onde você vai ficar” com mídias de acomodação, galeria de áreas comuns, **Localização** com arte de mapa, **Perguntas frequentes** em accordion e **contato no rodapé**.
- **CTA fixo no celular**, foco visível, `prefers-reduced-motion`, fallback para imagem quebrada e `scroll-margin` para âncoras.
- Validação de contraste/celular/CTA mantida no servidor.
- Seções extras só aparecem quando existem dados: sem foto de quarto não há card de acomodação; sem cidade/UF não há localização; FAQ é montado a partir de inclusões, período, condições e contato.

Evidência visual do template (mesmo gerador usado pela API, renderizado em Chrome/Puppeteer, com as imagens carregadas):

- [390px — topo](../evidencias/OFFER-PAGE-AJ-390.png)
- [390px — cartão de reserva](../evidencias/OFFER-PAGE-AJ-390-parte2.png)
- [390px — galeria/localização](../evidencias/OFFER-PAGE-AJ-390-parte3.png)
- [390px — FAQ/CTA](../evidencias/OFFER-PAGE-AJ-390-parte4.png)
- [768px](../evidencias/OFFER-PAGE-AJ-768.png)
- [1280px](../evidencias/OFFER-PAGE-AJ-1280.png)
- [HTML gerado](../evidencias/OFFER-PAGE-AJ-preview.html)

Segundo tenant (Hotel B Serra), com paleta terracota, Bodoni/DM Sans, mídia e WhatsApp diferentes:

- [390px](../evidencias/OFFER-PAGE-HOTELB-390.png)
- [1280px](../evidencias/OFFER-PAGE-HOTELB-1280.png)
- [HTML gerado](../evidencias/OFFER-PAGE-HOTELB-preview.html)

Esses renders usam os dados do cenário AJ/Hotel B e a marca aprovada do seed, mas ainda não passaram pelo banco real nem pelo navegador autenticado do produto.

## 5. O que NÃO foi validado (honestidade de estado)

- **A migration 578 foi validada sintaticamente/aplicada em um banco temporário isolado** (container de homologação), mas **não foi aplicada no banco real de homologação/produção**: não há credencial Supabase disponível e não foi usado produção como teste.
- **Seed não foi executado**; o cenário AJ/Hotel B está pronto, mas depende de um banco de homologação migrado.
- **Sem navegador autenticado**: não houve conferência visual real em 390/768/1280px, nem publicação de uma página no endereço público.
- **Sem deploy**: nada foi mergeado, publicado ou promovido. A branch contém apenas o lote.
- A suíte completa da API (`tsc` global) continua com erros pré-existentes de dependências (`api-client-react` sem `dist`, `drizzle-orm` duplicado); o gate efetivo de bundle passou.

## 6. Próximos passos para homologação

1. Aplicar a migration 578 no banco de homologação (`pnpm --filter @workspace/db migrate` ou o processo padrão da Contabo) e conferir as políticas RLS.
2. Executar `scripts/seed-offer-pages-homolog.sql` em homologação.
3. Entrar como administrador do AJ, abrir `/pacotes` → **Gerar página** do Pacote Tiradentes 2027, gerar prévia, aprovar e publicar; conferir `/oferta/pacote-tiradentes-2027-aj` em 390/768/1280px.
4. Repetir com o Hotel B e confirmar que marca, mídia e WhatsApp não se misturam.
5. Editar a página publicada, reaplicar marca/dados, comparar com a publicação, aprovar e republicar; restaurar uma revisão anterior e conferir o endereço público.
6. Registrar prints em `docs/evidencias/` e atualizar este documento para **homologado**.

## 7. Arquivos alterados/criados

- `lib/db/migrations/578_offer_brand_pages.sql` (novo)
- `lib/db/src/schema/offer_pages.ts` (novo)
- `lib/db/src/schema/index.ts`
- `artifacts/api-server/src/routes/index.ts`
- `artifacts/api-server/src/routes/offer_pages.ts` (novo)
- `artifacts/api-server/src/routes/offer_pages.test.ts` (novo)
- `artifacts/api-server/src/services/offer-page-tokens.ts` (novo)
- `artifacts/api-server/src/services/offer-page-brand.ts` (novo)
- `artifacts/api-server/src/services/offer-page-brand.test.ts` (novo)
- `artifacts/api-server/src/services/offer-page-brand.loader.test.ts` (novo)
- `artifacts/api-server/src/services/offer-page-offer.ts` (novo)
- `artifacts/api-server/src/services/offer-page-offer.test.ts` (novo)
- `artifacts/api-server/src/services/offer-page-document.ts` (novo)
- `artifacts/api-server/src/services/offer-page-document.test.ts` (novo)
- `artifacts/api-server/src/services/offer-page-generator.ts` (novo)
- `artifacts/api-server/src/services/offer-page-generator.test.ts` (novo)
- `artifacts/api-server/src/services/offer-page-revisions.ts` (novo)
- `artifacts/api-server/src/services/offer-page-revisions.test.ts` (novo)
- `artifacts/frontend/src/pages/OfferPages.tsx` (novo)
- `artifacts/frontend/src/pages/OfferPagePublic.tsx` (novo)
- `artifacts/frontend/src/AppLegacy.tsx`
- `artifacts/frontend/src/components/layout/SidebarLayoutLegacy.tsx`
- `artifacts/frontend/src/pages/Pacotes.tsx`
- `scripts/seed-offer-pages-homolog.sql` (novo)
- `docs/entregas/OFFER-PAGE-20261208.md` (novo)
- `docs/evidencias/OFFER-PAGE-20261208-testes.txt` (novo)
