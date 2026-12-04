# VIDEO-STUDIO-AUDITORIA — cada botão e cada ação do estúdio de vídeo

Atualização: 2026-12-01. Escopo: **Finalização audiovisual** e **Editor de timeline** (Content Studio → Vídeo).
Método: leitura linha a linha no código (botão → handler → chamada de API → implementação no servidor),
build de API e frontend. **Sem clique em produção** — o que exige runtime está marcado como dependência.

## 1. Resumo

- **66 botões** no editor de timeline e **25 ações** no painel de finalização foram inventariados.
- Todos têm handler (nenhum botão “morto” por falta de `onClick`).
- **2 defeitos de travamento** encontrados e corrigidos: finalização sem timeout de ffmpeg (#3898) e
  exportação da timeline com espera cega de 12 min (este lote).
- **3 causas de “não funciona / está ruim”** que são dependência de configuração ou produto — não bug de botão:
  trilha instrumental sintetizada, chave OpenAI do tenant e worker de música de IA.

## 2. Finalização audiovisual

| Ação | O que chama | Dependência | Status |
|---|---|---|---|
| Gerar roteiro com IA | `POST /content-studio/video/script` | chave de IA do tenant | ⚠️ depende |
| Adicionar texto na tela | overlay no canvas (cliente) | — | ✅ |
| Gerar locução IA (OpenAI) | `POST /content-studio/video/voiceover` (`gpt-4o-mini-tts`) | chave OpenAI do tenant | ⚠️ depende |
| Selecionar locução da Biblioteca | lista de áudios do tenant | ter áudio na Biblioteca | ✅ |
| **Gerar trilha instrumental** | `POST /content-studio/video/instrumental` → `renderInstrumentalTrack` | **síntese local (pads + arpejo + baixo)**, não é música por IA | 🎨 qualidade limitada por design |
| Enviar música / efeito | upload → Biblioteca | — | ✅ |
| **Finalizar vídeo com áudio** | canvas + WebAudio + MediaRecorder → `POST /content-studio/video/edit` → ffmpeg | ffmpeg no servidor | 🐞 travava → **corrigido** (timeout 4 min + erro claro) |
| Ir para Biblioteca | navegação | — | ✅ |

## 3. Editor de timeline

| Área | Ações | Chamada | Status |
|---|---|---|---|
| Mídia | Adicionar clipe, adicionar imagem, escolher da Biblioteca | input de arquivo / `loadAssets` | ✅ |
| Texto | título, subtítulo, CTA, arrastar/redimensionar, keyframes, juntar legenda | cliente (canvas) | ✅ |
| Cards / Stickers | templates prontos | cliente | ✅ |
| Áudio | música da Biblioteca, upload, **Beat Sync**, pontos de volume, presets de mixagem | análise local + WebAudio | ✅ (Beat Sync depende de análise de batida) |
| SFX | ouvir, adicionar, remover cue | cliente | ✅ |
| Legendas | transcrever, legendas editáveis, estilos, legenda queimada | `POST /content-studio/video/transcribe` (job) | ⚠️ depende da transcrição |
| Assistente IA | Analisar e sugerir, presets, aplicar melhoria | IA + legendas | ⚠️ botão fica desabilitado sem legenda |
| Ajustes | proporção (9:16/4:5/1:1/16:9), qualidade (720/1080), fonte | cliente | ✅ |
| Topo | Salvar, **Exportar MP4**, undo/redo, play | `saveProject` / render local → `/video/edit` | 🐞 espera cega → **corrigido** |
| Timeline | cortar, dividir no cursor, reordenar, zoom | cliente | ✅ |

## 4. Defeitos concretos (com causa)

1. **Exportar MP4 / Finalizar ficavam presos.** ffmpeg sem timeout no servidor + polling de até 12 min sem
   retorno. *Corrigido*: kill em 4 min, mensagem com o motivo e tempo decorrido na tela.
2. **Trilha instrumental soa ruim por design.** `instrumentalTrack.ts` sintetiza acordes em WAV — é uma cama
   instrumental, não música. Para música de verdade: worker ACE-Step (`VENDORAI_MUSIC_WORKER_URL`) ou
   biblioteca licenciada.
3. **Locução IA pode falhar sem explicação suficiente** quando o tenant não tem chave OpenAI — o erro vem do
   provedor; vale mensagem fixa (“conecte a OpenAI em Configurações”).
4. **Efeitos pobres.** Só corte e crossfade (1,1 s fixo) e movimentos fixos (zoom/pan). Falta duração de
   transição por clipe, curvas de aceleração e mais presets — é o ponto que mais pesa na percepção “ruim”.
5. **Botões desabilitados sem motivo visível.** “Analisar e sugerir” e “Aplicar melhoria” dependem de legenda
   transcrita; o aviso existe dentro do painel, mas o botão apagado não diz o porquê.
6. **Legenda queimada é desenhada no canvas (navegador)** e depois convertida — qualidade e tipografia
   dependem do browser; o ideal é queimar no ffmpeg.

## 5. Proposta priorizada

| Prioridade | Item | Tipo |
|---|---|---|
| **P1** | Tooltip/motivo em cada botão desabilitado (legenda, transcrição, chave) | código, baixo risco |
| **P1** | Duração de transição por clipe + curvas de movimento (zoom/pan com easing) | código |
| **P1** | Erro fixo “conecte a OpenAI” para locução IA quando não há chave | código |
| **P2** | Normalização/limiter de áudio no ffmpeg (som final mais forte e uniforme) | código |
| **P2** | Música real: ligar worker ACE-Step para “gerar trilha” | **infra/config + custo** |
| **P3** | Legenda queimada nativa no ffmpeg (em vez de canvas) | código, maior esforço |
| **P3** | Pré-visualização fiel ao MP4 exportado | código, maior esforço |


## 6. Atualização — P1 e P2 de áudio entregues (2026-12-01)

| Item | Estado |
|---|---|
| Motivo visível em botão bloqueado (`editor-hints`) | ✅ entregue |
| Transições e movimento com **ease-in-out** (e amplitude 12%) | ✅ entregue |
| Erro claro de locução sem chave OpenAI (422 + “Conecte em Configurações”) | ✅ entregue |
| **Áudio de entrega**: sempre 48 kHz estéreo + `alimiter` (sem estouro), `+faststart`, `yuv420p`/H.264 high, áudio 192 kbps | ✅ entregue |
| Timeout de ffmpeg (4 min) + tempo decorrido na tela | ✅ entregue antes |
| Música real (worker ACE-Step) no lugar da trilha sintetizada | ⏳ depende de configuração/custo |
| Legenda queimada nativa no ffmpeg; preview fiel ao MP4 | ⏳ P3 (maior) |
