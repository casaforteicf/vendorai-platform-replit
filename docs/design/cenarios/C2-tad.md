# C2 — Launcher / central

- **Rota:** `/tad`
- **Perfil:** administrador do tenant
- **Config:** `design.config.json` → `C2`
- **Estados:** default, tema escuro, módulo "em integração"
- **Viewports/temas:** 360 / 768 / 1440 px × claro e escuro

## Dados de teste

- Tenant de homologação com módulos ativos e ao menos um indisponível ("em integração").
- Usuário com papel de administrador para ver a grade completa.

## Passos

1. Autenticar e abrir `/tad`.
2. Capturar default nos 3 viewports.
3. Ativar tema escuro e repetir.
4. Localizar um cartão "em integração" e capturar.
5. Tab até o primeiro módulo e registrar foco/ordem.

## Critérios por dimensão

| Dim. | O que observar |
|---|---|
| D1 | central escura usa token; sem hex local; claro/escuro sem regra por tela |
| D2 | cartões e botões de módulo vêm de `Card`/`Button`; sem variante local |
| D3 | título da central + próxima ação (abrir módulo / buscar) sem rolar |
| D4 | carregando, vazio (sem módulos), erro, sem permissão, "em integração" distinguíveis |
| D5 | não é formulário; se houver busca, rótulo e resultado |
| D6 | foco visível nos cartões; alvos ≥ 44; contraste no escuro |
| D7 | grade não estoura em 360; sem rolagem horizontal |
| D8 | nomes dos módulos iguais aos do menu; rótulo de perfil consistente |

## Âncora visual

- Status: não capturada no D-01.
- Destino: `docs/design/evidencias/atual/C2-<viewport>-<tema>.png`.
- Commit de referência: o do `manifest.json`.

## Fora de escopo

Conteúdo interno de cada módulo; permissões do backend.
