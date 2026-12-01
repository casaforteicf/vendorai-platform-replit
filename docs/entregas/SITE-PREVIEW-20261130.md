# SITE-PREVIEW — preview do Site Generator quebrava mídia e análise de qualidade

Atualização: 2026-11-30. Branch: `fix/site-preview-midia-qa` (base `origin/main` `8b551c7e5`).
Commit: `56056c7af` (PR [#3860](https://github.com/casaforteicf/vendorai-platform-replit/pull/3860)).
Merge: **squash na main em `f3d232cd`**.
Estado: **mergeado na main**; deploy automático da Contabo (cron) a partir de `f3d232cd`.
Validação técnica local (build + testes) registrada abaixo; **confirmação visual do preview (mídia + painel 2.0) ainda pendente de verificação humana**.

## 1. Sintoma

Print do site "Solicitar orçamento | Kraft Esquadrias" aberto em
`blob:https://app.appvendorai.com/<uuid>`:

- imagens do site com ícone de imagem quebrada (hero e seções);
- painel **Site Generator 2.0** preso em *"Não foi possível analisar"*.

## 2. Causa raiz

O preview "Abrir em nova aba" monta o HTML em um `Blob` e abre via
`URL.createObjectURL`. Uma URL `blob:` **não tem base navegável**
(*cannot-be-a-base*): o parser de URL rejeita qualquer referência relativa.

Prova reproduzível (mesmo parser da WHATWG usado pelos navegadores):

```
$ node -e "new URL('/api/storage/objects/x.png','blob:https://app.appvendorai.com/e37fc7ed')"
ERR_INVALID_URL
```

Consequências diretas no documento do preview:

1. `<img src="/api/storage/objects/...">` (mídia real do tenant, gravada em
   formato relativo) nunca carrega → imagem quebrada;
2. `fetch('/api/tenants/.../qa')` do painel 2.0 falha **antes de chegar ao
   servidor** (TypeError) e o `catch` mostrava a mensagem genérica.

Causas secundárias encontradas no caminho:

- `resolveAutomaticMedia` (Site Generator 2.0) gravava a mídia escolhida
  automaticamente como caminho relativo (`/api/storage/...`), que só funcionava
  por acidente no `srcDoc` do editor;
- o modelo podia emitir imagem externa que ninguém forneceu
  (`images.unsplash.com`, `source.unsplash.com`, placeholders, `example.com`);
  nada validava isso e o HTML era salvo com a URL morta;
- no fluxo legado (`site_config`), o hero recebia
  `https://images.unsplash.com/1600x900/?<keyword>`, que não é um endpoint
  válido (o domínio exige o id de uma foto existente) → fundo sempre quebrado.

## 3. Correções

| # | Correção | Arquivo |
|---|---|---|
| F1 | Injeta `<base href="origem/">` no documento do preview (idempotente) e promove `http://` do próprio host para `https://` quando o preview roda em HTTPS (conteúdo misto também aparece como imagem quebrada). Não revoga mais o Blob em 60 s, que impedia recarregar a aba. | `artifacts/frontend/src/lib/site-preview-document.ts`, `artifacts/frontend/src/pages/SiteGenerator.tsx` |
| F2 | Painel 2.0 passa a chamar a API por **origem absoluta** injetada pelo servidor (QA, versões, restore, motion), com timeout (`AbortController`) e mensagem de erro real (`HTTP 404 — ...`, `tempo esgotado`, etc.) em vez de "Não foi possível analisar". IDs serializados com escape para contexto de `<script>`. | `artifacts/api-server/src/routes/site_generator_preview_toolbar.ts` |
| F3 | Mídia automática do 2.0 vira URL absoluta usando a origem da requisição (`x-forwarded-host`/`host`), e a deduplicação compara URLs normalizadas. | `artifacts/api-server/src/routes/site_generator_2_runtime.ts`, `artifacts/api-server/src/lib/site-generator-2-runtime.ts` |
| F4 | `pruneUnverifiedImages`: remove `<img>` externa que o tenant não forneceu (mantém Data URI, mídia interna `/api/storage/`, `/api/sites/`, caminhos relativos e a lista real de mídias + logo). Aplicado no 2.0 (`enhanceSiteGenerator2Html` → geração/refino/patch/publish/QA) e na geração legada. Cada remoção gera log `warn` com amostra das URLs. | `artifacts/api-server/src/lib/site-required-images.ts`, `artifacts/api-server/src/lib/site-generator-2-runtime.ts`, `artifacts/api-server/src/routes/site_generator_core.ts` |
| F5 | Hero do fluxo legado não recebe mais URL Unsplash inválida: sem foto real, o template usa o gradiente da marca. | `artifacts/api-server/src/routes/site_config.ts` |

## 4. Validação executada

| Verificação | Comando | Resultado |
|---|---|---|
| Testes do preview (frontend) | `npx vitest run src/lib/site-preview-document.test.ts` | **7/7 OK** |
| Testes do painel 2.0 | `npx vitest run src/routes/site_generator_preview_toolbar.test.ts` | **7/7 OK** (inclui `new Function` no runtime injetado — garante JS sintaticamente válido) |
| Testes de poda de imagem | `npx vitest run src/lib/site-required-images.test.ts` | **5/5 OK** |
| Testes de mídia absoluta | `npx vitest run src/lib/site-generator-2-runtime.media.test.ts` | **4/4 OK** |
| Suíte de regressão do módulo | `npx vitest run` (6 arquivos: motion, mídia, poda, painel, `siteMediaQuality`, `siteRenderedVisualQa`) | **22 passando, 1 skip pré-existente** |
| Gate de bundle da API | `node ./build.mjs` | **EXIT 0** (11 s) |
| Build do frontend | `npx vite build --config vite.config.ts` | **EXIT 0** (1m46s) |
| Gate `tsc` (obrigatório no CLAUDE.md) | `tsc -p tsconfig.launch-ci.json --noEmit` | **NÃO passou**: 657 erros **pré-existentes** de dependência (`drizzle-orm` duplicado em `@types+pg@8.20.0` e `8.20.1`, `TS6305` de `api-client-react` sem `dist`) em arquivos não tocados. **0 erros** nos arquivos deste lote. |

Tentativa de sanar o ambiente: `pnpm install --no-frozen-lockfile` aborta com
`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY` (pnpm quer remover `node_modules`
por divergência de store/lockfile). Não foi forçado para não desestabilizar o
worktree compartilhado com outro agente.

## 5. O que NÃO foi validado (honestidade de estado)

- **Sem acesso à Contabo** (sem chave SSH) e sem credencial de tenant: não foi
  possível abrir o preview real do print nem conferir o HTML salvo daquele site.
- Nenhuma homologação, merge ou deploy executado.
- Se aquele site tiver imagens absolutas em `http://` (proxy sem
  `X-Forwarded-Proto`, que também afeta `baseOrigin` da geração), o preview
  agora promove para `https://`, mas o **site publicado** continua usando a URL
  http gravada. Verificar no servidor.
- Sites já salvos só perdem as imagens inventadas quando passarem por
  refino/publish/QA (a poda não reescreve o banco em leitura).

## 6. Próximos passos

1. Abrir PR e validar na Contabo (homologação) com um tenant real: abrir
   "Abrir em nova aba" e conferir mídia + painel de QA.
2. Conferir `X-Forwarded-Proto` no nginx e o `baseOrigin` gravado em
   `site_generation_jobs` — se estiver `http://`, corrigir a cadeia (afeta
   mídia absoluta dos sites).
3. Gerar um site de tenant **sem mídia real** e confirmar: nenhum `<img>`
   externo no HTML salvo; log
   `Site Generator 2: imagens externas não fornecidas pelo tenant removidas do HTML`.
4. Reabrir o preview do site do print e validar visualmente (evidência em
   `docs/evidencias/`).

## 7. Arquivos alterados

- `artifacts/api-server/src/lib/site-generator-2-runtime.ts`
- `artifacts/api-server/src/lib/site-generator-2-runtime.media.test.ts` (novo)
- `artifacts/api-server/src/lib/site-required-images.ts`
- `artifacts/api-server/src/lib/site-required-images.test.ts` (novo)
- `artifacts/api-server/src/routes/site_config.ts`
- `artifacts/api-server/src/routes/site_generator_2_runtime.ts`
- `artifacts/api-server/src/routes/site_generator_core.ts`
- `artifacts/api-server/src/routes/site_generator_preview_toolbar.ts`
- `artifacts/api-server/src/routes/site_generator_preview_toolbar.test.ts`
- `artifacts/frontend/src/lib/site-preview-document.ts` (novo)
- `artifacts/frontend/src/lib/site-preview-document.test.ts` (novo)
- `artifacts/frontend/src/pages/SiteGenerator.tsx`
