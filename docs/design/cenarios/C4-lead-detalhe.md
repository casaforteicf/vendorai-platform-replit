# C4 — Detalhe com abas (lead)

- **Rota:** `/leads/:id` (entrada pela lista, primeiro link de lead)
- **Perfil:** gestor de CRM
- **Config:** `design.config.json` → `C4`
- **Estados:** default, troca de aba, registro inexistente
- **Viewports/temas:** 360 / 768 / 1440 px × claro e escuro

## Dados de teste

- Lead existente com histórico, tarefas e ao menos uma proposta vinculada.
- ID inválido para o estado "não encontrado".

## Passos

1. Abrir `/leads` e clicar no primeiro lead (o script resolve o link).
2. Capturar a visão default.
3. Alternar entre duas abas e capturar.
4. Abrir a mesma URL em aba nova e usar "Voltar" — deve ir para `/leads`, não para o histórico.
5. Abrir um ID inexistente e capturar o estado.

## Critérios por dimensão

| Dim. | O que observar |
|---|---|
| D1 | superfícies, bordas e aba ativa vêm de token |
| D2 | `Tabs`, `Card`, `Badge`, `Button`; sem aba local |
| D3 | nome do lead + ação primária (editar/avançar) sem rolar |
| D4 | carregando, erro de carga, não encontrado, sem permissão, abas vazias |
| D5 | edição inline com rótulo e erro junto ao campo |
| D6 | foco no "Voltar", setas entre abas, alvos ≥ 44 |
| D7 | 360 sem corte; abas roláveis sem quebrar título |
| D8 | "Voltar" com destino `/leads` explícito; nome do lead no título |

## Âncora visual

- Status: não capturada no D-01.
- Destino: `docs/design/evidencias/atual/C4-<viewport>-<tema>.png`.
- Commit de referência: o do `manifest.json`.

## Fora de escopo

Edição de proposta (C5), automações e histórico completo.
