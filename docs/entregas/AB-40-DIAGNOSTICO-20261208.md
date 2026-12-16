# AB-40 — Diagnóstico de aderência do restaurante (A&B) de hotel


> **CORREÇÃO (2026-12-17, AB-57):** a afirmação de que a produção estava **vazia**
> está **ERRADA**. A contagem foi feita com o usuário da aplicação **sem**
> `set_config('app.tenant_id', …)`, e a RLS filtrou todas as linhas. Com o
> contexto do tenant, a produção do AJ tem **303 fichas, 1.811 itens de ficha,
> 121 cardápios e 15 matrizes** (desde 25/11). Ver `AB-57-CORRECAO-RLS-20261217.md`.


Atualização: 2026-12-08. **Versão 1.0.**
Estado: **diagnóstico concluído**. Nenhum código de produção foi alterado neste lote.
Referência auditada: `origin/main` @ `98179eef0`.
Autor: agente DSH (auditoria de código, três frentes paralelas + verificação manual).

---

## 1. Objetivo e escopo autorizado

Responder "o que temos e o que falta" no módulo A&B do restaurante dentro do hotel,
com evidência de arquivo e linha, e transformar o resultado em registro mestre
rastreável para os próximos lotes.

Escopo autorizado: **auditoria e documentação**. Fora de escopo: alterar código,
aplicar migration, publicar, importar dado em produção.

---

## 2. Método e limites (o que este documento não prova)

- Toda evidência foi lida em `origin/main` (`git show origin/main:<arquivo>`,
  `git grep ... origin/main`).
- A working tree do checkout (`/root/vendorai-platform-replit`) estava **219 commits
  atrás** de `origin/main` e com alterações não commitadas de outro agente; foi
  descartada como referência.
- **Não houve execução da API nem consulta ao banco de produção.** Portanto:
  frequência real de uso, volume de dados e comportamento em produção **não** foram
  verificados. Onde o documento diz "não existe", significa "não encontrado no
  código de `origin/main`".

---

## 3. Inventário do que existe

| Item | Quantidade | Fonte |
|---|---|---|
| Routers de API `ab_*` | 31 | `artifacts/api-server/src/routes/ab_*.ts` |
| Itens no menu do Restaurante | 39 em 6 grupos | `RestaurantModulesNav.tsx` |
| Telas em `pages/hotelaria/ab` | ~40 (+8 de teste +2 componentes) | diretório |
| Migrations `ab_*` | 29 | `lib/db/migrations/` |
| Motores com teste unitário | 18 arquivos, ~130 testes | `lib/ab/*.test.ts` |
| Endpoints existentes sem tela | ~10 | ver §7 |

Grupos do menu: Gestão, Planejamento, Cadastros, Suprimentos, Controle, Configurações.

---

## 4. Matriz de aderência por bloco

Legenda: ✅ real e ligado · 🟡 real com lacuna · ❌ inexistente.

| Bloco | Estado | Evidência |
|---|---|---|
| Cardápio semanal (modelo, %, quantitativo, sobra→ajuste) | ✅ | `ab_cardapio_matrizes.ts`, `quantitativo-cardapio.ts`, `sugestao-porcentagem.ts`; AB-34 publicado |
| Fichas técnicas | 🟡 dado incompleto | CRUD + importação PDF/CSV; 133 pratos/853 insumos em `docs/entregas/AB-FICHAS-20261201/` — importação manual |
| Ocupação / demanda | 🟡 fonte própria | `ab_ocupacao_diaria`, não lê `hotel_reservations` |
| Cotação | ✅ | resposta por item, comparativo, adjudicação por item, seleção → OC |
| Ordem de compra | ✅ | máquina de estados em `lib/ab/ordens-compra.ts:15` |
| Recebimento | ✅ | lote, validade, FEFO, temperatura, baixa da OC, entrada de saldo |
| Estoque | 🟡 três fontes de saldo | §5.4 |
| Produção / OP | 🟡 não consome estoque | §5.5 |
| CMV | 🟡 dois endpoints | §5.7 |
| Sobras / qualidade | ✅ | sobra por prato + parecer humano |
| Escalas / extras | ✅ | dimensionamento e convocação (registro interno) |
| Nota fiscal | ❌ | `ab_recebimentos.nota_fiscal` é texto livre |
| Conta a pagar | ❌ | `ab_despesas_restaurante` sem vencimento/status/fornecedor |
| Room charge / folio | ❌ | `hotel_folio_items.kind` = `room,extra,discount,tax` |
| PDV / bar / minibar / room service | ❌ | — |
| Eventos / banquete / grupos | ❌ | — |
| Pensão / all-inclusive | 🟡 gerencial | `ab_receita_atribuicao` (valor/pessoa-dia), sem regime na reserva |
| APPCC / segurança alimentar | 🟡 pontual | temperatura só no recebimento |

---

## 5. Quebras da corrente (prioridade P0)

Estas não são "features faltando": são elos do que já existe que não se conectam.

### 5.1 Necessidade de compra não é executável

- `lib/ab/necessidade-compra.ts:85` (`calcularNecessidadeLiquida`) **não é importado
  por nenhuma rota** — apenas pelo teste `necessidade-compra.test.ts`.
- `routes/ab_planejamento.ts:74` e `routes/ab_planejamento_mensal.ts:271` expõem
  necessidade/sugestão **somente como `GET`**. Nenhum handler cria requisição,
  cotação ou OC a partir delas.
- Consequência: o motor de compra correto existe e está testado, mas está fora do ar.

### 5.2 Motor de sugestão de OC sempre devolve vazio

- `lib/estoque-preditivo.ts:96` só sugere quando `saldoAtual < pontoPedido`.
- `ab_estoque_saldos.ponto_pedido` e `estoque_minimo` têm default 0
  (`20261103_ab_03_fundacao_ab.sql`) e **nenhuma rota os escreve**;
  `jobs/abEstoqueSync.ts:23` explicitamente os **preserva** no upsert.
- Consequência: `POST /ab/ordens-compra/gerar` (`routes/ab_ordens_compra.ts:127`)
  retorna lista vazia em operação normal. OC só nasce manual.

### 5.3 Histórico de consumo nunca é gravado

- `ab_historico_consumo` (DDL em `20261103_ab_03_fundacao_ab.sql:183`) é **lido**
  em `jobs/abEstoquePreditivo.ts:128-140` e **não tem nenhum INSERT** no backend.
- Consequência: consumo médio é sempre 0; a sugestão preditiva, mesmo com ponto de
  pedido configurado, calcula sobre base vazia.

### 5.4 Três fontes de saldo e contagem dupla

- Recebimento grava em `hotel_stock_location_balances` (`lib/ab/entrada-estoque.ts:147`)
  **ou** em `ab_estoque_insumos` (`:227`), conforme o caminho.
- A baixa por requisição lê **apenas** `hotel_stock_location_balances`
  (`lib/ab/saida-estoque.ts:180-255`) e recusa insumo sem produto mapeado (`:196`).
- `jobs/abEstoqueSync.ts` soma as linhas de `hotel_stock_location_balances` e, em
  seguida, soma `ab_estoque_insumos` **no mesmo mapa** → insumo presente nos dois
  caminhos conta duas vezes.
- `ab_estoque_saldos` é o terceiro saldo (consolidado de leitura) e só é atualizado
  pelo sync, que roda apenas com `AB_PREDICTIVE_CRON=1`.

### 5.5 Ordem de produção não baixa estoque

- `routes/ab_producao.ts` não importa `entrada-estoque`/`saida-estoque` e não grava
  `ab_estoque_movimentos`. Consumo real só existe via requisição
  (`routes/ab_requisicoes.ts:144`).

---

## 6. Lacunas de segunda ordem (P1)

| # | Achado | Evidência |
|---|---|---|
| 6.1 | FEFO é etiqueta, não regra de consumo: a baixa escolhe por maior saldo, sem lote/validade | `lib/ab/fefo.ts`; `lib/ab/saida-estoque.ts:226` |
| 6.2 | CMV em dois endpoints com fontes diferentes | `ab_financeiro.ts:311` (insumos/inventário) × `ab_dashboard_cmv.ts:73` (saldos/avaliações) |
| 6.3 | CMV ignora recebimento legado (`produtoCatalogoId`) | `ab_financeiro.ts:128-160` |
| 6.4 | Telas com mock silencioso | `Recebimento.tsx` (`INSUMOS_MOCK` + `.catch(() => {})`), `Sobras.tsx:45`, `MapeamentoInsumos.tsx:45,233`, `DashboardCMV.tsx:93` |
| 6.5 | Rotas internas sem escopo de tenant | `ab_estoque_preditivo.ts:41,71,101` (`requireInternalKey` apenas) |
| 6.6 | Idempotência: transferência com UUID por request, `POST /producao/gerar` sem dedupe data+serviço, recebimento sem chave | `ab_estoque_posicoes.ts:388`; `ab_producao.ts:599` |
| 6.7 | Duas estruturas de modelo de cardápio | `ab_cardapio_modelos` × `ab_cardapio_matrizes` |
| 6.8 | Segundo motor de previsão de refeições, sem referência a `ab_*` | `hotel_meals.ts` / `hotel_recipe_cards` (HOTEL-03) |
| 6.9 | A&B mantém ocupação própria em vez de ler a reserva | `ab_ocupacao_diaria` × `hotel_reservations` |
| 6.10 | Comunicação ao fornecedor: colunas `comunicacao_*` sem nenhum código que as use | `202612071900_ab_ordens_compra_comunicacao.sql` |
| 6.11 | Aprovação de OC de nível único (`aprovadaPor`), sem alçada por valor | `ab_ordens_compra.ts:305` |

---

## 7. Ausências de domínio (P2)

Código novo, não ligação:

1. **NF-e/XML**: `ab_recebimentos.nota_fiscal` é texto livre; sem conferência de preço da nota contra a OC.
2. **Conta a pagar**: `ab_despesas_restaurante` sem fornecedor, vencimento, status ou vínculo com OC/recebimento.
3. **Room charge / folio**: `hotel_folio_items.kind CHECK (kind IN ('room','extra','discount','tax'))` (`540_hotel_06_folio_checkout.sql:61`); nenhuma referência a `hotel_folio*` em arquivos `ab_*`.
4. **PDV / bar / piscina / room service / minibar**: inexistente.
5. **Eventos / banquete / grupos**: sem entidade; "evento" é rótulo de serviço.
6. **APPCC**: só temperatura pontual no recebimento; sem checklist e sem registro contínuo.
7. **Engenharia de menu** (popularidade × margem): não existe.
8. **Alergênicos persistidos**: aparecem na importação de PDF, sem coluna na ficha.
9. **Cadastro de fornecedor**: sem tela; só leitura.

Endpoints existentes sem tela: reservas de estoque (`GET/POST/DELETE /estoque/reservas`),
`GET|POST /producao/ordens`, `POST /producao/ordens/reprogramar`,
`GET /cotacoes/:id/comparativo`, `POST /cotacoes/:id/adjudicar-itens`,
`PATCH /equipamentos`, `PATCH /extras`, `PATCH /receita-atribuicao`,
`GET /configuracoes/parametros/:chave/historico`, `GET /qualidade/resumo`.
Órfãs de navegação: `Calendario.tsx` e `DashboardCMV.tsx`.

---

## 8. Divergências de registro (bloqueio de conclusão)

1. **Fichas em produção**: AB-29 (01/12) registra **313 fichas** no tenant; AB-34 §9
   (07/12) afirma que a produção está **"vazia: 0 matrizes, 0 fichas, 0 ocupação"**.
   Os dois não podem estar corretos. Resolver com consulta ao banco de produção.
2. **Migration não versionada**: `lib/db/migrations/20261206_ab_refeitorio_turnos_tematico.sql`
   existe como *untracked* na working tree e **não existe em `origin/main`**. É a
   peça do pendente "refeitório diurno/noturno em serviço único" (AB-23, AB-29).
   Risco de perda de trabalho não commitado; não foi tocada por este lote (pertence a
   outro fluxo ativo).

---

## 9. Impacto e dependências

- Toda a cadeia de compra depende de 5.1–5.4. Sem isso, "comprar o que o cardápio
  pede" continua manual, e o CMV (6.2) continua sem base confiável.
- Room charge (7.3) e conta a pagar (7.2) dependem de decisão de produto: A&B
  fatura no hóspede ou é centro de custo rateado?
- 6.7 e 6.8 exigem decisão de produto (consolidação), não apenas código.

---

## 10. Plano proposto (lotes seguintes)

| Lote | Escopo | Critério de aceite |
|---|---|---|
| AB-41 | Corrigir a corrente de compra: escrever `ponto_pedido`/`estoque_minimo`, gravar `ab_historico_consumo`, ligar `calcularNecessidadeLiquida` às rotas, eliminar double count do sync | OC gerada a partir de cardápio+previsão com número não vazio; teste de saldo sem dupla contagem; `vitest src/lib/ab` verde |
| AB-42 | FEFO operacional na saída (lote/validade) | Baixa consome primeiro o lote que vence primeiro; teste com lote vencido/bloqueado |
| AB-43 | Remover mocks de tela (Recebimento, Sobras, Mapeamento, DashboardCMV) | Nenhum `.catch(() => {})` em carga de catálogo; estado de erro visível |
| AB-44 | CMV único | Um endpoint, uma fonte; transferência neutra; teste de reconciliação |
| AB-45 | Importar dado real (fichas, ocupação, saldo inicial) | Contagem conferida no banco antes/depois, com evidência |
| AB-46 | Fechar escopo de hotel: room charge no folio e conta a pagar | Decisão de produto registrada + fluxo ponta a ponta validado |

---

## 11. Situação do lote (estados)

| Estado | Situação |
|---|---|
| Planejado | sim |
| Em implementação | não se aplica (lote documental) |
| Implementado | não se aplica |
| Validado tecnicamente | não se aplica (nenhum código alterado) |
| Homologado | não |
| Aprovado | não |
| Publicado | não |

- **Branch**: nenhuma alteração de código; este documento é a única mudança.
- **Commits/PR**: ver rodapé do arquivo após o commit.
- **Testes/build**: não executados; não houve alteração de código.
- **Bloqueios reais**: §8 (divergência de contagem de fichas e migration não versionada).
- **Responsável pelo próximo passo**: decisão do dono do produto sobre §9 e autorização
  do AB-41.
- **Dependências**: nenhuma migration nova; o AB-41 toca tabelas existentes.

---

## 12. Evidência (comandos executados)

```
git ls-tree --name-only origin/main artifacts/api-server/src/routes/ | grep ab_     # 31
git ls-tree --name-only origin/main lib/db/migrations/ | grep -E 'ab_'             # 29
git grep -n "calcularNecessidadeLiquida" origin/main                               # só lib + teste
git grep -n "ponto_pedido|estoqueMinimo" origin/main                               # nenhum escritor
git grep -n -i "historico_consumo" origin/main                                     # só SELECT no job
git show origin/main:artifacts/api-server/src/jobs/abEstoqueSync.ts                # soma dupla
git show origin/main:lib/db/migrations/540_hotel_06_folio_checkout.sql             # kind CHECK
git show origin/main:artifacts/frontend/src/pages/hotelaria/ab/Recebimento.tsx     # INSUMOS_MOCK
```

---

## 13. Rodapé de rastreabilidade

- **Branch**: `docs/ab-40-diagnostico-20261208`, criada de `origin/main` @ `98179eef0`.
- **Commits**: `8704fb5ae` — cria este documento (única alteração do lote).
- **Arquivos alterados**: `docs/entregas/AB-40-DIAGNOSTICO-20261208.md` (novo).
- **Sem alteração de código, migration, schema ou configuração.**
- **Sem deploy, sem publicação, sem tocar produção.**
