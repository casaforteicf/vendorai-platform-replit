# MKT — Encerramento do ciclo Marketing IA (nov/2026)

Data: 2026-11-28
Escopo: diagnóstico de usabilidade, correções do funil, Fase 2 (estado único) e
engenharia de CTA/canais/atribuição.

## 1. Diagnóstico (docs/ux)
- Inventário de telas/estados, mapa de fluxos, máquina de estados, inventário de bridges,
  catálogo de erros, taxonomia de eventos e plano de melhoria (PR #3771).

## 2. Correções do funil
- Aprovação exige mídia final (`VIDEO_NOT_READY`), fallback de fotos, URL assinada na
  publicação, handoff de finalização, botão “Montar vídeo com as fotos”.
- Revisão nativa: 4 bridges de Conteúdos removidas; jornada, aviso de aprovação e
  reparo de imagens passaram para o componente nativo (PR #3773).

## 3. Fase 2 — estado único
- Contrato `deriveOperationalState`/`derivePieceAction` + `transitionPiece` (PR #3779).
- Endpoints `GET /marketing/pieces`, `GET /marketing/pieces/:id`,
  `POST /marketing/pieces/:id/transition` (PRs #3788/#3795).
- Fila usa a ação do contrato para habilitar aprovação (PR #3781).
- Rota própria de revisão `/marketing/revisao/:id` (PR #3785).
- Claim no retry fecha o último produtor paralelo (PR #3786).
- Eventos de funil e de produção (`marketing.*`) (PRs #3788/#3790).
- Painel “Diagnóstico do Marketing”: funil, tempo médio, top motivos, peças com falha
  (PR #3795).

## 4. Copy e criativo
- Revisão usa a copy gerada pela IA (headline/texto/CTA) (PR #3797).
- Botão “Gerar texto com IA” + rota `ai-copy` (PR #3801).
- Texto e marca gravados no MP4 (outra frente, #3802).

## 5. CTA, canais e atribuição
- P1: CTA com destino resolvido (WhatsApp/LP/site) + UTM; revisão mostra o destino
  (PR #3805). Link + UTM na publicação orgânica (PR #3806).
- P2: playbook por canal com validação e avisos (PR #3808); enforcement na publicação
  (PR #3809).
- P3: atribuição peça → lead → negócio por `utm_content` (PR #3810).

## 6. Validação
- Builds: API e frontend **EXIT 0** em todos os lotes.
- Testes: `vendor-brain` **51/51** (execução, estado, CTA, playbook); funil **7/7**.
- Produção: backend `808b946a` em homolog+prod (healthcheck OK); frontend
  `index-local-DDuQbog0.js` com “Destino:”, “Ajustes necessários para o canal”,
  “Peças que geraram negócios”.

## 7. Pendências reais
- **TikTok Ads / LinkedIn Ads**: exigem conector/conta e decisão comercial.
- **Teste de usabilidade** com 2–3 usuários (roteiro no PLANO-MELHORIA).
- **Validação funcional** de uma publicação real com link/UTM e de um lead atribuído.
- Migrations do ALINHA-01 seguem pendentes de aplicação (fora deste escopo).

## 8. Estado final
Funil de Marketing com um estado por peça, revisão nativa, produção com claim único,
copy gerada pela IA, CTA com destino e UTM, playbook de canais e atribuição por peça.
Código na `main`; deploy automático da Contabo ativo.
