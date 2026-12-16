# OCUPACAO-IMPORT-20261216 — Importação de ocupação para períodos maiores

**Versão:** 2026.12.16
**Estado:** implementado e validado com testes/build aplicáveis; PR em draft; merge e publicação pendentes
**Branch:** `fix/ocupacao-importacao-20261216`
**Commit de código:** `d06515e5133e79cfcfb83cd22564392cd13687fb`
**Base:** `main` em `6d1807358` (Escalas: abrir ficha...)
**PR:** [#4202](https://github.com/casaforteicf/vendorai-platform-replit/pull/4202) (draft)
**Data de atualização:** 2026-12-16

## Objetivo e escopo autorizado

Atender ao pedido do usuário na tela `/hotelaria/restaurante/ocupacao`: importar uma tabela de hóspedes/ocupação de **períodos maiores** e fazer a importação **atualizar** os dias já lançados, em vez de apenas preservá-los. O print mostrava o erro “A consulta demorou demais. Tente novamente.” ao ler uma imagem/PDF.

## Causa raiz confirmada

- `abFetch` do módulo A&B tinha timeout fixo de **20s**. O log de produção mostra `POST /api/tenants/.../ab/ocupacao/importar-imagem/previa` com **HTTP 499** e o container da API registrou `request aborted` em **19.877s**. A IA ainda estava processando a imagem.
- A extração de imagem/PDF estava limitada a **60 linhas** e `maxTokens: 3000`.
- O componente de importação iniciava `sobrescrever` como `false`, então dias já lançados eram preservados em vez de atualizados.

## Implementado

- `artifacts/frontend/src/lib/ab/http.ts`: `abFetch` aceita `timeoutMs` opcional; chamadas existentes mantêm 20s.
- `artifacts/frontend/src/pages/hotelaria/ab/ImportarOcupacaoImagem.tsx`:
  - preview e confirmação usam **180s** (nginx já permite 300s);
  - `sobrescrever` inicia marcado, com rótulo **“Atualizar dias já lançados (substituir valores)”**;
  - texto explica que valores presentes substituem o dia e campos vazios preservam o valor atual;
  - descrição informa até 120 dias e que a leitura por IA pode levar alguns minutos.
- `artifacts/api-server/src/lib/ab/ocupacao-imagem.ts`:
  - schema de extração até **120 linhas**;
  - `maxTokens` **16000** para imagem e PDF;
  - prompt com regra explícita para extrair todas as linhas do período, sem resumir/agrupar.
- `artifacts/api-server/src/routes/ab_ocupacao_imagem.ts`: confirmação aceita até **120 linhas**.
- `artifacts/api-server/src/lib/ab/ocupacao-imagem.test.ts`: testes de normalização com 90 linhas aceitas e 121 rejeitadas.
- O importador de planilha de previsões (`Importar.tsx/restaurante_importacao`) já fazia update por data/serviço; não foi alterado.
- A gravação da ocupação diária continua usando update/COALESCE: valores presentes substituem o existente; nulos preservam o valor atual. O default do endpoint para chamadas diretas permanece `sobrescrever=false`; a UI agora envia `true` por padrão.

## Validação

- `ocupacao-imagem.test.ts`: **10 testes passaram** (inclui 90 linhas aceitas e 121 rejeitadas).
- API: `tsc -p tsconfig.launch-ci.json --noEmit` exit 0; `node ./build.mjs` exit 0.
- Frontend: `vite build` exit 0.
- **Preexistentes no `main`:** `pnpm run typecheck:libs` falha em `lib/vendor-brain/.../arqdor-concept-adapter.test.ts`; o typecheck da API tem erros em módulos não relacionados; a suíte completa da API teve 28 arquivos/70 testes falhando em módulos alheios (ex.: `analyze-intelligence`, `quantitativo-cardapio`, isolamentos de leads/deals). O typecheck do frontend também tem erros preexistentes. **Nenhum erro/falha aponta os arquivos alterados**; o teste de ocupação passou dentro da suíte completa.
- O corte de 20s foi confirmado no log de produção (499 em 19.877s), no endpoint correto.

## Publicação e pendências

- **PR #4202 está em draft**; não houve merge, promoção ou publicação. Produção segue no frontend/API `main-23191495a`.
- O merge na `main` dispara os auto-deploys de API e frontend. Depois de publicar, o usuário deve fazer `Ctrl+Shift+R` para carregar o bundle novo e tentar novamente a importação.
- A extração real da imagem do usuário precisa ser revalidada após o deploy; o limite agora é 120 dias e o cliente aguarda até 180s. Se a IA ainda falhar, o próximo passo é analisar o novo log/resposta (tokens/JSON) com a imagem original.
- Se a tabela tiver mais de 120 dias, deve ser dividida em partes.
