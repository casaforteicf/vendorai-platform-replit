# AB-44 — Integridade do estoque: escopo de tenant, contagem dupla e idempotência

Atualização: 2026-12-08. **Versão 1.0.**
Branch: `feat/ab-44-integridade` (empilhada em `feat/ab-43-cotacoes`).
Estado: **implementado e validado tecnicamente**. Não homologado, não publicado.

---

## 1. Objetivo

Fechar riscos estruturais do diagnóstico AB-40 que não são feature nova e que
corrompem número ou vazam escopo:

| Risco | Situação |
|---|---|
| Rota interna roda para todos os tenants com uma chave só | **Corrigido** |
| `abEstoqueSync` soma duas fontes de saldo (contagem dupla) | **Corrigido** |
| `POST /producao/gerar` duplica ordem em clique repetido | **Corrigido** |
| Transferência sem idempotência | **Corrigido** (chave opcional) |
| FEFO não é regra de consumo (só etiqueta) | **Não tratado** — exige saldo por lote |
| Recebimento sem chave de requisição | **Não tratado** |

---

## 2. O que mudou

### 2.1 Escopo de tenant obrigatório nas rotas internas

`artifacts/api-server/src/routes/ab_estoque_preditivo.ts`

As três rotas `/internal/ab/estoque/{preditivo,sync,reprocessar-recebimentos}`
passaram a exigir `tenantIds` com **pelo menos um hotel**:

```ts
tenantIds: z.array(z.string().min(1)).min(1).max(500)   // antes: .optional()
```

Antes, omitir o campo fazia o job rodar para **todos** os tenants e criar ordem
de compra em qualquer hotel. O cron em processo (`index.ts`) continua varrendo
todos os tenants porque chama o job direto, sem passar por HTTP — a restrição
vale só para o gatilho externo, que é o que estava exposto.

### 2.2 Fim da contagem dupla no sync

`artifacts/api-server/src/jobs/abEstoqueSync.ts`

Um insumo pode existir nas duas representações: produto mapeado em
`hotel_stock_location_balances` **e** espelho em `ab_estoque_insumos`. O job
somava as duas na mesma chave e inflava o saldo.

Agora, quando o insumo já veio do produto mapeado, a linha do espelho é
**ignorada** e contada em `resumo.insumosComEspelhoIgnorado`. O espelho só
entra para insumo **sem** produto mapeado. Regra: produto mapeado é a verdade
física.

### 2.3 Geração de produção idempotente

`artifacts/api-server/src/routes/ab_producao.ts`

- `pg_advisory_xact_lock` por `(tenant, data, serviço)` serializa gerações
  concorrentes;
- antes de inserir, checa ordem existente para `(data, serviço, ficha)` e
  **reaproveita** em vez de duplicar;
- a resposta ganhou `ordensReaproveitadas` e um aviso explícito em `pendencias`.

### 2.4 Transferência com chave de idempotência

`artifacts/api-server/src/routes/ab_estoque_posicoes.ts`

`POST /ab/estoque/transferencias` aceita `idempotencyKey` (8–120 chars,
opcional). A chave é gravada em `referencia` nos dois movimentos; repetir a
mesma chave devolve a transferência existente com `idempotente: true` e
**não move saldo de novo**.

---

## 3. Arquivos alterados

```
artifacts/api-server/src/jobs/abEstoqueSync.ts          +12 (contador + regra)
artifacts/api-server/src/routes/ab_estoque_posicoes.ts  +27 (chave de transferência)
artifacts/api-server/src/routes/ab_estoque_preditivo.ts +24/-7 (escopo obrigatório)
artifacts/api-server/src/routes/ab_producao.ts          +35 (lock + dedupe)
```

Sem migration, sem mudança de schema, sem alteração no frontend.

---

## 4. Validação executada (evidência)

| Checagem | Comando | Resultado |
|---|---|---|
| Tipos da API | `tsc -p tsconfig.launch-ci.json --noEmit` | **exit 0** |
| Bundle da API | `node ./build.mjs` | **exit 0** (7,7 s) |
| Regressão dos motores | `vitest run src/lib/ab` | **150/150** em 19 arquivos |

---

## 5. O que ficou fora e por quê

### 5.1 FEFO como regra de consumo

A baixa escolhe o item de estoque com maior saldo e subtrai do local de maior
quantidade — **não consome o lote que vence primeiro**. Implementar de verdade
exige saldo por lote, e hoje:

- `hotel_stock_location_balances` (HOTEL-01) não tem lote/validade;
- `ab_estoque_movimentos` tem lote/validade, mas é razão (histórico), não saldo.

Ou seja: não existe tabela de **saldo por lote** para consumir. Fazer isso
direito é lote próprio de migration + escrita (baixa por lote + FEFO no
recebimento). Fica registrado como **AB-46** com escopo de schema.

### 5.2 Recebimento sem chave de requisição

O recebimento cria linha nova a cada POST; a idempotência de estoque
(`estoque_aplicado_em`) é por linha, não por requisição. Um retry de rede pode
criar dois recebimentos. A correção pede chave única por envio e ajuste na
tela — não entrou neste lote para não misturar com as correções de escopo.

### 5.3 Sem teste automatizado das quatro correções

As quatro são DB-bound (job com SQL, rotas com transação). A validação foi de
tipos, bundle e os 150 testes existentes dos motores. Teste de integração em
homologação está registrado como pendência comum a AB-42/43/44.

---

## 6. Situação do lote

| Estado | Situação |
|---|---|
| Planejado | sim |
| Em implementação | concluído |
| Implementado | **sim** |
| Validado tecnicamente | **sim** (tipos, bundle, 150 testes) |
| Homologado | não |
| Aprovado | não |
| Publicado | não |

- **Atenção operacional**: qualquer script manual que chame
  `/internal/ab/estoque/*` sem `tenantIds` passa a receber **422**. É
  intencional; a varredura completa continua no cron em processo.
- **Ordem de merge**: empilhado em AB-43 → AB-42 → AB-41.
