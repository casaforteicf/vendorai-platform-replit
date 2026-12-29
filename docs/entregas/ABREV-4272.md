# ABREV-4272 v1 • 29/12/2026

Seleção em lote de datas e grupos, preservação da origem e leitura de percentuais explícitos no importador diário existente. Sem mudanças de esquema ou gravação automática. #4257 segue parcial.

Branch fix/ab-4257-revisao-em-lote, PR https://github.com/casaforteicf/vendorai-platform-replit/pull/4272, código até b2242dbd7b58be7620e192c1c699d885c12d8e2d.

- artifacts/frontend/src/pages/hotelaria/ab/AgendaCardapios.test.tsx
- artifacts/frontend/src/pages/hotelaria/ab/ImportarCardapiosDia.tsx
- artifacts/frontend/src/pages/hotelaria/ab/importacao-dia.test.ts
- artifacts/frontend/src/pages/hotelaria/ab/importacao-dia.ts

Testes locais aprovados em cópia isolada com dependências disponíveis e arquivos modificados conferidos contra a base remota. 134 testes em 23 arquivos com vitest run src/pages/hotelaria/ab/. git diff --check sem erros.

Build integral, typecheck, revisão, homologação na Contabo, aprovação, integração e publicação ainda sem evidência. Operador de release deve verificar o SHA da PR antes da promoção. Sem par AGENT/LOT atribuído para request_test.
