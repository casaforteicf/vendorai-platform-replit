# MKT-ANUNCIO-MIDIA — mídia do anúncio: Biblioteca primeiro, troca e remoção

Atualização: 2026-11-30. Branch: `feat/mkt-anuncio-midia` (base `origin/main` `acfedf0bb`).
Estado: **implementado e validado tecnicamente localmente** (build + testes). Sem homologação/publicação — ver bloqueio de deploy no lote `MKT-CAPA-IA`.

## 1. Pedido e diagnóstico

Solicitante: *"os anúncios não deveria criar materiais de mkt completos, tipo imagens,
vídeos, e também usar o que já tem da empresa na biblioteca; depois de gerado, se quiser
trocar a imagem ou vídeo ou excluir."*

Auditoria do que existia:

| Expectativa | Antes |
|---|---|
| Gerar imagem no anúncio | Só no tipo **imagem** (Meta/Display). Anúncio de pesquisa (`rsa_pmax`) era **texto puro** (`imagens: []`). |
| Usar a Biblioteca da empresa | **Não usava.** Só a foto do item de catálogo (`imagemEscolhidaUrl`) escolhida no briefing, ou geração por IA. |
| Trocar a imagem depois de gerado | **Não existia.** Nenhuma rota de mídia do criativo e nenhum botão na tela. |
| Excluir a imagem/vídeo | **Não existia.** |
| Vídeo no anúncio | **Não existe** em nenhum fluxo de anúncio (o criativo só tem `headlines`, `descriptions`, `imagens`). |

## 2. O que foi entregue

| # | Entrega | Arquivo |
|---|---|---|
| F1 | **Biblioteca primeiro na geração**: ao gerar o criativo de imagem sem foto escolhida, o servidor procura imagens da Biblioteca de Mídias do tenant relacionadas ao briefing (produto, público, item). Achou → usa a mídia real e **não gasta imagem de IA**. Não achou → gera por IA. | `artifacts/api-server/src/services/ad-creative-media.ts`, `artifacts/api-server/src/routes/ads.ts` |
| F2 | **Trocar/remover imagem depois de gerado**: `PATCH /ads/creatives/:id/media` (lista de imagens, aceita só mídia interna/Biblioteca). Qualquer troca volta o criativo para **rascunho** — evita publicar texto aprovado com mídia diferente. | `artifacts/api-server/src/routes/ads.ts` |
| F3 | **Gerar outra imagem com IA sem refazer o texto**: `POST /ads/creatives/:id/imagem`. A imagem nova entra na frente e as anteriores ficam para comparação (até 6). | idem |
| F4 | **Tela do anúncio**: bloco “Imagem do anúncio” com miniaturas, **✕ remover** por imagem, **Biblioteca** (seletor de mídia do tenant) e **Gerar com IA / Gerar outra**. Aviso explícito de que mídia real tem prioridade. | `artifacts/frontend/src/pages/Ads.tsx` |
| F5 | Nota de produto: no Google **pesquisa** o anúncio entrega texto; a imagem fica como material da campanha e entra em Performance Max/Display/Meta. | idem |

## 3. Validação executada

| Verificação | Comando | Resultado |
|---|---|---|
| Seleção de mídia da Biblioteca (tokens, relevância, tipo, metadados inválidos) | `vitest run src/services/ad-creative-media.test.ts` | **4/4 OK** |
| Gate de bundle da API | `node ./build.mjs` | **EXIT 0** |
| Build do frontend | `npx vite build --config vite.config.ts` | **EXIT 0** |
| Gate `tsc` | `tsc -p tsconfig.launch-ci.json --noEmit` | **NÃO passou**: 657 erros **pré-existentes** de dependência; **0** nos arquivos do lote |

## 4. O que NÃO foi entregue (e por quê)

- **Vídeo no anúncio**: exige nova coluna no criativo (`videos`), migração,
  geração pelo Media Engine (minutos + custo por vídeo), player na revisão e
  envio pela API da Meta (vídeo é um formato diferente de criativo). É um lote
  próprio, não um ajuste.
- **Publicação das imagens no Google/Meta**: o fluxo de publicação atual não foi
  alterado neste lote; a mídia fica no criativo e continua sendo usada por quem
  já a consome. Testar em homologação antes de prometer entrega na plataforma.
- Sem acesso à Contabo: nenhuma verificação de homologação.

## 5. Próximos passos

1. Publicar este lote (depende do deploy estar destravado).
2. Abrir um anúncio **Meta/Display**, gerar o criativo e conferir que a imagem
   veio da Biblioteca quando existe foto relacionada.
3. Trocar/remover a imagem e confirmar que o criativo volta para “rascunho”.
4. Decidir o lote de **vídeo no anúncio** (schema + Media Engine + publicação).
