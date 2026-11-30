# MKT-ADS-USABILIDADE — leitura da segmentação e fricções da tela de Anúncios

Atualização: 2026-11-30. Branch: `feat/mkt-ads-usabilidade` (base `origin/main` `3bcbcb427`).
Estado: **implementado e validado tecnicamente** (build + testes). Deploy depende do ciclo automático da Contabo.

## 1. Motivo

Pergunta do solicitante: *"ainda precisamos desenvolver algo a mais para entregar a
melhor usabilidade da ferramenta?"* — auditoria da tela de Anúncios a partir dos prints
reais e do código. Fricções encontradas:

| Fricção | Efeito |
|---|---|
| Segmentação exibida como um parágrafo único com 14 campos | parede de texto, impossível revisar antes de aprovar |
| Rótulos do plano vazando como palavra-chave (`Extensões/ativos 5: …`) | parece defeito; termo não serve para pesquisa |
| Bloco “Como colocar um anúncio no ar” aberto sempre | empurra as campanhas para baixo |
| Métricas zeradas sem explicação | usuário não sabe se está quebrado ou sem veiculação |

## 2. Entregue

| # | Entrega | Arquivo |
|---|---|---|
| F1 | **Segmentação legível**: o resumo vira linhas `rótulo: valor` (6 principais na tela) e o restante em “Ver o briefing completo (N)” recolhido. Mesmo dado salvo, sem parede de texto. | `artifacts/frontend/src/lib/audience-summary.ts`, `artifacts/frontend/src/pages/Ads.tsx` |
| F2 | **Palavra-chave sem rótulo vazado**: termos com `:` ou `·` são descartados ao montar o plano de segmentação (não são termos de pesquisa). | `artifacts/api-server/src/services/ad-audience-plan.ts` |
| F3 | **Ajuda recolhível** por padrão: as campanhas ganham o espaço de cima. | `artifacts/frontend/src/pages/Ads.tsx` |
| F4 | **Estado vazio explícito**: sem campanha ativa e sem gasto, aparece a explicação do que fazer (criar → gerar criativo → publicar pausada → ativar). | idem |

## 3. Validação

| Verificação | Resultado |
|---|---|
| `vitest` leitura da segmentação (rótulos, dois-pontos no valor, repetição, texto solto) | **4/4 OK** |
| `vitest` higiene de palavra-chave (rótulo vazado não vira termo) | **OK** (4/4 no arquivo) |
| `node build.mjs` | **EXIT 0** |
| `vite build` | **EXIT 0** |
| Gate `tsc` | 657 erros **pré-existentes** de dependência; **0** nos arquivos do lote |

Builds e testes executados em worktree limpo sobre `origin/main` (não no worktree
compartilhado), para garantir que a mudança convive com os lotes já mergeados.

## 4. O que ainda falta para “melhor usabilidade” (priorizado)

| Prioridade | Item | Por quê |
|---|---|---|
| **P1** | Capa da campanha **automática ao aprovar** (hoje é botão) | campanha aprovada nunca deveria nascer sem identidade visual |
| **P1** | **Progresso das ações** na campanha: “23 em produção” sem detalhe | usuário não vê o que está pronto, o que falta e o que travou |
| **P2** | **Checklist de publicação** (criativo aprovado → publicar pausada → ativar) no card | evita dúvida sobre o próximo passo e sobre gasto |
| **P2** | **Teste A/B de criativos** (2–3 variações + leitura de resultado) | decisão de criativo hoje é “no achismo” |
| **P3** | **Vídeo no anúncio** (schema + Media Engine + envio Meta) | formato que hoje não existe no fluxo |
| **P3** | **Garantir entrega da imagem** no Google/Meta (validação em homologação) | mídia existe no criativo, mas a publicação atual não foi alterada |

## 5. Fora do escopo deste lote

- Nenhuma mudança no fluxo de publicação/ativação.
- Nenhuma migração de banco.
