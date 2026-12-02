# MKT-IA-VISUAL-COPY — visual com IA, cenas variadas e copy mais vendedora

Atualização: 2026-12-02. Branch: `feat/mkt-ia-visual-copy` (base `origin/main` `3b5e6a4af`).
Estado: **implementado e validado** (4 testes de copy + builds frontend/API `EXIT 0`).

## 1. Contexto

O solicitante abriu uma peça de Reels já gerada e concluiu “não parece integrado à IA”:
a IA escreveu texto, analisou qualidade (96/100) e montou 4 cenas, mas o visual era composto
pelas fotos da Biblioteca e **as 4 cenas repetiam a mesma imagem**.

Foram autorizadas as três melhorias.

## 2. (a) Botão “Gerar capa/imagem com IA” na revisão

Na seção **Mídia utilizada** da tela de revisão, botão novo:

| Tipo da peça | Endpoint usado | Botão |
|---|---|---|
| Reels / TikTok / YouTube / YouTube Short | `POST /content/:id/variations/0/reel-cover/generate` | **Gerar capa com IA** |
| Feed / stories / carrossel / LinkedIn | `POST /content/:id/variations/0/regenerate-image` | **Gerar imagem com IA** |

Após gerar: toast de confirmação e recarga automática da mídia (`mediaNonce`), sem sair da tela.
Desabilitado quando a peça ainda não existe (permite explicar o motivo no tooltip).

## 3. (b) Cenas com fotos em rotação

Antes, os 4 cartões de cena usavam sempre `media[0]` (mesma foto). Agora cada cena usa
`media[index % media.length]` — as 3 fotos da Biblioteca aparecem em rodízio, e o cartão cai
para o gradiente da marca apenas quando não há mídia.

## 4. (c) Prompt de copy orientado a venda

`marketingCopyGenerator.ts` — o system prompt agora:
- começa pelo produto concreto + benefício sentido pelo cliente;
- exige o diferencial real do briefing (localização, estrutura, atendimento, condição);
- **proíbe frases de enchimento** (“Entenda as opções”, “Saiba mais sobre”, “Descubra tudo sobre”,
  “o que faz a diferença na sua escolha”) e clichês (“qualidade e compromisso”);
- CTA no imperativo e específico da oferta (“Reserve seu pacote”, “Peça o orçamento”).

## 5. Validação

| Verificação | Resultado |
|---|---|
| `vitest` marketingCopyGenerator (normalização, limites, sanitização) | **4/4** |
| `vite build` | **EXIT 0** |
| `node build.mjs` | **EXIT 0** |

## 6. Limites conhecidos

- Reels **não** suportam `regenerate-image` (a API responde 400) — por isso o botão de vídeo usa
  a geração de **capa**, que é o visual editável da peça.
- A composição das cenas continua usando a mídia do tenant; gerar **vídeo** novo com IA depende do
  provedor de vídeo (custo por geração) e não faz parte deste lote.
