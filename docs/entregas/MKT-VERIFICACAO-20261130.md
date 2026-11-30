# MKT-VERIFICACAO — pendências fechadas e matriz de verificação

Atualização: 2026-11-30. Branch: `feat/mkt-video-finalizacao` (base `origin/main` `231ba03b8`).
Estado: **implementado e validado por build + 79 testes automatizados**. O que só um humano
com navegador/tenant pode comprovar está marcado na seção 4.

## 1. Pendências fechadas neste lote

| Pendência | Como foi fechada |
|---|---|
| **Capítulos no player** | Botões com `data-vai-chapter` (abertura / como funciona / próximo passo) que fazem seek no vídeo. |
| **Escolha do visitante no fim do vídeo** | O CTA agora mostra até 3 escolhas (“Solicitar orçamento”, “Falar no WhatsApp”) além do botão principal. |
| **Legendas** | WebVTT gerado do **texto do site** (headline + CTA, sem inventar fala) embutido como `<track kind="captions">`, com botão **Legendas ligadas/desligadas**. |
| **CTA por campanha** | `?iv_cta=<seg>` e `?iv_label=<texto>` continuam valendo (link, sem regerar site). |
| **Publicação de vídeo na Meta (contrato)** | `buildMetaVideoData()` extraído e testado: `video_id`, textos, link e CTA (`LEARN_MORE`/`CONTACT_US`). |
| **Migration 578** | Não é executável daqui (sem acesso ao banco). Comando de verificação na seção 5. |
| **Teste real na API da Meta** | Sem conta de teste neste ambiente. Fica como validação humana. |

## 2. Matriz de funções e botões

Legenda: **T** = coberto por teste automatizado · **B** = coberto por build/bundle · **H** = exige clique humano (descrito na seção 4).

### Tela Marketing → Anúncios
| Botão / função | Rota / handler | Evidência |
|---|---|---|
| Criar campanha | `POST /ads/campaigns` | B, H |
| Gerar criativo / Nova variação | `POST /ads/campaigns/:id/gerar-criativo` | B, H |
| Aprovar criativo (único por campanha) | `POST /ads/creatives/:id/aprovar` | B, H |
| Biblioteca (imagem) | `PATCH /ads/creatives/:id/media` | B, H |
| Gerar com IA (imagem) | `POST /ads/creatives/:id/imagem` | B, H |
| Remover imagem/vídeo | `PATCH /ads/creatives/:id/media` | B, H |
| Gerar vídeo com IA (+ trilha) | `POST /ads/creatives/:id/video` | **T** (insumos/modo/trilha, 7) + B |
| Ver resultado por versão | `GET /ads/campaigns/:id/variants` | **T** (marcador de versão, 5) + B |
| Checklist de publicação | `lib/publish-checklist.ts` | **T** (4) |
| Publicar no Google/Meta | `POST /ads/campaigns/:id/publicar` | **T** (spec de vídeo Meta, 2); publicação real = H |
| Ativar / Pausar | `POST .../ativar` / `.../pausar` | B, H |
| Atualizar análise | `POST .../sync` | B, H |
| Segmentação legível | `lib/audience-summary.ts` | **T** (4) |
| Texto sem repetição | `lib/text-sanitizer` + `text-display` | **T** (6 + 3) |

### Tela Marketing → Campanhas (workspace)
| Botão / função | Rota / handler | Evidência |
|---|---|---|
| Gerar capa com IA | `POST /media-plan/:planId/campaigns/:id/cover` | **T** (prompt da capa, 5) + B |
| Biblioteca de capa / Remover | `PATCH /media-plan/:planId` | B, H |
| Capa automática ao aprovar | `ensureCampaignBrandCovers` + `generateCampaignBrandCover` | **T** (3) |
| Em produção / atrasadas / grupos | lógica de `CampanhasHub` | B, H |
| Aprovar planejamento | `PATCH /media-plan/:planId` (`aprovar`) | B, H |

### Gerador de Sites
| Botão / função | Rota / handler | Evidência |
|---|---|---|
| Abrir em nova aba (base/HTTPS) | `site-preview-document` | **T** (7) |
| Painel 2.0 (QA, versões, motion) | `site_generator_preview_toolbar` | **T** (7) |
| Vídeo interativo na página/preview | `interactive-video` | **T** (7) |
| Reanalisar | `GET .../qa` | **T** (toolbar) + H |

## 3. Resultado dos testes (nesta execução)

| Suíte | Resultado |
|---|---|
| API — 11 arquivos (texto, segmentação, copy, canais, mídia da Biblioteca, capa IA, capa da marca, versões, vídeo, spec Meta, player) | **61/61 passando** |
| Frontend — 4 arquivos (text-display, audience-summary, publish-checklist, preview document) | **18/18 passando** |
| **Total** | **79/79** |
| `node build.mjs` | **EXIT 0** |
| `vite build` | **EXIT 0** |
| `tsc` (gate do CLAUDE.md) | 657 erros **pré-existentes** de dependência; **0** nos arquivos dos lotes de marketing |

## 4. O que só um humano comprova (roteiro de 10 minutos)

CRUD que depende de banco + sessão de tenant não é executável neste ambiente. Roteiro:

1. **Anúncios**: criar campanha Meta/Display → gerar criativo → trocar imagem (Biblioteca) → gerar outra com IA → **Gerar vídeo com IA** com “Música automática” → anexar → aprovar.
2. **Variações**: “Nova variação” → V1/V2 aparecem → aprovar V1 → confirmar que V2 volta a rascunho.
3. **Checklist**: publicar pausado → ativar → os 3 passos ficam verdes.
4. **Resultado por versão**: abrir “Ver resultado por versão” (só terá números depois de tráfego com `utm_content`).
5. **Campanha**: aprovar planejamento → capa da marca gerada; “Gerar com IA” troca a capa.
6. **Site**: publicar site com vídeo → abrir a página → CTA aparece no segundo 8 → clicar nos capítulos → **Legendas** liga/desliga → testar `?iv_cta=4&iv_label=Ver%20obras`.

## 5. Verificação da migration (obrigatória)

```
select column_name from information_schema.columns
 where table_name='ad_creatives' and column_name='videos';
```
Vazio ⇒ me avisar: `git revert b069f5596` e aplicar a migration pelo pipeline privilegiado.
