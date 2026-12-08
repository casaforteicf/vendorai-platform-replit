# AB-52 — Limpeza: rota órfã, planejamento no menu e fim dos prompts nativos

Atualização: 2026-12-08. **Versão 1.0.**
Branch: `feat/ab-52-limpeza-rotas`.
Estado: **implementado e validado tecnicamente**. Publicação via pipeline padrão.

---

## 1. Objetivo

Fechar as pendências cosméticas/funcionais apontadas na verificação pós-publicação:

1. rotas sem entrada (órfãs);
2. `window.prompt` como forma de entrada de dado;
3. um bug real encontrado no caminho: **feedback de compra quebrado**.

---

## 2. O que mudou

### 2.1 Rota órfã removida

`/hotelaria/restaurante/horarios` — era o **mesmo componente** `AbConfiguracoes`
com filtro de grupos, já coberto por "Parâmetros e metas" e "Serviços e horários".
Saiu do menu no AB-41 e **nenhuma tela linkava**. A rota foi removida do
`AppLegacy`.

### 2.2 Planejamento integrado ganhou entrada

`/hotelaria/restaurante/planejamento` (`AbPlanejamento`) estava sem menu e sem
link desde a reescrita de Cotações (AB-43). Diferente da rota de horários, esta
tela tem função própria: **aplicar hóspedes ao período**, gerar cotação e gerar
compra direta a partir da necessidade. Foi para o menu em **Planejamento →
"Planejamento integrado"**, com o alias `/hotelaria/ab/planejamento` (que não
existia e passou a existir).

### 2.3 Fim dos `window.prompt`

| Tela | Antes | Agora |
|---|---|---|
| `Briffing` | pedia fornecedor e data por prompt; cotação pedia **IDs digitados à mão** | campos inline: fornecedor (texto), data de entrega (date) e **checkboxes dos fornecedores ativos** |
| `AbPlanejamento` | pedia IDs de fornecedores e dados da ordem por prompt | mesmos campos inline + checkboxes de fornecedores para a cotação |

### 2.4 Bug encontrado e corrigido: compra "dava erro" depois de gravar

`Briffing.tsx` usava `setAviso(...)` **sem ter declarado o estado** — erro TS2304
que já existia em `main` (2 erros no baseline). Em execução, o clique em "Gerar
cotação" ou "Compra direta" **criava a ordem/cotação e em seguida estourava
`ReferenceError`**, caindo no `catch` e mostrando "Não foi possível gerar a
compra" — ou seja, a ação funcionava e o usuário via erro.

Correção: estado `aviso` declarado e renderizado (`role="status"`), limpo a cada
nova tentativa.

---

## 3. Arquivos alterados

```
artifacts/frontend/src/AppLegacy.tsx                                −1 rota, +1 alias
artifacts/frontend/src/pages/hotelaria/RestaurantModulesNav.tsx     +1 item
artifacts/frontend/src/pages/hotelaria/ab/Briffing.tsx              campos inline + fix aviso
artifacts/frontend/src/pages/hotelaria/ab/Briffing.test.tsx         mocks novos
artifacts/frontend/src/pages/hotelaria/ab/AbPlanejamento.tsx        campos inline + checkboxes
```

---

## 4. Validação executada (evidência)

| Checagem | Comando | Resultado |
|---|---|---|
| Suíte A&B (telas + libs) | `vitest run src/pages/hotelaria/ab src/lib/ab` | **98/98** em 13 arquivos |
| Tipos do frontend | `tsc -p tsconfig.json --noEmit` | **1000** erros pré-existentes (baseline era **1002**; os 2 do `setAviso` foram eliminados); **zero** nos arquivos do lote |
| Build do frontend | `vite build` | **exit 0** (1m36s) |

---

## 5. Situação do lote

| Estado | Situação |
|---|---|
| Planejado | sim |
| Em implementação | concluído |
| Implementado | **sim** |
| Validado tecnicamente | **sim** |
| Homologado | não |
| Aprovado | sim (pedido direto do solicitante) |
| Publicado | via pipeline padrão após merge |
