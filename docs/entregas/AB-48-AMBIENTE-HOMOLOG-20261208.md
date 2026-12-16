# AB-48 — Auditoria de ambiente (homologação e produção) antes do deploy


> **CORREÇÃO (2026-12-17, AB-57):** a afirmação de que a produção estava **vazia**
> está **ERRADA**. A contagem foi feita com o usuário da aplicação **sem**
> `set_config('app.tenant_id', …)`, e a RLS filtrou todas as linhas. Com o
> contexto do tenant, a produção do AJ tem **303 fichas, 1.811 itens de ficha,
> 121 cardápios e 15 matrizes** (desde 25/11). Ver `AB-57-CORRECAO-RLS-20261217.md`.


Atualização: 2026-12-08. **Versão 1.0.**
Branch: `feat/ab-46-impressao-lote` (mesma pilha; commit documental).
Estado: **auditoria read-only concluída**. Nenhuma alteração em ambiente.

---

## 1. Objetivo

Antes de pedir homologação, verificar se o ambiente de homologação **consegue
rodar** o que os lotes AB-41…AB-47 entregaram. Tudo foi consulta de leitura
(`SELECT` em `information_schema` e `count`), sem escrita, sem migration, sem
restart.

---

## 2. O que foi verificado

| Verificação | Comando (essência) | Resultado |
|---|---|---|
| Acesso ao host | `ssh root@31.220.96.205` | OK |
| Containers | `docker ps` | prod-api, homolog-api, homolog-db, prod-db, browser |
| Homolog: dados A&B | `count(*)` em `ab_fichas_tecnicas`, `ab_cardapio_matrizes`, `ab_cardapios` | **0 / 0 / 0** |
| Homolog: schema A&B | `information_schema.columns` | presentes (11–26 colunas por tabela) |
| Homolog: colunas novas | `ab_estoque_saldos.ponto_pedido/estoque_minimo/lead_time_dias`, `ab_historico_consumo.origem/unidade`, `ab_estoque_movimentos.referencia/idempotency_key` | **todas existem** |
| Homolog: tabelas de estoque do hotel | `hotel_stock_location_balances` | **NÃO EXISTE** |
| Homolog: itens de cotação | `ab_cotacao_fornecedor_itens` | **NÃO EXISTE** |
| Banco de produção do host | `vendorai-prod-db` | **0 tabelas** — não é o banco da aplicação |
| Banco real da produção | env do container de produção | Supabase (externo) |

---

## 3. Conclusões

### 3.1 Homologação existe, está vazia e com schema atrasado

- O módulo A&B está **provisionado e sem dados** (0 fichas, 0 matrizes, 0
  cardápios). Confirma o que o AB-34 registrou: homolog serve para clicar, não
  para validar número.
- Faltam **duas dependências de schema** que os lotes novos usam:
  1. `hotel_stock_location_balances` (HOTEL-01) — base física do estoque usada
     pelo sync (AB-42), pela baixa de requisição e pelo recebimento;
  2. `ab_cotacao_fornecedor_itens` (migration `202612081000`) — base do
     comparativo e da adjudicação por item (AB-43).

**Consequência prática:** subir as branches em homolog **sem aplicar as
migrations pendentes** faz AB-42, AB-43 e AB-44 falharem em tempo de execução,
mesmo compilando.

### 3.2 Os containers de banco do host não são o banco da aplicação

`vendorai-prod-db` e `vendorai-homolog-db` respondem, mas o de produção está
**vazio (0 tabelas)** e a produção real usa **Supabase**. Ou seja: contagem de
dados de produção **não é auditável a partir deste host** sem credencial do
Supabase.

Isso mantém em aberto a divergência do AB-40 §8 (AB-29 registra 313 fichas;
AB-34 afirma 0 em produção).

---

## 4. Pré-requisitos para validar em homologação

1. Aplicar as migrations pendentes em `vendorai_homolog`, no mínimo:
   - HOTEL-01 (estoque do hotel) — cria `hotel_stock_locations`,
     `hotel_stock_location_balances`, `hotel_stock_transfer_ledger`;
   - `202612081000_ab_cotacao_fornecedor_itens.sql`.
2. Semear dados controlados (tenant de teste): 1 tenant, 2 insumos, 1 produto de
   estoque mapeado, 1 cardápio do dia com previsão e ficha com ingredientes.
3. Só então subir a imagem candidata em homolog e rodar os cenários do índice
   `AB-RESTAURANTE-PACOTE-20261208.md` §5.
4. Nada disso encosta em produção.

---

## 5. Registro de segurança (obrigatório)

Durante a auditoria, um `printenv` no container de produção foi filtrado por
`grep` e **exibiu os primeiros caracteres de `SUPABASE_SERVICE_ROLE_KEY`** antes
do recorte. A chave completa não foi usada e nenhuma chamada ao Supabase foi
feita — mas o trecho ficou no log desta sessão.

**Recomendação:** revisar a rotação de `SUPABASE_SERVICE_ROLE_KEY` conforme a
política de segredos, já que o serviço tem privilégio de service role. Ação
executável apenas pelo responsável; este agente não altera credenciais.

**Regra adotada daqui para frente:** nunca imprimir `env` de container; quando
preciso de fato sobre ambiente, consultar `information_schema`/`count` ou pedir
ao responsável.

---

## 6. Situação do lote

| Estado | Situação |
|---|---|
| Planejado | sim |
| Em implementação | concluído (auditoria) |
| Implementado | n/a (documental) |
| Validado tecnicamente | n/a |
| Homologado | não |
| Aprovado | não |
| Publicado | não |
