# Contrato — tokens de design

Versão: 1 (D-01, 2026-11-28).
Norma: `docs/superpowers/specs/2026-11-27-alinhamento-design-sistema-design.md` §4.

## Hierarquia

| Camada | Onde | Pode conter | Consumido por |
|---|---|---|---|
| Primitivo | `lib/vendor-brand/src/theme.css` e `lib/vendor-brand/src/tokens.ts` | valor bruto de marca (hex, px, fonte) | só a camada semântica |
| Semântico | `artifacts/frontend/src/styles/semantic-tokens.css` | significado (`--vendor-text`, `--vendor-focus`, `--vendor-space-*`) | componentes e telas |
| Componente | `semantic-tokens.css` (só quando necessário) | `--vendor-button-primary-bg` | apenas o primitivo dono |

Direção única: primitivo → semântico → componente. Nunca ao contrário.

## Consumo

- Tela, página e feature usam **apenas** token semântico.
- Primitivo só aparece dentro de `theme.css` / `tokens.ts`.
- Componente novo não cria paleta própria: pede token ao contrato.

## Proibições

1. Cor literal (`#rrggbb`, `rgb()`, `hsl()`) fora de `theme.css`, `tokens.ts`, `semantic-tokens.css` e SVG de asset.
2. `!important` fora de folha legada em migração registrada.
3. Seletor de tema por tela (`.dark .minha-tela`, classe condicionada a tema no componente).
4. Valor avulso de espaçamento/raio em layout novo — use a escala; se a escala não atende, o token nasce na camada semântica.
5. Redefinir nome já existente em outra folha (duas definições do mesmo `--vendor-*` = bug de cascata).

## Escala de espaçamento (situação no D-01)

`--vendor-space-1..6,8` existe hoje em `vendorai-ui2.css`, com valores que **não** seguem a base 4px pura (5 = 20px, 8 = 32px). O D-01 não move nem renomeia essa escala: mover mudaria layout de telas que já a consomem. A consolidação na camada semântica é do D-03, com mapa de equivalência e captura antes/depois — e o audit acusa duplicação se alguém definir o mesmo nome em duas folhas.

## Como adicionar um token

1. O valor existe em mais de uma tela? → token semântico.
2. Nome pelo significado (`--vendor-danger`), não pela aparência (`--vendor-red`).
3. Defina em `semantic-tokens.css` no `:root` e, se houver variação, no `.dark`.
4. Se vier de um primitivo de marca, use `var(--vendor-primitivo)` em vez de repetir o hex.
5. Atualize este contrato e o cenário que comprova o uso.
6. Rode `node scripts/design-audit.mjs` e `node scripts/design-tokens-parity.mjs`.

## Tema escuro

- `.dark` remapeia **somente** tokens semânticos.
- Nenhuma tela declara tema; o tema é do sistema.
- Contraste AA é regra: alterar um token do `.dark` exige checar o par fundo/texto usado pelos cenários.

## Paridade e auditoria

```
node scripts/design-tokens-parity.mjs      # tokens.ts ↔ theme.css; exit 1 se divergir
node scripts/design-audit.mjs --out docs/design/auditoria-<data>.json
```

O teste `artifacts/frontend/src/styles/tokensParity.test.ts` roda no gate com dependências instaladas.

## Compatibilidade

O D-01 não renomeia o que já existe. `--vendor-primary`, `--vendor-canvas`, `--vendor-surface`, `--vendor-muted`, `--vendor-border`, `--vendor-radius-*` e `--vendor-text-*` continuam valendo e alimentam os novos nomes por `var()`. Telas legadas seguem funcionando; a migração é por lote, tela a tela.

## Dívida medida (2026-11-28)

O relatório de auditoria é o retrato do passivo de cor literal e `!important`. Ele não bloqueia merge nesta versão; a nota D1 de cada cenário usa o número do relatório para provar redução.
