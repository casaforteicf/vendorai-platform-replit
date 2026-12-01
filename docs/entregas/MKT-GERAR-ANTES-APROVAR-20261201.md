# MKT-GERAR-ANTES-APROVAR — material primeiro, aprovação individual depois

Atualização: 2026-12-01. Branch: `feat/mkt-gerar-antes-de-aprovar` (base `origin/main` `4185da24c`).
Estado: **implementado e validado** (build frontend `EXIT 0`).

## 1. Queixa do solicitante

> “Precisa ver cada peça criada e aprovar individualmente. Também precisa criar o material
> de marketing de cada uma! Vai aprovar o que, se não tem o material feito?”

O fluxo estava invertido: o item nascia `planejado` e só aceitava gerar depois de
“Aprovar e liberar” (aprovar o **briefing**, sem material). Isso contrariava a expectativa
de **gerar → ver → aprovar a peça**.

## 2. Mudança

| Antes | Agora |
|---|---|
| `Aprovar e liberar` (aprova briefing) e só então o botão de gerar aparecia | Botão primário **“Gerar material”** no item planejado: salva o rascunho, gera a peça e abre o preview |
| Geração bloqueada para status ≠ `aprovado` | `planejado` também gera (`["planejado","aprovado","gerado"]`) |
| Lote de geração considerava só `aprovado` | Considera `planejado` também |
| “Aprovar e liberar” sem peça existente | Renomeado para **“Aprovar briefing”** (secundário, `outline`), para quem quer só liberar sem gerar |

Depois da geração a peça entra em **Em revisão**, onde a aprovação é **individual**, olhando o
resultado — que é o comportamento pedido.

## 3. Clareza quando o plano não está aprovado

Quando o Plano de Mídia ainda está em revisão, além do aviso do topo, o rodapé do item agora diz
explicitamente: “use **Aprovar planejamento** no aviso do topo para liberar a geração” — evita o
“botão morto” sem explicação.

## 4. Validação

| Verificação | Resultado |
|---|---|
| `vite build` (frontend) | **EXIT 0** |
| `Sparkles` já importado no arquivo | OK |
| Rascunho capturado antes de fechar o editor (tema/canal/tipo usados na geração) | OK |
