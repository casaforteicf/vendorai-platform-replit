# VIDEO-PENDENCIAS-FINAL — legenda nativa e música real

Atualização: 2026-12-01. Branch: `feat/video-final-pendencias` (base `origin/main` `3a7cc4f24`).
Estado: **implementado e validado** (4 testes novos + builds API/frontend `EXIT 0`).

## 1. Escopo autorizado (A, B, C)

| Item | Situação |
|---|---|
| **A** · Legenda queimada nativa (ffmpeg) | ✅ entregue como opção no export |
| **B** · Música real (Replicate) | ✅ entregue, com fallback para a trilha sintetizada |
| **C** · Prévia fiel de 5 s no servidor | ⏳ não entrou — precisa refatorar o render para limitar a duração (plano no fim) |

## 2. A — Legenda nativa no ffmpeg (opt-in)

- Nova opção no topo do editor: **“Legenda no servidor”** (aparece só quando existe legenda).
- Com ela ligada, o canvas **não desenha** a legenda; o editor gera um **SRT** (`lib/captions-srt.ts`)
  com quebra por blocos de 4–5 palavras e envia junto do vídeo.
- O servidor queima com `subtitles=...:force_style` (libass): DejaVu Sans 20, contorno, `Alignment=2`,
  `MarginV=64`. Tipografia e posição deixam de depender do navegador.
- Desligada (padrão), tudo funciona como antes — zero risco para quem não usar.
- Limpeza do SRT temporário no `finally`; limite de 400 KB no arquivo de legenda.

## 3. B — Música real via Replicate

- `generateVendorAiMusic` agora escolhe o provedor: **worker ACE-Step** (`VENDORAI_MUSIC_WORKER_URL`)
  ou, sem ele, **Replicate** (`REPLICATE_API_TOKEN`).
- Modelo padrão `meta/musicgen` (override por `VENDORAI_MUSIC_REPLICATE_MODEL` ou
  `VENDORAI_MUSIC_REPLICATE_VERSION`), duração limitada a 30 s na API.
- Mesmo contrato do worker: cria projeto/job, salva o áudio na Biblioteca com
  **direitos liberados para mídia paga**, marca `role = music` e conclui o job.
- Sem worker e sem token, o comportamento antigo permanece (erro claro `MusicEngineNotReadyError`).
- **Custo:** por geração, apenas quando alguém clicar em gerar música.

## 4. Validação

| Verificação | Resultado |
|---|---|
| `vitest` SRT (texto, blocos de palavras, camadas ignoradas, ordenação/tempo negativo) | **4/4 OK** |
| `node build.mjs` | **EXIT 0** |
| `vite build` | **EXIT 0** |

## 5. C — plano da prévia fiel de 5 s (não incluída)

Para a prévia bater com o MP4 sem esperar o export inteiro:

1. `renderTimeline(limitSeconds)` — cortar a lista de clipes no limite e renderizar só os primeiros 5 s.
2. Reutilizar `finalizeWebm` com `captionsSrt` (mesmo caminho da legenda nativa).
3. Botão **“Conferir no servidor (5 s)”** ao lado do Exportar, exibindo o MP4 resultante no player.

É um refactor contido no `VideoTimelineEditor` (duração alvo no lugar de `projectDurationFor`).

## 6. O que depende de configuração (não de código)

| Item | Precisa |
|---|---|
| Música real funcionando | `REPLICATE_API_TOKEN` (ou worker ACE-Step) no container da API |
| Legenda nativa com fonte da marca | fonte do tenant instalada no container (hoje DejaVu Sans) |
