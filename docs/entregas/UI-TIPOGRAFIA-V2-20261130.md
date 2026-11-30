# UI-TIPOGRAFIA-V2 — escala +1px a pedido do usuário (2026-11-30)

- **Lote:** UI-TIPOGRAFIA-V2 (ajuste fino do lote UI-TIPOGRAFIA)
- **Versão:** v2
- **Solicitante:** Marcos Reisdorfer — "precisa do tamanho das fontes um pouco maior"

## O que mudou

Escala fluida recalibrada (~+1px em cada degrau), mantendo o `clamp()` e o piso:

| Token | v1 (390 / 1920) | v2 (390 / 1920) |
|---|---|---|
| caption | 12 / 12,8 | **13 / 13,6** |
| label | 12 / 13 | **13 / 14** |
| compact (`text-xs`) | 12,5 / 13,5 | **13,5 / 14,5** |
| body (`text-sm`) | 14,5 / 15,5 | **15,5 / 16,5** |
| título de página | 24 / 29,6 | **26 / 32** |
| base rem mobile | 15 / 14,5 (≤380) | **15,5 / 15** |

Ajustes de layout necessários para o texto maior (não é só fonte):

- **Card de negócio** (`Deals.tsx`): a dica "Faltam informações — voltar para Qualificado" passou a
  quebrar linha (`whitespace-normal`, altura automática) em vez de estourar a largura do card;
  a linha de orçamento vinculado ganhou `flex-wrap` e largura mínima no título, para "Orçamento"
  não virar "Orçam…".

## Validação

- `pnpm --dir artifacts/frontend run build`: **EXIT 0**.
- Auditoria local (build novo, dados de produção): 32 combinações (8 rotas × 4 viewports) —
  **0 problemas** de legibilidade/overflow, menor alvo de toque 23px.
- Verificação visual: Negócios 1920 e 1366 (dica quebrando linha, orçamento sem truncar),
  Dashboard 390 — evidências em `docs/entregas/assets/ui-tipografia-v2/`.

## Pendências

- Comparativo 1:1 com a v1 precisa do olho do solicitante; se ainda quiser maior, o próximo degrau é
  `--vendor-type-body` para 17px (uma linha) sem tocar nos call sites.
