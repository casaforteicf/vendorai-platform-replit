# MKT-RESULTADO-VERSAO — resultado por versão do criativo

Atualização: 2026-11-30. Branch: `feat/mkt-resultado-por-versao` (base `origin/main` `85b3a5869`).
Estado: **implementado e validado tecnicamente** (build + testes). Publicação depende do ciclo automático da Contabo.

## 1. Problema

O lote P2 entregou **variações + escolha**, mas a decisão continuava no achismo: não
havia como saber qual versão trouxe mais lead/venda. Insights por anúncio do
Google/Meta exigiriam publicar cada variação como anúncio separado — mudança
grande no fluxo de publicação, impossível de validar sem conta de teste.

## 2. Solução entregue (medição real, sem depender de insights por anúncio)

Cada publicação passa a marcar a URL final com **`utm_content=v{n}`** (posição da
versão na ordem de geração da campanha). O lead capturado numa página nossa já
grava `utm_content` e `ad_campaign_id`; então o resultado por versão é uma
agregação **da nossa própria base**, atribuída ao criativo que estava no ar.

| # | Entrega | Arquivo |
|---|---|---|
| F1 | Marcador de versão na URL final do anúncio (Google e Meta), preservando `utm_campaign` e não sobrescrevendo `utm_content` já definido | `services/ad-creative-variants.ts`, `services/google-ads-campaign-publish.ts`, `services/meta-ads-campaign-publish.ts` |
| F2 | `GET /ads/campaigns/:id/variants`: por versão devolve leads, vendas e receita (deals ganhos), além dos leads sem marcador | `routes/ads.ts` |
| F3 | Tela: “Ver resultado por versão” na área de variações, com tabela Versão × Leads × Vendas × Receita e aviso de que impressões/cliques/gasto são da campanha inteira | `frontend/src/pages/Ads.tsx` |

## 3. Limites explícitos

- **Só vale para publicações novas**: anúncio já publicado antes não tem o
  marcador; é preciso republicar (nova campanha/anúncio) para começar a medir.
- **Destino WhatsApp** não passa por página rastreada: só mede quando o clique
  abre uma página nossa (a tela avisa isso).
- Impressões, cliques, CTR e gasto **continuam por campanha** — a plataforma não
  os separa por versão sem anúncio separado.
- Leads sem marcador aparecem como “sem versão”, para não inflar nenhuma.

## 4. Validação

| Verificação | Resultado |
|---|---|
| `vitest` marcador de versão (rótulo, preserva UTM, não sobrescreve, URL inválida/WhatsApp) | **5/5 OK** |
| `node build.mjs` | **EXIT 0** |
| `vite build` | **EXIT 0** |
| Gate `tsc` | 657 erros **pré-existentes** de dependência; **0** nos arquivos do lote |

Executado em worktree limpo sobre `origin/main`.

## 5. Próximo (P3.2)

**Vídeo no anúncio**: coluna nova no criativo + migração, geração pelo Media Engine
(custo por vídeo) e envio em formato de vídeo na Meta. Precisa de ok explícito.
