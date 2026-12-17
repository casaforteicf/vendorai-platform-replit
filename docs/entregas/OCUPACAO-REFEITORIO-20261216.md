# OCUPACAO-REFEITORIO-20261216 — Refeições do refeitório na ocupação diária

**Versão:** 2026.12.16
**Estado:** implementado e validado com testes/build aplicáveis e migration em schema temporário; PR em draft; aplicação da migration/deploy pendentes
**Branch:** `feat/ab-refeicoes-refeitorio-20261216`
**Commit de código:** `fc9fd0d235c127a4840bbf5fc94f4267b941ae36`
**Base:** `main` em `5059c1344` (Extras: conferir serviços realizados...)
**PR:** [#4217](https://github.com/casaforteicf/vendorai-platform-replit/pull/4217) (draft)
**Data de atualização:** 2026-12-16

## Objetivo e escopo autorizado

Atender ao pedido “precisamos adicionar uma opção de número de refeições refeitório”: adicionar à **ocupação diária** um campo para o número de refeições do refeitório diurno. O campo é opcional e alimenta a demanda do serviço **Refeitório** quando informado, com fallback para `funcionarios` para preservar os registros existentes.

## Implementado

- **Banco/schema:** coluna `refeicoes_refeitorio integer` em `ab_ocupacao_diaria`, com check `>= 0`; migration `lib/db/migrations/20261216_ab_ocupacao_refeicoes_refeitorio.sql`.
- **API:**
  - rota diária `GET/PUT /ab/ocupacao-diaria` aceita e retorna `refeicoesRefeitorio` (opcional para compatibilidade com frontend antigo);
  - importação por imagem: schema de extração, normalização, prompt e rota de gravação incluem o campo;
  - demanda: `entradaDemandaDoServico("refeitorio")` usa `refeicoesRefeitorio ?? funcionarios`; matriz de cardápio, planejamento mensal, briefing automático, demanda/dashboard e quantitativo passam a considerar o valor por meio dos pontos atualizados.
- **Frontend:**
  - `CAMPOS_OCUPACAO_DIARIA` e formulário diário exibem **“Refeições refeitório”** após Funcionários;
  - importador de imagem/PDF tem a coluna na revisão e envia o campo; o CSV local mantém o formato de 5 colunas e mostra a coluna vazia para preenchimento na prévia.
- **Testes:** testes de demanda (novo campo prevalece; fallback) e de normalização da imagem (preserva `refeicoesRefeitorio`).

## Migração e ordem de deploy (obrigatório)

1. Aplicar `lib/db/migrations/20261216_ab_ocupacao_refeicoes_refeitorio.sql` na base da API **antes** do deploy do backend. A API seleciona a nova coluna; sem a migration a leitura/gravação da ocupação diária falha.
2. Subir a **API** antes do frontend. O frontend novo envia o campo; o backend antigo (`.strict()`) rejeita esse payload. O backend novo aceita o frontend antigo (campo opcional).
3. Depois subir o frontend e fazer `Ctrl+Shift+R`.

A migration **não foi aplicada em produção** neste lote. Foi validada em schema temporário `refeitorio_migration_test` no banco `vendorai_prod` (criado e removido no teste): execução idempotente, coluna/constraint criadas e insert de 55 aceito.

## Validação

- `quantitativo-cardapio.test.ts`: novo teste “refeições do refeitório prevalecem sobre funcionários” **passou**; a suíte completa mantém 2 falhas preexistentes no arquivo (`grupoDoItem` e expectativa de `almoco`).
- `ocupacao-imagem.test.ts`: novo teste de preservação de `refeicoesRefeitorio` **passou**.
- API: `tsc -p tsconfig.launch-ci.json --noEmit` exit 0; `node ./build.mjs` exit 0. O typecheck completo da API mantém erros preexistentes em outros pontos (incluindo `ab_cardapio_matrizes`, `ab_planejamento_mensal` e o ramo `refeitorio_noite`); o novo campo não aparece em erro próprio.
- Frontend: `vite build` exit 0. O typecheck completo mantém erro preexistente em `Ocupacao.tsx:34` (`refeitorio_noite`/tipo `Linha`).
- Suíte completa da API: **318 arquivos, 290 passaram, 28 falharam; 70 testes falharam** — mesmo conjunto preexistente do `main`, sem falha nova atribuída ao campo.
- O PR #4202 (importação) segue aberto; o `main` já recebeu #4203 (timeout >20s) e #4204 (CSV local). Este lote é independente e baseado no `main` atual.

## Publicação e pendências

- **PR #4217 está em draft**; não houve merge, promoção ou publicação. Produção segue no API `main-f02e4f74d` e frontend `71799563e`.
- Pendente: autorização/migração/merge; aplicar a migration, subir a API e depois o frontend; validar o campo em produção.
- O campo **não é exibido no CSV local** (formato de 5 colunas); ele pode ser preenchido na prévia do importador ou importado pela imagem/PDF (a IA extrai “Refeições refeitório”).
- O `refeitorio_noite`/`tematico` continuam com o desenho anterior; o novo campo é do refeitório diurno.
