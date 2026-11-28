# C7 — Tabela densa no mobile (financeiro)

- **Rota:** `/admin/financeiro` (apoio: `/comissoes`)
- **Perfil:** financeiro / administrador
- **Config:** `design.config.json` → `C7`
- **Estados:** default, rolagem interna da tabela, ações por linha
- **Viewports/temas:** 360 / 768 / 1440 px × claro e escuro

## Dados de teste

- Tenant com lançamentos em aberto e pagos no período.
- Filtro de período e status disponíveis.

## Passos

1. Abrir `/admin/financeiro`.
2. Capturar a tabela em 1440 e em 360.
3. Rolar a tabela horizontalmente em 360 e verificar se a página fica parada.
4. Abrir as ações de uma linha e capturar.
5. Repetir com `/comissoes` para comparar a mesma família de tela.

## Critérios por dimensão

| Dim. | O que observar |
|---|---|
| D1 | status financeiro (aberto/pago/atrasado) usa token semântico, não cor avulsa |
| D2 | `Table`, `Badge`, `Button`, `DropdownMenu`; sem tabela local |
| D3 | título + filtro de período + ação de exportar sem rolar |
| D4 | carregando, vazio de período, erro de carga, sem permissão |
| D5 | filtros rotulados; ação destrutiva (estorno/cancelamento) confirmada |
| D6 | teclado alcança linhas e ações; alvos ≥ 44 no toque |
| D7 | rolagem só dentro do contêiner; nada cortado em 360 |
| D8 | página de módulo; valores e rótulos em PT-BR |

## Âncora visual

- Status: não capturada no D-01.
- Destino: `docs/design/evidencias/atual/C7-<viewport>-<tema>.png`.
- Commit de referência: o do `manifest.json`.

## Fora de escopo

Conciliação, fechamento e relatórios contábeis.
