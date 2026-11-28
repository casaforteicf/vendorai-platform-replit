# C5 — Formulário com validação (proposta)

- **Rota:** `/propostas` (criação) e `/propostas/:id` (edição)
- **Perfil:** vendedor com permissão de orçamento
- **Config:** `design.config.json` → `C5`
- **Estados:** default, erro de validação, saída com alterações não salvas
- **Viewports/temas:** 360 / 768 / 1440 px × claro e escuro

## Dados de teste

- Cliente e itens de catálogo disponíveis no tenant.
- Proposta existente em rascunho para o modo edição.

## Passos

1. Abrir `/propostas` e iniciar uma proposta.
2. Capturar o formulário vazio.
3. Submeter sem preencher os obrigatórios e capturar os erros.
4. Alterar um campo e tentar sair pela navegação — deve haver confirmação.
5. Repetir em `/propostas/:id` no modo edição.

## Critérios por dimensão

| Dim. | O que observar |
|---|---|
| D1 | campos, borda de erro e foco vêm de token |
| D2 | `Input`, `Field`, `Button`, `Dialog`; sem campo ou modal local |
| D3 | título + ação "Salvar/Enviar" visível sem rolar |
| D4 | salvando, erro de validação, erro de servidor, estado salvo |
| D5 | rótulo persistente, erro junto ao campo, confirmação de saída, destrutiva confirmada |
| D6 | Tab na ordem visual; erro anunciado; alvos ≥ 44 |
| D7 | 360 sem corte; teclado não cobre o campo ativo |
| D8 | "Voltar" para a lista de propostas; PT-BR simples nos rótulos |

## Âncora visual

- Status: não capturada no D-01.
- Destino: `docs/design/evidencias/atual/C5-<viewport>-<tema>.png`.
- Commit de referência: o do `manifest.json`.

## Fora de escopo

Cálculo de preço, PDF/print e assinatura.
