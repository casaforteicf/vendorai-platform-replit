# C6 — Dashboard com métricas (operações Vendi)

- **Rota:** `/vendi/operacoes`
- **Perfil:** administrador do tenant
- **Config:** `design.config.json` → `C6`
- **Estados:** default, carregando (skeleton), tema escuro
- **Viewports/temas:** 360 / 768 / 1440 px × claro e escuro

## Dados de teste

- Tenant com operações e indicadores no período padrão.
- Período sem dados para verificar vazio de métrica (não confundir com erro).

## Passos

1. Abrir `/vendi/operacoes`.
2. Capturar a visão carregada.
3. Recarregar com cache limpo e capturar o skeleton.
4. Alternar para escuro e repetir.
5. Trocar o período para um intervalo vazio e capturar.

## Critérios por dimensão

| Dim. | O que observar |
|---|---|
| D1 | cores de série, grade e fundo de gráfico vêm de token |
| D2 | `Card`, `Skeleton`, `Empty`; sem card de KPI local |
| D3 | título + período + ação principal sem rolar |
| D4 | skeleton, vazio de período, erro de carga, sem permissão |
| D5 | seletor de período com rótulo |
| D6 | gráfico tem alternativa textual; contraste; alvos ≥ 44 |
| D7 | cards empilham em 360 sem corte; gráfico legível |
| D8 | página de módulo, sem "Voltar"; nomes iguais ao menu |

## Âncora visual

- Status: não capturada no D-01.
- Destino: `docs/design/evidencias/atual/C6-<viewport>-<tema>.png`.
- Commit de referência: o do `manifest.json`.

## Fora de escopo

Cálculo dos indicadores e exportação de relatório.
