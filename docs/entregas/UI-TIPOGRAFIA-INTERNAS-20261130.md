# UI-TIPOGRAFIA-INTERNAS — telas internas de módulo e detalhe (2026-11-30)

- **Lote:** UI-TIPOGRAFIA-INTERNAS (3º passe do lote UI-TIPOGRAFIA)
- **Versão:** v1 (publicada)
- **Solicitante:** Marcos Reisdorfer ("sim pode receber leads sim, e também pode editar as telas internas")

## Objetivo

Fechar a varredura iniciada nos lotes UI-TIPOGRAFIA (#3861) e UI-TIPOGRAFIA-MÓDULOS (#3869/#3875):
auditar as **telas internas** (detalhe, cadastro, listas secundárias) de CRM e módulos, que não estavam
na amostra de rotas de entrada.

## Rotas auditadas × 4 viewports

`/leads/:id`, `/trabalho/:dealId`, `/contacts-nonleads`, `/pipeline-operacional`,
`/pipeline-relacionamento`, `/catalogo`, `/comissoes`, `/entregas`, `/configuracoes/analise`,
`/configuracoes/integracoes`, `/hotelaria/restaurante/{custos,compras,estoque,receitas,equipe,revisao-demanda}`,
`/marketing/instagram`, `/praca/rodadas`, `/beauty/servicos`, `/supermercado/produtos`,
`/imoveis/visitas`, `/servicos/cadastros` — 22 rotas (55 combinações medidas) — mais 2 rotas de ARQDOR
com sessão do tenant que tem projeto (`/arch/projetos/:id`, `/arch/studio`).

## Desvios encontrados e corrigidos

| Onde | Problema | Correção |
|---|---|---|
| `/comissoes` | **31% do texto abaixo de 12px** — todo `<small>` herdava 0,8em do navegador (11,2px) | regra global `small { font-size: var(--vendor-type-label) }` |
| `/leads/:id` | botões só de ícone **12×12px** (editar responsável, chevrons) | piso de 24×24px para botão sem rótulo no desktop (40px em toque) |
| `/hotelaria/restaurante/equipe` | `input[type=checkbox]` nativo **13×13px** | piso de 16×16px |
| ARQDOR `/arch/studio` (tenant com projetos) | chip `.arq-tag` em **11px** | 12px |
| `/catalogo` | checkbox Radix 16px (área clicável no rótulo) | mantido — alvo efetivo é o label |

## Resultado medido

| Ponto | Antes | Depois |
|---|---|---|
| `/comissoes` | 31% < 12px | **0%** |
| `/leads/:id` menor alvo | 12px | **24px** (desktop) / 30px (mobile) |
| `/hotelaria/restaurante/equipe` menor alvo | 13px | **16px** |
| ARQDOR `/arch/studio` (tenant com projetos) | 9% < 12px | **0%** |
| Canvas ARQDOR `/arch/projetos/:id` | 0% (rótulos densos ficam nos painéis internos, carregados sob demanda) | 0% |
| Overflow horizontal | 0 | **0** em todas as rotas |

## Testes / checks

- `pnpm --dir artifacts/frontend run build`: **EXIT 0**; `audit:bundle` dentro dos limites.
- Auditoria pós-correção nas rotas afetadas × 4 viewports: todas em **0% de texto < 12px**, 0 overflow,
  menor alvo 16–32px (o piso de 24px não se aplica a checkbox de 16px, isento pela WCAG 2.5.8 por ter rótulo).
- Evidências: `docs/entregas/assets/ui-tipografia-internas/` (comparativos 1920px de Comissões e detalhe de lead).

## Decisões

- **Canvas do ARQDOR**: os painéis técnicos (render, paleta, camadas) seguem com 8–9px por design; o piso
  global vale fora deles. Medição do canvas deu 0% porque os rótulos densos só montam com o projeto aberto.
- Nenhuma regra de negócio, API ou dado foi alterada.

## Publicação

- PR: [#3886](https://github.com/casaforteicf/vendorai-platform-replit/pull/3886) (merge squash) —
  commit na `main`: `d875511c0cedbf84aeab46b8018811f0c017d33f`.
- Deploy automático do frontend: release `b0ffa1b8c25cbfc6702ad6484d6ffca103368478`
  em `/var/www/vendorai-app/current` (30/11/2026 ~18:25 -03). Regra publicada confirmada no CSS:
  `small{font-size:var(--vendor-type-label);line-height:1.45}`.
- Reauditoria **em produção** (sessão logada, 4 viewports): `/comissoes` 0%, `/leads/:id` 0% com alvo 24px
  (desktop) e 30–32px (tablet/mobile), hotelaria/equipe 16px, catálogo 15–16px (checkbox com rótulo),
  ARQDOR `/arch/studio` 0% (inclui tenant com projetos). **0 overflow horizontal em todas.**

## Pendências

- Telas internas de módulos sem dado no tenant de teste (varejo, farmácia, food, obras) foram auditadas
  apenas em estado vazio; a escala é a mesma, mas volumes grandes podem revelar densidade diferente.
