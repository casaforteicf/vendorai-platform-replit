# MKT-ANUNCIO-VIDEO — vídeo no anúncio (gerar, trocar, remover e publicar na Meta)

Atualização: 2026-11-30. Branch: `feat/mkt-anuncio-video` (base `origin/main` `fd1ee3eab`).
Estado: **implementado e validado tecnicamente** (build + testes). Depende da migration `578` e do ciclo de deploy.

## 1. Escopo autorizado

Vídeo no anúncio: coluna nova no criativo, geração pelo Media Engine, troca/remoção
e envio em formato de vídeo na Meta.

## 2. Entregue

| # | Entrega | Detalhe |
|---|---|---|
| F1 | **Coluna `ad_creatives.videos`** | `jsonb not null default '[]'`, migration idempotente `lib/db/migrations/578_ad_creatives_video.sql` (aplicada no boot, como as demais). |
| F2 | **Geração pelo Media Engine** | `POST /ads/creatives/:id/video` monta o prompt a partir do criativo (título/apoio/descrição, sanitizados), usa as fotos do próprio criativo como insumo e dispara `video_generate` (9:16, 15 s). Devolve `projectId`/`jobId`; o vídeo fica pronto em minutos. **Sem provedor de IA de vídeo configurado, o Media Engine monta o vídeo com as fotos reais — sem custo de IA de vídeo.** |
| F3 | **Troca/remoção** | `PATCH /ads/creatives/:id/media` agora aceita `videos` (e `imagens` opcional). Trocar mídia volta o criativo para rascunho. |
| F4 | **Tela** | Bloco “Vídeo do anúncio”: botão **Gerar vídeo com IA** (acompanha o projeto e anexa sozinho quando termina), **Biblioteca** (vídeos do tenant), player com **✕ remover**. |
| F5 | **Publicação na Meta com vídeo** | Quando o criativo tem vídeo, a publicação sobe o arquivo em `/advideos` (por URL assinada) e cria o criativo com `video_data`; sem vídeo, segue com imagem (`link_data`). Google Search continua texto (vídeo do Google exige YouTube, fora deste fluxo). |

## 3. Validação

| Verificação | Resultado |
|---|---|
| `vitest` prompt do vídeo + validação de URL (repetição, campos ausentes, http/javascript) | **4/4 OK** |
| `node build.mjs` | **EXIT 0** |
| `vite build` | **EXIT 0** |
| Gate `tsc` | 657 erros **pré-existentes**; **0** nos arquivos do lote |

Executado em worktree limpo sobre `origin/main`.

## 4. Riscos e limites (explícitos)

- **Depende da migration 578**. A API aplica migrations pendentes no boot; se o
  runtime de produção estiver com papel restrito (`vendorai_app`), a migration é
  pulada e leituras de `ad_creatives` falhariam. **Verificar depois do deploy**:
  `select column_name from information_schema.columns where table_name='ad_creatives' and column_name='videos';`
- A publicação de **vídeo na Meta não foi testada contra a API real** (sem conta
  de teste aqui). O caminho de imagem continua sendo o padrão quando não há vídeo.
- Vídeo de IA tem custo e tempo; o caminho com fotos (sem provedor) não tem custo
  de IA. A tela informa que o vídeo aparece quando terminar.

## 5. Próximo

Validar em homologação com conta Meta de teste: gerar vídeo, publicar e conferir
que o anúncio sai como vídeo. Se a Meta recusar, o erro volta traduzido na tela.
