# MKT-CAP-PANEL-20261202 — "Marketing pronto para rodar" com status real por executor

- **Lote:** MKT-CAP-PANEL-20261202
- **Versão:** v1 (2026-12-02)
- **Origem:** continuação do plano da auditoria de Marketing de 02/12 (itens P1-1/P1-3/P1-8 e backlog P1-4/P1-5)
- **Branch:** `feat/mkt-cap-panel-20261202`
- **Estado:** implementado e validado tecnicamente (vite build). Não publicado.

## 1. Problema que este lote resolve

O plano da CasaForteICF tem 30 ações e **nenhuma saiu de "planejado"**. A auditoria apontou que a tela
não dizia o motivo: o usuário via "Preparando", 30 "a preparar" e 0 em produção, sem saber o que
faltava conectar. O lote anterior (MKT-AUDITORIA-20261202) entregou o endpoint read-only
`/marketing/capabilities`; este lote **usa** esse endpoint na tela.

## 2. O que mudou

O painel **"Marketing pronto para rodar"** (`MarketingReadinessChecklist`, já existente no topo da
visão geral do ContentHub) passou a consumir `/api/tenants/:tenantId/marketing/capabilities` e a
mostrar, item por item, **o executor real e o motivo do bloqueio**:

| Item novo | Fonte |
|---|---|
| IA de texto | `capabilities.text` |
| Imagem com IA | `capabilities.image` |
| Vídeo e Reels | `capabilities.video` |
| Anúncios Meta/Google | `capabilities.ads` |
| WhatsApp | `capabilities.whatsapp` |
| E-mail | `capabilities.email` |

Regras mantidas:

- **A tela não inventa disponibilidade**: `available:false` mostra o `reason` vindo do backend e um
  CTA para o lugar certo (Configurações → Integrações, `/ads`).
- **Falha de leitura não vira "tudo bloqueado"**: se o endpoint responder erro, o painel mantém os
  itens antigos e não fabrica bloqueios.
- Nenhuma ação é executada por este painel (somente navegação).

Também corrigi a grade de 5 para 4 colunas, para os 11 itens não ficarem espremidos.

## 3. Relatório read-only dos "43 assets órfãos" (P1-7 da auditoria)

**Conclusão: não são órfãos.** A consulta em produção (tenant CasaForteICF,
`f437c65b-2178-4cd1-a16c-c3c4f1449752`) mostra:

| Métrica | Valor |
|---|---|
| Imagens no tenant | 69 |
| Imagens geradas | 63 |
| Imagens sem `project_id` | 49 |
| **Imagens geradas sem `project_id`** | **43** (o número da auditoria) |
| Vídeos | 4 (todos com projeto) |

Nos 43 registros, os metadados são **unânimes**:

```
importedFromExistingProposal = 43/43
propostaId                   = 43/43  (3 propostas distintas)
module = "propostas"          = 43/43
propostas existentes         = 43/43  (todas encontradas no mesmo tenant)
intervalo de criação         = 2026-09-29 → 2026-10-22
```

Ou seja: são **43 imagens importadas de 3 propostas antigas**, com vínculo rastreável
(`propostaId`). Elas não têm `project_id` porque **não pertencem a um projeto de mídia** — o vínculo
delas é a proposta.

**Portanto:** nada deve ser religado a projeto. A correção certa é de **métrica/rotulagem** — a
Biblioteca não deveria contá-las como "sem projeto", e sim como "vindas de proposta". Inventar
`project_id` seria criar vínculo falso; é exatamente o que a auditoria proibiu.

### Pendência gerada

- Ajustar a Biblioteca para tratar `module=propostas` como proveniência válida (não como órfão) e
  mostrar o link da proposta. Fica para o lote da Biblioteca/Assets.

## 4. Validação

| Gate | Resultado |
|---|---|
| `vite build --config vite.config.ts` | **EXIT 0** (2m36s) |
| Consulta read-only no Postgres de produção | confirmada (contagens acima) |
| Backend | **não alterado** neste lote |

Não houve necessidade de homologação de container: a mudança é 100% frontend e o gate do deploy do
frontend é exatamente o `vite build` executado aqui.

## 5. Situação

- Implementado: sim. Validado tecnicamente: sim (build). Homologado: pendente de merge (frontend
  não tem ambiente separado; o build é o gate).
- Aprovado/publicado: **não** — aguarda merge do PR.
- Produção: intocada por este lote.

## 6. Atualização

2026-12-02 — lote criado, painel estendido e relatório dos 43 assets concluído.
