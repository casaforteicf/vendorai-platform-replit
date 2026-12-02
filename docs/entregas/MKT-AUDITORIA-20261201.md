# MKT-AUDITORIA-20261201 — telas do Marketing: suficiência, prática e o que melhorar

- **Data:** 2026-12-01
- **Escopo:** módulo Marketing (planejamento de mídia, produção de conteúdo, biblioteca, anúncios, publicação, medição)
- **Método:** leitura do roteamento, da navegação e do código de cada tela; nada de opinião genérica — cada achado aponta arquivo/linha.
- **Estado:** auditoria concluída · **itens 1, 2, 4 e 5 publicados em 2026-12-02** · item 3 (calendário) publicado como leitura; falta arrastar para reagendar

## 1. Inventário: o que existe hoje

| # | Tela | Rota | Código | Papel |
|---|---|---|---|---|
| 1 | Produção de conteúdo | `/content` | `ContentHub.tsx` (689) + `ContentProductionQueue.tsx` (1870) | jornada do lote, fila, aprovação, resultados |
| 2 | Plano de mídia | `/marketing/plano-de-midia` | `PlanoMidia.tsx` (719) | estratégia, campanhas, canais |
| 3 | Biblioteca de mídias | `/midias` | `MediaLibraryV2` + catálogo de produtos/projetos | referências reais da IA |
| 4 | Anúncios | `/ads` | `Ads.tsx` (1509) | mídia paga |
| 5 | Instagram | `/marketing/instagram` | `MarketingInstagram.tsx` | conexão, próximas publicações |
| 6 | Facebook Marketplace | `/marketing/facebook-marketplace` | — | integração de catálogo |
| 7 | Revisão de peça | `/marketing/revisao/:id` | `ReviewPage.tsx` | aprovação individual |
| 8 | Analytics/atribuição | `/analytics` + `MarketingResultsSummary` dentro do hub | `Analytics.tsx` (1090) | resultado comercial |
| 9 | Campanhas | `/campanhas` | `CampanhasHub.tsx` | entrada para plano/anúncios |

Cobertura de funil: **planejar → produzir → revisar → publicar → medir** está toda mapeada em tela. Não falta etapa; falta **costura**.

## 2. O que está bom (e deve ser preservado)

- **Playbook por canal/formato** com teste unitário (`media-channel-functions.ts`): Reels ≠ Carrossel ≠ Stories ≠ E-mail.
- **Aprovação em lote existe** — `Selecionar todos` + `Aprovar selecionados` (`ContentProductionQueue.tsx:1481-1583`). A hipótese de "20 cliques" estava errada.
- **Referências reais** (fotos/vídeos do tenant) com prioridade sobre material genérico.
- **Biblioteca de mídias rica**: catálogo de produtos, projetos e produtos internos no mesmo lugar.
- **Quota e custo de IA** visíveis (32/200) e liberação de lote com permissão explícita (`canReleaseMarketingBatch`).

## 3. Achados (com evidência)

### P0 — navegação esconde metade do módulo
O grupo **Marketing** da sidebar monta os links filtrando por `ui20ServiceForPath`, mas `Conteúdo`, `Plano de mídia` e `Anúncios` **não têm entrada de menu** (`SidebarLayoutLegacy.tsx:471` é a única de `/analytics`). Chega-se a `/content` e `/ads` apenas por links cruzados (`ConfiguracoesLegacy.tsx:4403`, `MarketingInstagram.tsx:269`, `ContentHub.tsx:362`).
**Efeito:** quem está em Marketing não vê produção de conteúdo nem plano de mídia no menu — e a tela principal do trabalho fica a 3 cliques de distância, quando aparece.

### P0 — não existe visão de calendário
O plano gera `dataAgendada` + `horario` por ação (`ContentProductionQueue.tsx:96,1167`), mas não há calendário/mês/semana em nenhuma tela (`grep` por "Calendário" em `ContentHub`/`ContentProductionQueue` = 0).
**Efeito:** 100 ações planejadas viram uma lista; ninguém enxerga buraco de pauta, concentração de posts no mesmo dia ou choque com data comercial.

### P0 — publicação sem tela própria
A tela avisa "as peças aprovadas ficam aguardando publicação manual" e a fila **não tem ação de publicar/agendar** (só filtros de status). A publicação aparece na página do Instagram ("Próximas publicações") e via `social-publications`.
**Efeito:** peça aprovada para Facebook/LinkedIn/e-mail não tem botão óbvio de saída; o operador precisa saber que existe outra tela.

### P1 — um gancho para 100 peças
`content-calendar.ts:186` usa `pilaresConteudo[0]` como mensagem única, e `fallbackTitle()` propaga essa frase para YouTube, e-mail, LinkedIn, Instagram, Facebook, TikTok e blog (`content-calendar.ts:113-126`). O pilar por peça é calculado (`mediaActionFunction`) e descartado.
**Efeito:** o lote sai repetitivo — o problema que abriu esta auditoria.

### P1 — plano de mídia quase somente leitura
`PlanoMidia.tsx` (719 linhas) não expõe edição de campanha/canal/quantidade: o ajuste fino depende de gerar outro plano.
**Efeito:** qualquer correção de estratégia descarta o planejamento anterior.

### P1 — banner de aviso com classe inválida
`ContentProductionQueue.tsx:1473` usa `border-amber-500/30/30 bg-amber-500/15/10` (barra dupla) e `dark:text-amber-200` repetido 3× — mesma família de bug corrigida na tela de Escalas. O aviso "N conteúdos aguardando aprovação" fica **sem borda e sem fundo**.

### P2 — resultado não volta para a peça
`MarketingResultsSummary` e `MarketingAttributionPanel` existem (`ContentHub.tsx:640-643`), mas ficam no fim do hub; a fila não mostra desempenho por peça.
**Efeito:** não se aprende qual ângulo funciona — só o total do período.

### P2 — biblioteca sem taxonomia visível
133 fotos/11 vídeos são usados por correspondência de produto/campanha, mas não há campo de etiqueta/coleção por produto na própria tela.

## 4. Suficiente? Prático?

- **Suficiente em cobertura:** sim — as 5 etapas têm tela.
- **Prático no fluxo diário:** não ainda. Três buracos explicam quase toda a fricção: **menu** (não acho), **calendário** (não enxergo a pauta) e **publicação** (não tenho botão de saída).
- **Funcional no que existe:** sim — produção, aprovação em lote, referências e quota funcionam e têm testes em parte.

## 5. Publicado em 2026-12-02

| PR | Merge | O que entrou |
|---|---|---|
| [#3923](https://github.com/casaforteicf/vendorai-platform-replit/pull/3923) | `0490c7822` | Menu Marketing com Conteúdo, Plano de mídia e Anúncios; classes do banner |
| [#3924](https://github.com/casaforteicf/vendorai-platform-replit/pull/3924) | `882a35c60` | Um gancho por pilar no calendário de conteúdo |
| [#3928](https://github.com/casaforteicf/vendorai-platform-replit/pull/3928) | `9a382d1aa` | Visão de calendário do lote (mensal, leitura, clique abre o editor) |
| [#3926](https://github.com/casaforteicf/vendorai-platform-replit/pull/3926) | `6f81adca` | 238 arquivos com opacidade duplicada e `dark:*` repetido corrigidos |

Verificação em produção: `SidebarLayoutLegacy-local-D9yKJbho.js` traz os três itens
novos do menu, o chunk do `ContentHub` traz a visão de calendário e
`/api/auth/healthz` responde 200 após o deploy do backend.

Pendente: arrastar para reagendar; tela central de publicação por canal; desempenho por peça.

## 6. Prioridade sugerida

| Ordem | Ação | Esforço | Retorno |
|---|---|---|---|
| 1 | Colocar Conteúdo, Plano de mídia e Anúncios no menu Marketing | ~1 h | descobre o módulo inteiro |
| 2 | Botão **Publicar/Agendar** na fila (usa `social-publications` já existente) | 2–3 d | fecha o ciclo sem sair da tela |
| 3 | Visão **Calendário** do lote (dados já existem) | 2–3 d | enxerga pauta e buracos |
| 4 | Título por estágio do funil + rotação de pilares | 0,5 d | lote deixa de repetir |
| 5 | Corrigir as classes do banner | 10 min | aviso volta a aparecer |
| 6 | Edição do plano de mídia | 2 d | não descarta o plano para ajustar |
| 7 | Desempenho por peça na fila | 2 d | decide pelo que funciona |

## 6. O que não foi verificado

- Texto real das 20 peças (banco), desempenho de campanhas e estado das integrações (Instagram/Meta) — exige sessão autenticada.
- Telas de outros verticais que reutilizam os mesmos componentes.
