# AB-18 — Conclusão operacional do Restaurante Inteligente (A&B)

> **Atualização AB-19 (2026-11-29):** a primeira matriz semanal de cardápio foi
> recebida e importada com parser, persistência e vínculo de fichas. O dashboard
> passou a apurar receita atribuída, resultado, margem, extras, compras previstas,
> custo do desperdício e necessidade de equipe. Ver
> `docs/entregas/AB-19-MATRIZ-SEMANAL-20261129.md`. A segunda matriz e as 37
> fichas originais continuam pendentes de documento.

Atualização: 2026-11-28. Branch: `ab/conclusao-restaurante-20261128` (PR #3829, draft).
Base: `main` @ `0b880c20a` + merge de `ab-ux/restaurant-dashboard-20261128`.
Commits principais: `64a9923c7`, `3c9b3b46d`, `4a034a39e`, `8426fce6a`, `baf81ddc7`, `0628a188b`.
Estado global: **implementado e validado tecnicamente em ambiente isolado (clone de schema)**.
**Não homologado em produção e não publicado** — depende de autorização (item 25 da missão).

## 1. Escopo reconciliado

A PR #3820 já estava mergeada na main (squash `b4042720b`). A branch
`ab-ux/restaurant-dashboard-20261128` tinha 37 commits posteriores (ocupação
diária, equivalentes de produção, correções de previsão e compra) que **não**
estavam na main. Este lote:

- criou branch a partir da main atual;
- mergeou a branch de desenvolvimento, resolvendo o conflito de `Ocupacao.tsx`
  pela versão mais recente (persiste equivalência e bloqueia escrita após erro);
- manteve tudo o que já existia (AB-01 a AB-17) e estendeu sem duplicar
  estruturas.

## 2. Lotes executados

| Lote | Situação | Evidência |
|---|---|---|
| 01 Auditoria/reconciliação | Implementado | merge `35937e3b4`; esbuild do backend exit 0 |
| 02 UX e dashboard | Implementado e validado no build | menu em 6 grupos; dashboard real (`01-dashboard.json`: 112 hóspedes, 100 equivalentes) |
| 03 Ocupação e importação | Implementado (importação de imagem já existente; OCR depende do serviço de IA oficial) | demanda calculada e confirmada por API |
| 04 Receitas e cardápios | Parcial — identificação das 37 fichas cadastrada; documentos originais ausentes no repositório | `10b-catalogo.json`: 37 cadastradas, 1 validada (arroz) |
| 05 Motor de produção | Implementado e testado | ordem do arroz: 100 porções, 3 lotes, 15.000 g |
| 06 Estoques | Implementado e testado | transferência 100/20 → 85/35 kg com valor consolidado preservado |
| 07 Compras | Reutiliza motores existentes + necessidade líquida nova | testes unitários de necessidade líquida/embalagem |
| 08 Equipamentos e produção | Implementado e testado | conflito de forno retorna 409; cronograma e capacidade por janela |
| 09 Escalas | Implementado e testado | dimensionamento por função: 112 refeições → 1 cozinheiro, custo R$ 240 |
| 10 Sobras e qualidade | Implementado | parecer sanitário humano; sobra aprovada com destino e condição |
| 11 CMV e lucratividade | Implementado e testado | CMV 1.000 + 500 − 700 = **800** |
| 12 Vendi | Implementado (ferramentas `restaurant.*` no registry existente) | `/ab/recomendacoes` e tools no `vendi-tool-registry` |
| 13 Testes/publicação | Testes executados; publicação NÃO autorizada | 70 testes backend + 40 frontend + build |

## 3. Banco e migrations

Migration nova: `lib/db/migrations/20261201_ab_conclusao_operacional.sql`.

- Idempotente (aplicada 2× sem erro em banco clone).
- Guardada por `to_regclass` nas alterações de tabelas A&B pré-existentes
  (homologação pode estar sem o módulo migrado).
- 20 tabelas novas com RLS por `app.tenant_id` e grants condicionais ao role
  `vendorai_app_login`.
- Espelho Drizzle: `lib/db/src/schema/operations_ab_conclusao.ts` + colunas
  novas em `operations_ab.ts`.

Validação executada em clone `schema-only` do banco de produção
(`vendorai_migration_prepare`), com aplicação de `20261128`, `20261129`,
`20261130` e `20261201` na ordem do runner. Resultado: `APPLY1=0`, `APPLY2=0`,
20/20 tabelas novas com RLS, 7/7 colunas novas em `ab_fichas_tecnicas`.

### Fonte de verdade do estoque (auditoria da duplicidade)

- Produto de catálogo: `hotel_stock_location_balances` + `hotel_stock_transfer_ledger` (HOTEL-01).
- Insumo de A&B: `ab_estoque_insumos`, com razão novo em `ab_estoque_movimentos`.
- `ab_estoque_saldos` permanece **espelho consolidado de leitura** (escritor único: job de sincronização).
- Nenhuma rotina nova escreve nas duas representações; transferência de insumo
  tem duas pontas no razão e não altera o consolidado.

## 4. APIs novas

- `GET/POST /ab/configuracoes...`: parâmetros com histórico, centros de custo,
  receita atribuída por pensionamento, disponibilidade do módulo.
- `GET /ab/demanda`, `POST /ab/demanda/confirmar`: demanda por serviço, com
  equivalência infantil, adesão e margem; nunca sobrescreve sem revisão.
- `GET /ab/producao/ordens|cronograma`, `POST /ab/producao/ordens|gerar`,
  `PATCH .../status`, `POST .../reprogramar`: ordens, lotes, conflitos,
  programação retroativa e versionamento.
- `GET/POST /ab/estoque/posicoes|saldos|movimentos|transferencias|reservas|inventarios|avaliacoes`.
- `GET /ab/financeiro/cmv|projetado|despesas`, `POST /ab/financeiro/despesas`.
- `GET /ab/alertas`, `POST /ab/alertas/recalcular`, `PATCH /ab/alertas/:id`.
- `GET /ab/dashboard`, `GET /ab/recomendacoes`.
- `GET /ab/catalogo/receitas`, `POST /ab/catalogo/receitas/importar`,
  `POST /ab/fichas-tecnicas/:id/escala|validar`.
- `GET/POST/PATCH /ab/equipamentos`, `POST /ab/fichas-tecnicas/:id/equipamentos`.
- `GET/POST/PATCH /ab/extras`, `GET/POST /ab/extras/convocacoes`,
  `GET/PUT /ab/produtividade`, `GET /ab/equipe/dimensionamento`.
- `GET/PATCH /ab/qualidade/sobras...`.

## 5. Testes executados

### Unitários (backend, `vitest`)

`npx vitest run src/lib/ab` → **10 arquivos, 70 testes, todos passando**.
`npx vitest run src/lib/restaurante-importacao.test.ts` → **20 testes, todos passando**
(inclui as oito datas de referência, zero confirmado, desconhecido e duplicidade).

Cobrem, entre outros:

- equivalência infantil: 177 adultos + 32 crianças a 50% = 193 equivalentes, 209 pessoas preservadas;
- arroz 50 → 150 porções: 6.000 g, 9.000 ml, 60 g, 300 ml; 3 lotes com capacidade 50;
- rateio de 60 kg de proteína em 30/25/20/15/10% sem multiplicar por prato;
- programação retroativa com marinada na véspera e conflito de equipamento;
- CMV 1.000 + 500 − 700 = 800 e neutralidade da transferência;
- FEFO, lote vencido/bloqueado fora da disponibilidade, reserva concorrente;
- necessidade líquida com embalagem, transferência e pedido em aberto;
- produtividade por função e custo de extra por tipo de dia;
- alertas com origem/gravidade/responsável/prazo.

### Componentes (frontend, `vitest`)

Testes A&B existentes: **6 arquivos, 40 testes, todos passando**.

### Build

- Backend `node build.mjs`: exit 0.
- Backend `tsc -p tsconfig.launch-ci.json`: 657 erros **pré-existentes** em
  arquivos não tocados por este lote (interseção com o diff = vazia; causa:
  duplicidade de instalação de `drizzle-orm` no `node_modules`). Nenhum erro em
  arquivo A&B.
- Frontend `vite build`: exit 0 (1m20s).
- Frontend `tsc`: erros pré-existentes no repositório; único erro novo (comparação
  impossível em `Qualidade.tsx`) corrigido.

### Runtime (API real contra clone de schema, porta 5055)

Executado com JWT de hotel de teste e dados de referência da missão:

| Verificação | Resultado |
|---|---|
| Dashboard do dia 28/11 | 88 adultos + 24 crianças = **112 hóspedes**; **100 equivalentes**; almoço **112 atendimentos**; demais serviços “adesão não parametrizada” |
| Confirmação de demanda | 1 gravada, 0 preservada, 0 sem dados |
| Geração de produção | ordem do Arroz Branco: 100 porções, **15.000 g**, **3 lotes** (capacidade 40), início 10:30 para serviço 12:00 |
| Conflito de equipamento | HTTP **409** com o intervalo ocupado |
| Transferência 15 kg | almoxarifado 100 → **85 kg**; cozinha 20 → **35 kg**; valor consolidado **1.080 → 1.080** |
| CMV real | **R$ 800** (1.000 + 500 − 700), CMV% 8,93% sobre receita atribuída de R$ 8.960 |
| Reserva | 10.000 g aceita; excesso recusado com **409** e saldo/reserva na mensagem |
| Inventário cego | saldo do sistema oculto; contagem gera divergência; aprovação gera ajuste e snapshot |
| Qualidade | parecer aprovado com destino “refeitório” e condição sanitária registrada |
| Idempotência | segundo POST com mesma chave **não duplica** o movimento |
| Alertas | 21 detectados; exemplo: “Estoque abaixo do mínimo: Arroz” (alto) |
| Recomendações | derivadas dos alertas + fichas pendentes + insumo sem preço |
| Catálogo 37 | 37 cadastradas, 36 pendentes, 1 validada (arroz) e apta para compra |
| Configuração | equivalência alterada para 40%, histórico com valor novo |
| Dimensionamento | 112 refeições → 1 cozinheiro necessário, 1 disponível, custo R$ 240 |
| Isolamento cross-tenant | HTTP **403** `TENANT_SCOPE_MISMATCH` |
| Importação de ocupação (CSV de referência) | preview com **8 itens**, soma **753**, `03/12 = 0` preservado, **0 avisos**; confirmação **7 criados + 1 atualizado** |
| Importação com ocupação vazia | linha ignorada com aviso — **não vira zero** |
| Importação com data/serviço duplicado | aviso explícito, primeira linha preservada (sem sobrescrita silenciosa) |

## 6. Pendências reais

1. **Documentos originais das 37 receitas e das 2 matrizes de cardápio não
   estão no repositório nem nos anexos disponíveis.** Foram cadastrados apenas
   código/nome/categoria (04–40), com status `pendente`. Ingredientes,
   gramaturas, rendimento e preços só entram pela importação do documento
   original e validação do responsável técnico. Nenhum valor foi inventado.
2. **Matrizes de cardápio**: modelo/posições existem, mas as duas matrizes
   semanais completas dependem dos documentos originais.
3. **OCR de imagem (JPG/PNG/WEBP)**: a central de importação atual cobre
   CSV/TXT/JSON/PDF/DOCX; imagem depende do serviço de IA oficial já existente
   e de validação humana. Não foi criado agente novo.
4. **Homologação visual em navegador** e validação em produção: não executadas
   (exigem autorização de publicação).
5. **Dados operacionais do hotel**: inventário real de equipamentos,
   produtividade por função, valores de pensão, horários dos serviços,
   percentuais de rateio do buffet e metodologia de receita atribuída.
6. **Produção/CMV histórico**: só existe CMV real a partir de snapshots de
   avaliação de estoque; períodos anteriores ficam “não apurado”.
7. **Permissões por perfil**: os perfis operacionais usam o mecanismo existente;
   a granularidade fina (ex.: nutricionista só aprova qualidade) ainda depende
   de configuração de `userFunction`/`permissions` no módulo de administração.

## 6.1 Situação de publicação

- Produção segue na imagem `vendorai-api:main-0b880c20a` (main, sem este lote).
- O merge deste PR dispara **auto-deploy de backend e frontend** na Contabo. Por
  isso o merge **não foi feito**: aguarda autorização explícita do responsável.
- Nenhuma migration deste lote foi aplicada no banco de produção. A validação
  ocorreu em banco clone descartável, removido ao final.

## 7. Riscos e plano de reversão

- Migration é aditiva/idempotente; rollback seguro = aplicar código anterior
  (as tabelas novas ficam inertes). Não há `DROP`/`ALTER` destrutivo.
- Boot da API aplica migrations pendentes. Antes de publicar: backup do banco e
  conferência de `vendorai_schema_migrations`.
- Deploy automático da main está ativo; **não fazer merge sem autorização**
  (o merge publica backend e frontend).
- Reversão de frontend: trocar o symlink `current` para o release anterior.
- Reversão de backend: `DEPLOY_IMAGE=<imagem-anterior> bash /opt/vendorai/deploy-backend.sh`.

## 8. Arquivos principais

Backend:

- `artifacts/api-server/src/lib/ab/{demanda,escala-receita,rateio-buffet,cronograma,cmv,estoque,necessidade-compra,equipe,alertas,parametros}.ts` + testes
- `artifacts/api-server/src/routes/{ab_configuracoes,ab_demanda,ab_financeiro,ab_producao,ab_estoque_posicoes,ab_alertas,ab_dashboard,ab_catalogo_receitas,ab_extras,ab_qualidade}.ts`
- `artifacts/api-server/src/services/restaurant-intelligence.ts` e tools `restaurant.*` em `vendi-tool-registry.ts`

Banco:

- `lib/db/migrations/20261201_ab_conclusao_operacional.sql`
- `lib/db/src/schema/operations_ab_conclusao.ts`, `operations_ab.ts`

Frontend:

- `artifacts/frontend/src/pages/hotelaria/RestaurantDashboard.tsx`, `RestaurantModulesNav.tsx`
- `artifacts/frontend/src/pages/hotelaria/ab/{Alertas,Recomendacoes,Demanda,Producao,Equipamentos,Estoque,Transferencias,Inventarios,Consumo,Desperdicios,Qualidade,Financeiro,Configuracoes,CatalogoReceitas,Escalas,Permissoes}.tsx`
- `artifacts/frontend/src/components/ab/AbPage.tsx`, `lib/ab/http.ts`, `AppLegacy.tsx`
