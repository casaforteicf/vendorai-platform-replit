# CRM-RESPONSAVEL-LISTA — lista de responsável do novo lead (2026-11-30)

- **Lote:** CRM-RESPONSAVEL-LISTA
- **Versão:** v1 (publicada)
- **Data de abertura/última atualização:** 2026-11-30
- **Solicitante:** Marcos Reisdorfer (relato do tenant Krafht — usuária Edinara Krasnievicz, `edi@krafht.com.br`)

## Objetivo

Esclarecer e blindar o seletor **Responsável** do cadastro de lead: o relato era "marquei *Pode receber
leads e aparecer como responsável* na Edi, mas a opção dela não aparece ao cadastrar o lead".

## Diagnóstico (evidência real, não inferência)

1. **Dado de produção conferido direto no Postgres** (`vendorai-prod-db`, read-only):
   `Edinara Krasnievicz` está `active = true`, `lead_assignment_enabled = true`, `user_function = outro`,
   tenant `251bd295-39f9-49bf-a12b-4b3e3d763798` (Krafht).
2. **API de produção conferida** (`GET /api/tenants/251bd295-.../users` com sessão `tenant_admin`):
   retorna **12 usuários ativos**, incluindo a Edinara → status 200.
3. **Build que está no ar conferido** (`/var/www/vendorai-app/releases/<sha>` e o chunk
   `NewLeadDialog-local-*.js` publicado): a lista manual já era `activeUsers` (todos os ativos) — o
   filtro por "quem recebe leads" foi removido no commit `e12eb83e3` (05/10/2026).
4. **Reprodução em navegador headless (produção, somente leitura)** com sessão do admin do tenant:
   ao abrir o campo **Responsável** no "Novo lead", a lista traz 13 opções e a **Edinara é a 2ª**.
   Ou seja: **não havia bug de listagem**; o check em *Distribuição* não controla a lista manual.

Conclusão: a confusão nasce do desenho da tela — (a) o check promete "aparecer como responsável",
(b) a lista não distinguia quem entra no rodízio automático de quem só pode ser escolhido à mão,
(c) se a consulta da equipe falhasse, o campo ficava **silenciosamente vazio** (só
"Nenhum usuário ativo disponível"), e (d) com 12+ usuários o popup abria mais estreito que o campo,
com barra de rolagem horizontal.

## Escopo autorizado

Melhorias de clareza e robustez no seletor **Responsável** do `NewLeadDialog` e no texto do check da aba
**Distribuição** (`Usuarios`). **Sem** mudança na regra de atribuição (manual continua listando todos os
usuários ativos; automático continua exigindo elegibilidade).

## Itens concluídos

- Lista manual agrupada: `Recebem leads automáticos` / `Só atribuição manual` / `Inativos (não podem receber)`.
- Usuários inativos passam a aparecer, desabilitados, com rótulo `· inativo` (antes desapareciam sem explicação).
- Estado de carregamento e **erro explícito com "Tentar novamente"** quando a equipe não carrega —
  nunca mais lista vazia silenciosa.
- Popup do seletor passou a ter a largura do campo (sem barra de rolagem horizontal).
- Texto de ajuda do check em *Distribuição* (pt-BR e es) explicando que ele governa **apenas** a
  distribuição automática e não esconde ninguém da escolha manual.

## Arquivos alterados

- `artifacts/frontend/src/components/NewLeadDialog.tsx`
- `artifacts/frontend/src/pages/Usuarios.tsx` (copy pt-BR/es do check)
- `docs/entregas/assets/crm-responsavel-lista/*.png` (evidências)

## Testes / checks (resultado e evidência)

- `pnpm run typecheck` (artifacts/frontend): **já falha na main intocada** (1001 erros pré-existentes: TS6305
  por `lib/api-client-react/dist` não construído, `toast` ausente em páginas de outros módulos etc.).
  Nenhum erro novo apontando as linhas alteradas.
- `pnpm run build` (Vite): **EXIT 0**, `✓ built in 1m 10s`; `audit:bundle` OK em todos os limites críticos.
- `node ./scripts/audit-ui-integrity.mjs`: **GATE já bloqueado na main intocada** com os mesmos números
  (`httpContractHighs 192/170`, `visibleErrorHighs 65/56`, `formButtonHighs 8/0`) — conferido em worktree
  separado de `origin/main`, portanto **sem regressão introduzida por este lote**.
- Validação funcional real: build servido localmente com proxy para a API de produção, sessão do admin do
  tenant Krafht, navegador headless (1280x1000, tema escuro):
  - popup abre com **13 opções**, largura 733px = largura do campo (`scrollWidth = clientW`, sem rolagem horizontal);
  - grupos renderizados (Edinara em "Recebem leads automáticos");
  - seleção de "Edinara Krasnievicz" grava o valor no campo (`triggerText = "Edinara Krasnievicz"`);
  - **zero** erros de console / exceções.

## Publicação

- PR: [#3850](https://github.com/casaforteicf/vendorai-platform-replit/pull/3850) (merge squash)
- Commit na `main`: `4cf5d1101802c298c96b68cfa5a7e888caa9d5e1`
- Deploy automático do frontend (Contabo): `OK 20261130-141201 frontend=1116e9a3d...`;
  release ativo `/var/www/vendorai-app/current -> releases/1116e9a3d...`, chunk
  `NewLeadDialog-local-CuU1kyWa.js` contendo o agrupamento novo.
- Revalidação **na produção** (`https://app.appvendorai.com`, 30/11 10:17 -03, navegador headless,
  somente leitura): 13 opções, Edinara em "Recebem leads automáticos", seleção grava o campo,
  largura 733px = largura do campo, **zero** erros de console.
  Evidências: `prod-lista-agrupada.png` e `prod-edinara-selecionada.png`.

## Impacto e dependências

- Frontend apenas; nenhum contrato de API, schema ou regra de distribuição alterado.
- Não altera quem recebe lead automático nem a validação do backend.

## Situação

| Estado | Situação |
| --- | --- |
| planejado | sim |
| em implementação | concluído |
| implementado | sim |
| validado tecnicamente | sim (build + auditorias + reprodução em navegador, ver acima) |
| homologado | não se aplica — alteração de frontend sem endpoint novo |
| aprovado | pendente de confirmação visual do solicitante |
| publicado | **sim** — frontend `1116e9a3d` em `app.appvendorai.com` (30/11/2026 10:12 -03) |

## Pendências / próximo passo

- Se o solicitante quiser que a Edinara seja **a** responsável padrão (e não apenas uma opção),
  decidir entre: escolher manualmente no cadastro ou configurar território/segmento dela para o rodízio
  automático priorizá-la. Nada disso foi alterado neste lote.
