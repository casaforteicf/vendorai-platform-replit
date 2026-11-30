# MKT-VIDEO-INTERATIVO — vídeo inspirador + player interativo na página

Atualização: 2026-11-30. Branch: `feat/mkt-video-interativo` (base `origin/main` `b069f55963`).
Estado: **implementado e validado tecnicamente** (build + testes). Entra no ciclo automático de deploy.

## 1. Decisão de produto

Anúncio pago (Meta/Google) **não aceita interação dentro do vídeo** — não existe
hotspot nem clique no player do feed. Interatividade real acontece na **página
publicada** (e, para WhatsApp, em botões de mensagem). Por isso o lote foi
entregue em duas frentes, escolhidas pelo solicitante:

1. **Vídeo inspirador** (direção criativa da geração).
2. **Player interativo na página** (CTA cronometrado + WhatsApp + progresso).

## 2. Entregue

| # | Entrega | Detalhe |
|---|---|---|
| F1 | **Prompt de vídeo com estrutura de anúncio** | 0-3s gancho visual forte; 3-9s aplicação real com close; 9-15s fechamento com assinatura da marca. Estética com paleta da marca, cortes no ritmo e **faixa inferior reservada** para legenda/CTA. Mantém as proibições (sem texto queimado, logo desenhado, preço/selo inventado) e herda o sanitizador de repetição. |
| F2 | **Player interativo na página publicada** | Bloco injetado automaticamente no site publicado **quando existe vídeo real do tenant**: vídeo com controles, **CTA que aparece no segundo 8**, botão **Falar no WhatsApp** (número do tenant) e barra de progresso. Sem framework, sem dependência externa, uma única injeção (idempotente). |
| F3 | **Mesmo comportamento no preview** | O preview do Gerador de Sites mostra o bloco interativo que a página publicada terá — sem surpresa depois de publicar. |

## 3. Como funciona

- `resolveInteractiveVideoInput(config)` pega o primeiro vídeo do config do site
  (só aceita `/objects/`, `/api/storage/` ou `https://`) + CTA + WhatsApp.
- `injectInteractiveVideo(html, input)` insere o bloco antes de `</body>`, uma vez.
- Script: revela o CTA ao chegar no segundo configurado (ou no fim do vídeo),
  atualiza a barra e respeita o fato de o vídeo não ter autoplay forçado.

## 4. Validação

| Verificação | Resultado |
|---|---|
| `vitest` bloco/injeção (CTA no segundo, WhatsApp, escape, idempotência, vídeo inválido) | **5/5 OK** |
| `vitest` prompt do vídeo (estrutura, repetição, campos ausentes) | **4/4 OK** |
| `node build.mjs` | **EXIT 0** |
| Gate `tsc` | 657 erros **pré-existentes**; **0** nos arquivos do lote |

Executado em worktree limpo sobre `origin/main`.

## 5. Limites explícitos

- Só aparece em site **com vídeo no config** do Gerador de Sites. Sem vídeo, nada
  é injetado (nunca inventamos mídia).
- O CTA leva para `#contato` por padrão; personalizar por campanha (tempo,
  rótulo, destino) é o próximo passo.
- **Não existe** interatividade no anúncio pago em si; o anúncio leva o tráfego
  para a página interativa.
- Legendas queimadas no vídeo dependem do pipeline de legendas do Media Engine —
  o prompt reserva a área, mas a queima não entra neste lote.

## 6. Próximo (se quiser evoluir)

- **Hotspots** (marcar produto em um ponto do vídeo) e **capítulos**.
- **“Escolha seu caminho”**: 2 botões no fim do vídeo → ramificações (exige 2–3 vídeos por peça).
- Configuração por campanha do tempo/rótulo/destino do CTA.
