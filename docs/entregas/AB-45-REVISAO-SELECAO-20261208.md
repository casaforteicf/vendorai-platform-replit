# AB-45 — Revisar datas e serviços: seleção por ocorrência alimenta a compra

Atualização: 2026-12-08. **Versão 1.0.**
Branch: `feat/ab-45-revisao-selecao` (empilhada em `feat/ab-44-integridade`).
Estado: **implementado e validado tecnicamente**. Não homologado, não publicado.

---

## 1. Objetivo

Fechar o fluxo do briefing que começa no calendário e termina na ordem de compra
(mockup "Revisar datas e serviços"). O ponto central: **a seleção é por
ocorrência (data + serviço), não por intervalo de datas** — sem isso não há como
incluir a ceia de 24/12 e o almoço de 25/12 deixando o café da manhã de fora.

Antes deste lote:

- o calendário marcava apenas **datas**;
- "Solicitar orçamento" usava `dataInicio..dataFim`, ou seja, **engolia
  serviços não marcados** no meio do intervalo;
- não existia tela de revisão nem conferência da compra antes de gerar a ordem.

---

## 2. O que mudou

### 2.1 Motor aceita seleção explícita

`artifacts/api-server/src/lib/ab/necessidade-cardapio.ts`

`OpcoesNecessidade` ganhou `ocorrencias?: Array<{ data, servico }>`. Quando
presente, o cálculo considera **somente** esses pares; o intervalo do SQL é
derivado dos extremos da seleção e serve apenas para reduzir a leitura. Sem
`dataInicio`/`dataFim` e sem ocorrências, devolve lista vazia com aviso — nunca
inventa período.

Aviso novo: "Nenhuma das ocorrências selecionadas tem cardápio e previsão
confirmada."

### 2.2 Rota de necessidade da seleção

`POST /tenants/:tenantId/ab/planejamento/necessidades-selecao`

Corpo: `{ ocorrencias: [{ data, servico }] }` (1–200). Usa o mesmo motor do
planejamento — nada de cálculo paralelo.

### 2.3 Geração de ordem aceita a seleção

`POST /ab/ordens-compra/a-partir-necessidade` passa a aceitar `ocorrencias`
(com precedência sobre `dataInicio`/`dataFim`). A observação da ordem registra
`Seleção · N ocorrência(s)`, e a cobertura usa os extremos reais da seleção.
A idempotência por observação continua valendo.

### 2.4 Tela "Revisar datas e serviços"

`artifacts/frontend/src/pages/hotelaria/ab/RevisaoSelecao.tsx` (novo, rota
`/hotelaria/restaurante/revisar-selecao`)

- coluna esquerda: cada data marcada com **checkbox por refeição/evento**
  (café, lanche, almoço, temática, jantar, refeitório, evento), mostrando o
  efetivo e sinalizando "sem cardápio";
- pré-seleção automática do que tem cardápio; o operador desmarca o que não entra;
- coluna direita: **Compras da seleção** com necessário / estoque / a comprar,
  mais o painel de avisos do cálculo (pendências de ficha, porção, previsão);
- botão **"Revisar ordem sugerida"** chama a geração com as ocorrências
  escolhidas; bloqueios da API aparecem como erro com o motivo;
- "← Voltar ao calendário" mantém a seleção (guardada em `sessionStorage`).

### 2.5 Calendário

`Calendario.tsx` ganhou o botão **"Revisar seleção (N)"**, que grava as datas
marcadas e abre a revisão. O texto de apoio passou a explicar a diferença entre
revisar (compra) e solicitar orçamento (preço).

---

## 3. Arquivos alterados

```
artifacts/api-server/src/lib/ab/necessidade-cardapio.ts   +35 (seleção por ocorrência)
artifacts/api-server/src/routes/ab_planejamento.ts         +32 (rota nova)
artifacts/api-server/src/routes/ab_ordens_compra.ts        +18 (aceita ocorrências)
artifacts/frontend/src/lib/ab/client.ts                    +32 (tipo e função)
artifacts/frontend/src/AppLegacy.tsx                       +2  (rota)
artifacts/frontend/src/pages/hotelaria/ab/Calendario.tsx   +14 (botão)
artifacts/frontend/src/pages/hotelaria/ab/RevisaoSelecao.tsx  novo (~330)
```

---

## 4. Validação executada (evidência)

| Checagem | Comando | Resultado |
|---|---|---|
| Tipos da API | `tsc -p tsconfig.launch-ci.json --noEmit` | **exit 0** |
| Bundle da API | `node ./build.mjs` | **exit 0** |
| Regressão dos motores | `vitest run src/lib/ab` | **150/150** em 19 arquivos |
| Tipos do frontend | `tsc -p tsconfig.json --noEmit` | 1000 erros pré-existentes; **zero** em `RevisaoSelecao.tsx`, `Calendario.tsx`, `lib/ab/client.ts` |
| Build do frontend | `vite build` | ver §4.1 |

### 4.1 Limites

- **Não exercitado contra banco.** Os cenários do briefing (§4: 24/12 ceia +
  25/12 almoço sem café) não foram rodados com dados reais.
- **Sem teste automatizado de tela** para `RevisaoSelecao` — mesma pendência de
  AB-43/44.
- "Solicitar orçamento" no calendário **continua por intervalo de datas**: a
  conversão dele para ocorrências é passo próprio (mexe no contrato de cotação).
  Registrado como pendência.

---

## 5. O que ainda falta do briefing

| Item | Situação |
|---|---|
| Calendário como entrada | ✅ (menu desde AB-41) |
| Abrir a ocorrência com cardápio/briefing/custos | ✅ (já existia em `ServicoDialog`) |
| Seleção por ocorrência → compra | ✅ (este lote) |
| Impressão em lote respeitando a seleção | ❌ pendente |
| Custos por ocorrência com "não apurado" | 🟡 parcial (existe no diálogo; falta a tela de revisão mostrar custo) |
| Multi-tenant/unidade nos cálculos novos | 🟡 herda o guard existente, sem teste |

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

- **Ordem de merge**: 41 → 42 → 43 → 44 → 45.
