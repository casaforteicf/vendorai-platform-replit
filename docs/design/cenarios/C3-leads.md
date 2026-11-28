# C3 — Lista com filtros (CRM)

- **Rota:** `/leads`
- **Perfil:** gestor de CRM com permissão de leitura e edição
- **Config:** `design.config.json` → `C3`
- **Estados:** default, vazio por filtro, seleção em lote
- **Viewports/temas:** 360 / 768 / 1440 px × claro e escuro

## Dados de teste

- Tenant com 20+ leads em estágios diferentes.
- Filtro que retorna zero resultados (ex.: nome inexistente).
- Ao menos dois leads selecionáveis para a barra de ações em lote.

## Passos

1. Abrir `/leads`.
2. Capturar a lista populada.
3. Aplicar filtro sem resultado e capturar o vazio.
4. Selecionar dois itens e capturar a barra de ações.
5. Em 360, verificar a transformação de tabela para card/rolagem interna.

## Critérios por dimensão

| Dim. | O que observar |
|---|---|
| D1 | cores de linha, status e seleção vêm de token |
| D2 | `Table`, `Badge`, `Empty`, `Button`; sem tabela ou badge local |
| D3 | título "Leads" + ação primária (novo lead) sem rolar |
| D4 | carregando (skeleton de linhas), vazio real, vazio por filtro, erro de carga, sem permissão |
| D5 | filtros com rótulo; erro de busca junto ao campo |
| D6 | teclado alcança filtros e linhas; foco visível; alvos ≥ 44 |
| D7 | 360 sem corte; rolagem horizontal apenas dentro da tabela |
| D8 | "Voltar" ausente (página de módulo); nomes iguais ao menu |

## Âncora visual

- Status: não capturada no D-01.
- Destino: `docs/design/evidencias/atual/C3-<viewport>-<tema>.png`.
- Commit de referência: o do `manifest.json`.

## Fora de escopo

Regras de distribuição, importação e detalhe do lead (C4).
