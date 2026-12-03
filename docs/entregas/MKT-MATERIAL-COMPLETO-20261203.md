# MKT-MATERIAL-COMPLETO-20261203 — "Gerar material completo com IA" na revisão

- **Lote:** MKT-MATERIAL-COMPLETO-20261203
- **Versão:** v1 (2026-12-03)
- **Origem:** pedido do dono — *"não é só o texto, precisamos gerar todo o material"*
- **Branch:** `feat/mkt-full-material-20261203`
- **Estado:** implementado; **validado apenas em build** (vite EXIT 0). Execução ponta a ponta **não validada** — ver §4.

## 1. Problema

Na tela **Revisão do material**, a IA era três ações espalhadas ("Gerar texto com IA" na coluna
direita, "Gerar capa com IA" na mídia, "Montar vídeo com as fotos" embaixo do preview) e a geração
da mídia **mandava o usuário de volta para a fila de produção**. O material completo nunca era
gerado a partir da revisão.

## 2. O que foi entregue

Novo componente `MarketingMaterialGenerator`, no topo da coluna da peça:

- **Etapas explícitas e com estado real:** Texto → Mídia → Vídeo (este só para formatos de vídeo).
- **Um botão** *"Gerar material completo"* (ou *"Gerar uma nova versão completa"* quando já existe mídia).
- Ordem executada:
  1. `POST /content-calendar/:id/ai-copy` — copy com os **fatos do Perfil da Empresa** e **portão de qualidade**
     (entregue no lote MKT-COPY-QUALIDADE-20261203); se a copy for vazia, a etapa falha e **a mídia não é gerada**.
  2. `POST /content/generate` — gera a peça com o **contexto validado da campanha**
     (headers `x-vendorai-media-plan-id`, `x-vendorai-campaign-id`, `x-vendorai-calendar-item-id`) e as
     referências da Biblioteca.
  3. `PATCH /content/:generationId/design` — aplica headline/apoio/CTA aprovados e a cor da marca sobre a imagem.
  4. `PATCH /content-calendar/:id` — registra `status: gerado` + `contentGenerationId` para a revisão usar o material novo.
  5. Para vídeo: `POST /content-calendar/:id/photo-video` — monta o Reel com as fotos.
- **Bloqueio antes de gastar crédito:** consulta `/marketing/capabilities`; se a IA estiver indisponível,
  o botão fica desabilitado com o motivo e o caminho de configuração.
- **Falha por etapa** com motivo real e botão *"Tentar novamente"*. Nada é publicado: o material volta para revisão.

## 3. Arquivos

- `artifacts/frontend/src/components/marketing/MarketingMaterialGenerator.tsx` (novo)
- `artifacts/frontend/src/components/video/MediaPlanReviewWorkspace.tsx` (integração acima do preview)

Nenhuma alteração de backend neste lote.

## 4. Validação — o que foi e o que NÃO foi feito

| Gate | Resultado |
|---|---|
| `vite build --config vite.config.ts` | **EXIT 0** (1m45s) |
| Execução ponta a ponta (gerar material real) | **NÃO executada** |

Motivo de não executar o fluxo real em homologação: o ambiente de homologação **não tem storage
configurado** (`storage_misconfigured`) nem créditos de IA liberados para uma geração completa, e
AGENTS/CLAUDE proíbem usar produção como ambiente de teste. A validação ponta a ponta depende de
uma execução real no tenant do dono, com o log da API como evidência.

**Riscos conhecidos do fluxo:**
- `/content/generate` exige os três headers de contexto; sem eles responde 422 e a etapa 2 falha com mensagem clara.
- `photo-video` exige fotos na Biblioteca; sem elas, a etapa 3 falha com o motivo (texto e imagem ficam prontos).
- A orquestração é feita no cliente: fechar a aba no meio interrompe o fluxo (a geração já iniciada no servidor continua).

## 5. Próximo passo obrigatório

1. Publicar (merge).
2. O dono executa **uma vez** em um tenant com IA/Storage ativos.
3. Conferir no log da API a sequência: `ai-copy` → `content/generate` → `design` → `photo-video` e os erros, se houver.
4. Só então marcar como **homologado**.

## 6. Atualização

2026-12-03 — painel criado e integrado; aguardando execução real para homologação.
