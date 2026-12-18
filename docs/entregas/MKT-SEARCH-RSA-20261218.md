# MKT-SEARCH-RSA-20261218 — Produção de anúncio de pesquisa

- Lote: MKT-SEARCH-RSA-20261218 · versão 1 · 18/12/2026.
- Branch: `fix/mkt-search-rsa-20261218` · base main 383da99b1.
- Objetivo: recuperar falhas do Search Ads no Plano de Mídia AJ Thermas e demais tenants, sem publicação e sem verba.
- Diagnóstico: executor reutilizava gerador de LinkedIn, inclusive seleção de fotos hoteleiras, e depois importava textos sem limites RSA. A rota de anúncios gravava campanha e criativo separadamente. Causa da exceção real de produção ainda não confirmada: o MCP de status não expõe logs do container.

## Implementação

- Geração dedicada no contexto de plano validado, com provedor existente e fallback; não chama geradores de redes sociais, fotos ou aplicação de marca. Mantém armazenamento textual legado para compatibilidade da fila e identifica o formato real em searchAdDraft/contextAudit.
- Contrato RSA com mínimo 3 títulos (30 caracteres), 2 descrições (90 caracteres) e termos de pesquisa distintos (até 80 caracteres); sem cortar textos longos nem inventar URL. Termos persistidos no audiencePlan.
- Reaproveita texto RSA já salvo por tenant/plano/campanha/peça, inclusive após falha de materialização. Criação de campanha + versão de criativo com transação e trava por tenant/item; preserva campanha aprovada ou publicada. Rascunho a zero; não chama autopatrocínio. Duplicatas legadas sem vínculo de calendário precisam de inspeção manual.
- Reutiliza o resolvedor de destino do publisher; se ainda faltam URL ou integração de formulário nativo, preserva o rascunho e exibe pendência. Resolução não confirma publicação/alcance da URL em rede. Validação de formato RSA antes do envio ao Google.
- Produção e nova tentativa compartilham o mesmo executor e o usuário pode selecionar uma falha ou reprocessar todas.
- Alterações: `lib/search-ad-draft.ts`, `lib/search-ad-draft.test.ts`, `lib/adContentGenerator.ts`, rotas `content.ts` e `ads.ts`, `services/google-ads-campaign-publish.ts` no API server; `MediaPlanAutoProductionBridge.tsx` e `MediaPlanFailedRetryBridge.tsx` no frontend.

## Evidência e estado

- Node 24: 8/8 asserções do contrato RSA passaram (mesmo conjunto do teste Vitest); análise sintática dos seis arquivos .ts alterados passou com stripTypeScriptTypes/SourceTextModule.
- Não havia checkout do monorepo, nem dependências no workspace. Clone direto indisponível. Vitest, typecheck completo, build API/frontend, teste integrado de retry e homologação Contabo estão pendentes; não são equivalentes às asserções de contrato. Branch isolada para solicitar validação no operador Contabo, sem merge automático.
- Não houve criação de anúncio, publicação, gasto, alteração de DB ou deploy da produção. Promoção depende dos gates operacionais e de validação do SHA exato.
- Próximo passo: validação isolada do PR, observar logs e reproduzir Search Ads em tenant de teste; confirmar que 1 item cria apenas 1 campanha, texto RSA e destino revisável, executar retomada e só então promover o lote.
