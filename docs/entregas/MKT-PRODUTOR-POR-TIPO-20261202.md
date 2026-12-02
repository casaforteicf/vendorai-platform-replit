# MKT-PRODUTOR-POR-TIPO — todo item planejado com ação de produzir

Atualização: 2026-12-02. Branch: `feat/mkt-produtor-por-tipo` (base `origin/main` `8429c5413`).
Estado: **implementado e validado** (`vite build` EXIT 0).

## 1. Queixa

> “Não tem a opção de gerar material.” (item **Blog/SEO**, print de 02/12)

O botão “Gerar material” só aparece para 4 tipos (`feed`, `stories`, `carrossel`, `linkedin_post`).
Blog/SEO, vídeos, anúncios, landing pages, e-mail e WhatsApp são produzidos em **outras telas**
(Content Autopilot, Anúncios, editor de vídeo, conteúdo orgânico), mas o item não dizia isso —
ficava só “Salvar/Aprovar briefing”.

## 2. Mudança

No item planejado, quando o tipo **não** tem gerador inline, agora aparece um botão primário que
**abre o produtor certo**, com o nome explícito:

| Tipo da peça | Botão |
|---|---|
| Blog / SEO | **Produzir no Autopilot** |
| Anúncios (meta/search/display/performance_max) | **Produzir em Anúncios** |
| Landing page / site | **Produzir a página** |
| WhatsApp / e-mail | **Produzir no conteúdo orgânico** |
| Vídeo (reels, YouTube, TikTok) | **Produzir vídeo** |
| SMS | desabilitado, com motivo (“ainda sem executor”) |

Usa o `openExecutor(item)` existente — mesma navegação do “Abrir/Editor”, agora no lugar certo do
fluxo e com rótulo que diz o que vai acontecer.

## 3. Validação

| Verificação | Resultado |
|---|---|
| `vite build` | **EXIT 0** |
| `ExternalLink` já importado | OK |
| `DIRECT_GENERATOR_TYPES` mantém os 4 tipos com geração inline | OK |
