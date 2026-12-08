# AB-41 — Operacionalizar o Restaurante: entrada das telas órfãs, fim do dado falso e duplicata removida

Atualização: 2026-12-08. **Versão 1.0.**
Branch: `feat/ab-41-operacional` (criada de `origin/main` @ `ff4b65392`).
Estado: **implementado e validado tecnicamente em worktree isolado**. Não homologado, não publicado.

---

## 1. Objetivo e escopo autorizado

Executar a primeira fatia do pedido "deixar o Restaurante funcional", alinhada ao
diagnóstico AB-40 e ao Briefing Executivo:

1. dar entrada às telas que funcionam e ninguém alcança;
2. retirar a tela duplicada;
3. eliminar dado falso das telas que decidem com mock.

Fora desta fatia (registrado no §6): a corrente de compra (motor preditivo),
Cotações (resposta/comparativo/adjudicação), FEFO na saída e o fluxo
calendário → revisão de compras do briefing.

---

## 2. O que mudou

### 2.1 Telas órfãs agora têm entrada no menu

`artifacts/frontend/src/pages/hotelaria/RestaurantModulesNav.tsx`

| Tela | Antes | Agora |
|---|---|---|
| `Calendario.tsx` | só por URL digitada | **"Operação do dia"**, primeiro item de Gestão |
| `Briffing.tsx` | só por URL digitada | **"Briefing do dia"**, em Planejamento (alias `/hotelaria/ab/briffing`) |
| `AbEquipe.tsx` | só por link dentro de Cargos | **"Equipe"**, em Configurações (alias `/hotelaria/ab/equipe`) |

Isso resolve o achado mais grave do AB-40: as **três telas capazes de criar cotação**
(`Calendario`, `Briffing`, `AbPlanejamento`) estavam todas fora do menu.

### 2.2 Duplicata removida

- **CMV**: `DashboardCMV.tsx` (rota `/hotelaria/ab/cmv`, endpoint `/dashboard/cmv`,
  receita digitada à mão) foi **removida**. A rota agora redireciona para
  `/hotelaria/restaurante/cmv` (`AbFinanceiro`, endpoint `/financeiro/cmv`).
  Removido também o teste da tela excluída.
- **Entrada de menu duplicada**: "Horários e regras" saiu do menu — era o **mesmo
  componente** `AbConfiguracoes` com filtro de grupos, já coberto por "Parâmetros e
  metas" e "Serviços e horários". A rota continua existindo.

### 2.3 Dado falso eliminado

| Tela | Antes | Agora |
|---|---|---|
| `Recebimento.tsx` | `INSUMOS_MOCK` + `.catch(() => {})` silencioso | catálogo real; falha vira **erro visível**; select desabilitado e aviso quando não há insumo |
| `Sobras.tsx` | 3 insumos fixos (`i-arroz`, `i-bife`, `i-salada`) | insumos reais da API, com busca e estado vazio |
| `MapeamentoInsumos.tsx` | `PRODUTOS_ESTOQUE_MOCK` com 4 produtos | catálogo real de `produtos_catalogo` + saldo; campo nulo aparece como "Sem saldo apurado" |

### 2.4 endpoint novo de catálogo de estoque

`artifacts/api-server/src/routes/ab_insumo_produto.ts`

`GET /tenants/:tenantId/ab/insumo-produto/produtos` — lista os produtos ativos do
tenant com o saldo somado de `hotel_stock_location_balances` via `inventory_items`.
Se o hotel não tiver o estoque HOTEL-01 migrado, devolve o catálogo com
`saldoAtual: null` e um aviso, em vez de falhar.

### 2.5 Correção de tipo pré-existente

`artifacts/frontend/src/lib/ab/client.ts` — o tipo `Recebimento` declarava
`produtoCatalogoId` duas vezes (obrigatório e opcional), erro TS2300 em `main`.
A duplicata foi removida.

---

## 3. Arquivos alterados

```
artifacts/api-server/src/routes/ab_insumo_produto.ts          +82   (endpoint de produtos)
artifacts/frontend/src/AppLegacy.tsx                          +3/-3 (redirect do CMV)
artifacts/frontend/src/lib/ab/client.ts                      +18/-16 (cliente + tipo)
artifacts/frontend/src/pages/hotelaria/RestaurantModulesNav.tsx +4/-1 (menu)
artifacts/frontend/src/pages/hotelaria/ab/MapeamentoInsumos.tsx +90/-... (catálogo real)
artifacts/frontend/src/pages/hotelaria/ab/Recebimento.tsx     +64/-... (sem mock)
artifacts/frontend/src/pages/hotelaria/ab/Sobras.tsx          +92/-... (insumos reais)
artifacts/frontend/src/pages/hotelaria/ab/Recebimento.test.tsx +23
artifacts/frontend/src/pages/hotelaria/ab/Sobras.test.tsx     +54/-...
artifacts/frontend/src/pages/hotelaria/ab/DashboardCMV.tsx    removido (228 linhas)
artifacts/frontend/src/pages/hotelaria/ab/DashboardCMV.test.tsx removido (99 linhas)
```

---

## 4. Validação executada (evidência)

Ambiente: worktree isolado `/tmp/ab41`, `pnpm install --no-frozen-lockfile` exit 0.

| Checagem | Comando | Resultado |
|---|---|---|
| Tipos da API | `tsc -p tsconfig.launch-ci.json --noEmit` | **exit 0** |
| Bundle da API | `node ./build.mjs` | **exit 0** (11,2 s) |
| Testes de tela tocadas | `vitest run Sobras.test.tsx Recebimento.test.tsx` | **17/17 verdes** (9 + 8) |
| Build do frontend | `vite build` | **exit 0** (1m42s) |
| Tipos do frontend | `tsc -p tsconfig.json --noEmit` | 1001 erros **pré-existentes** (main tinha 1006); **zero** nos arquivos deste lote |

O trabalho reduziu o total de erros de tipo do frontend em 5 (os do tipo duplicado).

---

## 5. O que este lote NÃO entrega

- **Não houve execução contra banco real**: o endpoint novo de produtos não foi
  exercitado com dados de produção/homologação.
- **Não houve homologação visual** em navegador.
- **Nada foi publicado**: sem merge, sem deploy, sem migration.

---

## 6. Pendências e próximos lotes (com critério de aceite)

| Lote | Escopo | Critério de aceite |
|---|---|---|
| **AB-42** | Corrente de compra: política de estoque (`ponto_pedido`/`estoque_minimo`) gravável, `ab_historico_consumo` com escritor, `calcularNecessidadeLiquida` ligado a uma rota de geração de OC | "Gerar" produz ordem não vazia a partir de cardápio × previsão − estoque; bloqueia com motivo explícito quando faltar ficha/porção/preço |
| **AB-43** | Cotações: resposta de fornecedor, comparativo e adjudicação por item na tela | Menu "Cotações" cria cotação, registra resposta, compara e adjudica por item; ordem nasce só do vencedor |
| **AB-44** | FEFO na saída, escopo de tenant nas rotas internas, idempotência (transferência, recebimento, gerar OP) | Baixa consome lote que vence primeiro; rota interna exige tenant; repetir POST não duplica |
| **AB-45** | Fluxo do briefing: calendário → ocorrência → abas → "Revisar datas e serviços" → ordem sugerida | Cenários do briefing §4 com 24/12 e 25/12, incluindo exclusão de refeição da seleção |

O AB-42 é pré-requisito do AB-45: sem necessidade executável, a revisão de compras
não tem número para mostrar.

---

## 7. Situação do lote

| Estado | Situação |
|---|---|
| Planejado | sim |
| Em implementação | concluído |
| Implementado | **sim** |
| Validado tecnicamente | **sim** (worktree isolado, evidência no §4) |
| Homologado | não |
| Aprovado | não |
| Publicado | não |

- **Bloqueio real**: validação com dados reais depende de ambiente com banco
  (homologação) e de autorização de publicação.
- **Risco**: `DashboardCMV` foi removido; qualquer deep link salvo para
  `/hotelaria/ab/cmv` passa a redirecionar (comportamento intencional).
