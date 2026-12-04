# MKT-P2 — checklist de publicação e variações de criativo

Atualização: 2026-11-30. Branch: `feat/mkt-p2-checklist-variacoes` (base `origin/main` `41b55083c`).
Estado: **implementado e validado tecnicamente** (build + testes). Publicação depende do ciclo automático da Contabo.

## 1. Escopo (P2 aprovado pelo solicitante)

1. **Checklist de publicação** — eliminar a dúvida de “o que falta para veicular”.
2. **A/B de criativos** — na prática, **variações para escolha**, com a leitura de
   resultado por variação explicitada como próximo lote.

## 2. Entregue

| # | Entrega | Como funciona |
|---|---|---|
| F1 | **Checklist de 3 passos** no card do anúncio | `Criativo aprovado → Publicar pausado → Ativar veiculação`, cada passo com estado (concluído / agora / pendente), “Próximo: …” e o aviso explícito de que **publicar não gasta** e o gasto começa ao **ativar** (mostra o limite diário). |
| F2 | **Variações de criativo** | A tela passa a listar **todas** as versões já geradas da campanha (cada geração cria uma linha; antes só a última aparecia). Botões `V1`, `V2`… trocam a versão exibida; “Nova variação” gera outra. |
| F3 | **Aprovação única por campanha** | Aprovar uma versão volta as outras para rascunho. A publicação usa **a versão aprovada** (o bridge já seleciona `status = aprovado`), então não há mais ambiguidade. |

## 3. Validação

| Verificação | Resultado |
|---|---|
| `vitest` checklist (início, após aprovar, ao publicar, concluído) | **4/4 OK** |
| `node build.mjs` | **EXIT 0** |
| `vite build` | **EXIT 0** |
| Gate `tsc` | 657 erros **pré-existentes** de dependência; **0** nos arquivos do lote |

Executado em worktree limpo sobre `origin/main`.

## 4. Limite honesto do “A/B”

Isto entrega **variações + escolha**, não teste com resultado por variação. Para
medir qual converte melhor é preciso publicar cada variação como anúncio
separado (mesma campanha, grupos distintos) e ler métricas por anúncio na
plataforma — depende do fluxo de publicação Google/Meta por variação, que é o
próximo lote (P3).

## 5. Próximos

P3: vídeo no anúncio (schema + Media Engine + Meta) e leitura de resultado por
variação (anúncio separado por criativo).
