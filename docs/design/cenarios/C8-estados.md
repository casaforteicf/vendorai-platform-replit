# C8 — Estados transversais

- **Rota:** `/tad` como âncora, com observação nas telas de C1–C7
- **Perfil:** variados (anônimo, admin, papel restrito)
- **Config:** `design.config.json` → `C8`
- **Estados:** vazio, erro, sem permissão, desabilitado, carregando
- **Viewports/temas:** 360 / 768 / 1440 px × claro e escuro (reaproveita capturas de C1–C7)

C8 não gera captura própria obrigatória: usa as imagens de C1–C7 e acrescenta as manuais que dependem de condição difícil de reproduzir.

## Matriz estado × tela

| Estado | Tela de prova | Como reproduzir |
|---|---|---|
| Vazio real | `/leads` em tenant novo | usuário de teste sem leads |
| Vazio por filtro | `/leads` com filtro impossível | filtro por nome inexistente |
| Erro de carga | `/vendi/operacoes` | rota de API indisponível no ambiente de homologação |
| Sem permissão | `/admin/financeiro` com papel restrito | usuário de teste com papel de vendedor |
| Desabilitado | `/propostas` em rascunho bloqueado | proposta em revisão/aprovação |
| Carregando | C6 recarregado | cache limpo / rede lenta controlada |

## Passos

1. Capturar cada estado na tela indicada, registrando rota, perfil e condição.
2. Comparar visualmente estados que não podem parecer interativos.
3. Verificar texto: "sem permissão" é diferente de "nenhum item" e de "erro".
4. Registrar cada prova no `manifest.json` (captura de script) ou no campo manual abaixo.

## Registro manual

| Estado | Tela | Resultado | Data | Responsável |
|---|---|---|---|---|
| — | — | — | — | — |

## Critérios por dimensão

| Dim. | O que observar |
|---|---|
| D1 | estados usam token semântico (`--vendor-danger`, `--vendor-text-muted`), não cinza avulso |
| D2 | `Empty`, `Alert`, `Skeleton`, `Button` compartilhados |
| D3 | o estado diz o que aconteceu e qual é a próxima ação |
| D4 | os cinco estados são distinguíveis entre si e de um controle ativo |
| D5 | quando há formulário no estado, erro junto ao campo |
| D6 | estado anunciado (`role="alert"`/`aria-live`); foco não preso |
| D7 | mensagem não corta em 360 |
| D8 | texto em PT-BR simples; não culpa o usuário |

## Âncora visual

- Status: não capturada no D-01.
- Destino: capturas de C1–C7 + registros manuais na tabela acima.

## Fora de escopo

Páginas de erro globais do servidor e manutenção programada.
