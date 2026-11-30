# MKT-VIDEO-MUSICA — trilha no vídeo, CTA configurável por link e pendências

Atualização: 2026-11-30. Branch: `feat/mkt-video-musica` (base `origin/main` `d875511c0`).
Estado: **implementado e validado tecnicamente** (build + testes). Entra no ciclo automático de deploy.

## 1. Pedido

Ajustar as definições pendentes do vídeo e **colocar música** nele.

## 2. Entregue

| # | Entrega | Detalhe |
|---|---|---|
| F1 | **Trilha no vídeo do anúncio** | O vídeo agora aceita trilha com papel `music` no pipeline do Media Engine (mix em volume baixo, sob a narração quando houver). Escolha: **automática** (padrão do Brand Video Kit → senão a trilha mais recente da Biblioteca), **trilha específica** (Biblioteca de áudio) ou **sem música**. |
| F2 | **Modo híbrido** | Com fotos/trilha o job roda em `hybrid` (usa o material real do criativo) em vez de `ai_only`. Sem mídia nenhuma, volta para `ai_only`. |
| F3 | **Tela** | Seletor de trilha ao lado de “Gerar vídeo com IA”: `Música automática`, `Sem música`, `Escolher trilha…` (abre a Biblioteca de áudio do tenant). |
| F4 | **Aviso honesto de modo fotos** | Sem provedor de vídeo de IA configurado, o Media Engine monta o vídeo com as fotos e **não aplica a trilha**. A API devolve `providerReady` e a mensagem diz isso — não prometemos música que não vai existir. |
| F5 | **CTA do player configurável por link** | `?iv_cta=5` troca o segundo em que o CTA aparece e `?iv_label=...` troca o texto — por link de campanha, sem regerar o site. |

## 3. Validação

| Verificação | Resultado |
|---|---|
| `vitest` insumos do vídeo (trilha como `audio/music`, limite de 6 imagens, modo híbrido/ai_only) | **7/7 OK** |
| `vitest` player (CTA, WhatsApp, escape, idempotência, override) | **5/5 OK** |
| `node build.mjs` | **EXIT 0** |
| `vite build` | **EXIT 0** |
| Gate `tsc` | 657 erros **pré-existentes**; **0** nos arquivos do lote (frontend `Ads.tsx` também limpo) |

Executado em worktree limpo sobre `origin/main`.

## 4. Pendências que continuam (e por quê)

| Pendência | Situação |
|---|---|
| **Legendas queimadas** no vídeo | Não entram: dependem do pipeline de legendas (transcrição + burn-in). O prompt já reserva a faixa inferior. |
| **Hotspots e capítulos** no player | Não entram: exigem UI de marcação de tempo. O CTA por link já cobre o caso de uso principal. |
| **“Escolha seu caminho”** | Não entra: 2–3 vídeos por peça (custo/tempo). |
| **Verificação da migration 578** (`ad_creatives.videos`) | Só é possível rodar na Contabo após o deploy: `select column_name from information_schema.columns where table_name='ad_creatives' and column_name='videos';` |
| **Publicação de vídeo na Meta** | Não testada contra a API real (sem conta de teste). |

## 5. Limites explícitos

- A trilha só é **aplicada** quando há provedor de vídeo de IA; no modo fotos o vídeo
  sai sem música e a tela avisa.
- Direitos da trilha vêm do ativo da Biblioteca; trilha gerada pelo VendorAI já nasce
  com direitos liberados para uso comercial e anúncios pagos.
- O CTA do player continua levando a `#contato` por padrão; `iv_*` só muda tempo/rótulo.
