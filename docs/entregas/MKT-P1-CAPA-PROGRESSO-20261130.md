# MKT-P1 — capa automática na aprovação e progresso das ações

Atualização: 2026-11-30. Branch: `feat/mkt-p1-capa-progresso` (base `origin/main` `18eab78e1`).
Estado: **implementado e validado tecnicamente** (build + testes). Publicação depende do ciclo automático da Contabo.

## 1. Escopo autorizado (P1 do lote anterior)

1. **Capa automática ao aprovar** a campanha — campanha aprovada não nasce sem
   identidade visual.
2. **Progresso das ações** — “23 em produção” não dizia o quê, o que falta e o
   que está atrasado.

## 2. Entregue

| # | Entrega | Como funciona |
|---|---|---|
| F1 | **Capa da marca na aprovação** | Ao aprovar o planejamento, campanha sem capa recebe uma capa 1536×1024 gerada localmente (`sharp`): gradiente da cor primária do tenant + logo quando existe + nome curto da campanha. Gravada em `/objects/tenants/<tenant>/generated/...`. **Sem custo de IA.** |
| F2 | **Capa nunca vazia na tela** | Enquanto não houver imagem, o card mostra a capa de marca em gradiente com as iniciais da campanha (CSS, instantâneo, inclusive para planos já aprovados antes desta mudança). |
| F3 | **Capa por IA continua sendo upgrade** | Botão “Gerar com IA / Gerar outra” segue disponível e é o caminho para uma foto real; a capa da marca é o padrão. |
| F4 | **Painel “Em produção agora (N)”** | Mostra as 3 próximas ações em produção, canal, data e quantas estão **atrasadas** em relação à data planejada. |
| F5 | **Ações agrupadas por etapa** | A lista de detalhes agora separa **Em produção**, **A preparar** e **Publicadas**, com badge **“atrasada”** por item e contagem por grupo. Botão passa a dizer “Ver N ações”. |

## 3. Validação

| Verificação | Resultado |
|---|---|
| `vitest` capa da marca (JPEG 16:9, cor inválida, rótulo vazio, logo indisponível) | **3/3 OK** |
| `node build.mjs` | **EXIT 0** |
| `vite build` | **EXIT 0** |
| Gate `tsc` | 657 erros **pré-existentes** de dependência; **0** nos arquivos do lote |

Builds e testes executados em worktree limpo sobre `origin/main`.

## 4. Limites conhecidos

- Planos **já aprovados** não são reprocessados: recebem a capa de marca visual
  (CSS) na hora; para gravar o arquivo, reaprovar o planejamento ou usar
  “Gerar com IA”.
- A aprovação agora faz a composição de N capas (uma por campanha sem capa):
  custo de CPU local, ordem de ~100 ms por campanha, sem chamada externa.
- Nada muda no fluxo de publicação/ativação.

## 5. Próximos (P2/P3, não incluídos)

P2: checklist de publicação no card; A/B de criativos.
P3: vídeo no anúncio (schema + Media Engine + Meta); validar entrega de imagem
na publicação Google/Meta.
