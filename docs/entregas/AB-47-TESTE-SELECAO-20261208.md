# AB-47 — Teste da regra de seleção por ocorrência (extração da função pura)

Atualização: 2026-12-08. **Versão 1.0.**
Branch: `feat/ab-46-impressao-lote` (mesma branch do AB-46; o commit deste lote
é `d2b74d121`). Mantida na mesma branch para não reescrever histórico já
publicado.
Estado: **implementado e validado tecnicamente**. Não homologado, não publicado.

---

## 1. Objetivo

O lote AB-45 entregou a seleção por ocorrência (data + serviço) — a regra que
decide **o que entra na compra**. Ela não tinha teste: dependia de banco e a
validação ficou em "compila". Este lote separa a regra do banco e a cobre.

---

## 2. O que mudou

### 2.1 Cálculo puro separado do carregamento

`artifacts/api-server/src/lib/ab/necessidade-cardapio.ts`

- `calcularNecessidadeDoPeriodo(tx, tenantId, opcoes)` continua sendo a porta de
  entrada (carrega e delega);
- novo `calcularNecessidadesDe(dados, opcoes)` — **função pura**, recebe as
  linhas já carregadas (`DadosNecessidade`) e devolve `{ dias, necessidades, avisos }`;
- nenhuma regra mudou: o corpo do cálculo foi movido, não reescrito.

Ganho: a regra de seleção passa a ser testável sem Postgres.

### 2.2 Teste novo

`artifacts/api-server/src/lib/ab/necessidade-cardapio.test.ts` — 7 testes:

| Teste | Garante |
|---|---|
| seleção por ocorrência | ceia 24/12 + almoço 25/12 **sem** café da manhã: o pão não aparece |
| agregação | mesmo insumo em duas ocorrências soma (19.200 + 28.800 = 48.000 g) |
| estoque | `comprar = necessário − disponível`, nunca negativo |
| sem seleção | todos os cardápios do intervalo entram (comportamento legado) |
| seleção sem cardápio | aviso explícito, lista vazia, nenhum número inventado |
| cardápio sem previsão / item sem ficha | viram aviso, não viram zero |
| item sem porção por hóspede | vira aviso |

---

## 3. Tentativa de teste de integração (registrada como bloqueio de ambiente)

Tentei montar um Postgres descartável para exercitar as rotas de AB-42/44/45:

1. container `postgres:16-alpine` em `127.0.0.1:55432` — **subiu**;
2. `drizzle-kit push --force` — falha em `relation "tenant_public_code_seq" does not exist`;
3. `drizzle-kit migrate` (baseline `lib/db/drizzle`) — encerra com exit 1 sem criar tabela;
4. `pnpm migrate` (`src/migrate.ts up`) — falha em `relation "tenants" does not exist`.

Conclusão: o conjunto de migrations **não inicializa banco vazio** — ele assume
um baseline que não está versionado no repositório (provavelmente o schema de
produção). Portanto teste de integração exige o banco de **homologação** real,
não um container limpo. O container foi removido.

---

## 4. Validação executada (evidência)

| Checagem | Comando | Resultado |
|---|---|---|
| Tipos da API | `tsc -p tsconfig.launch-ci.json --noEmit` | **exit 0** |
| Bundle da API | `node ./build.mjs` | **exit 0** |
| Suíte dos motores | `vitest run src/lib/ab` | **157/157** em 20 arquivos (antes 150) |

Os 7 testes novos rodam sem banco e cobrem exatamente a regra que o fluxo do
briefing usa.

---

## 5. Pendências

- Teste de integração HTTP das rotas de AB-42/44/45 continua dependendo de
  homologação (ver §3).
- `calcularNecessidadesDe` não cobre arredondamento de unidade diferente de
  g/ml/un — o CHECK do banco já impede, e não é caminho do fluxo.

---

## 6. Situação do lote

| Estado | Situação |
|---|---|
| Planejado | sim |
| Em implementação | concluído |
| Implementado | **sim** |
| Validado tecnicamente | **sim** (tipos, bundle, 157 testes) |
| Homologado | não |
| Aprovado | não |
| Publicado | não |
