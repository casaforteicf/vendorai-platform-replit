# Plano — D-01 Fundação e D-02 Baseline

Data: 2026-11-28
Spec: `docs/superpowers/specs/2026-11-27-alinhamento-design-sistema-design.md` (commit `c6f0c6637`)
Branch: `docs/design-01-alinhamento` (worktree `.worktrees/design-01-alinhamento`)
Base: `origin/main` @ `da9289bc4`; `origin/main` avançou para `d0ec087ed` (sem conflito com os arquivos deste lote)

## Resultado esperado

- **D-01:** norma em código (tokens semânticos), contrato dos 12 primitivos, teste de paridade, scripts de auditoria e captura, configuração dos cenários e as 8 fichas. **Nenhuma tela alterada.**
- **D-02:** baseline medido nos 8 cenários, com nota, evidência e prioridade. Se a captura não puder rodar no ambiente, o D-02 é entregue **parcial** com o bloqueio explícito — nunca com nota inventada.

## Ambiente verificado neste checkout

| Fato | Consequência |
|---|---|
| Node `v24.22.2` (strip-types nativo) | scripts `.mjs` podem importar o `.ts` de token sem build |
| sem `node_modules` no worktree | `vitest` não roda aqui; o teste de paridade é escrito e o runner puro é a evidência desta sessão |
| sem Chromium em `/usr/bin` | `design-capture.mjs` é implementado e validado em `--dry-run`; captura real fica para a Contabo |
| credenciais de homologação não disponíveis nesta sessão | nenhuma captura autenticada; estado registrado como pendência do D-02 |

## Tarefas

### T1 — Tokens semânticos
- Criar `artifacts/frontend/src/styles/semantic-tokens.css`: só custom properties.
- Novos semânticos (alias para o que já existe, sem duplicar nome): `--vendor-text`, `--vendor-text-muted`, `--vendor-surface-raised`, `--vendor-danger`, `--vendor-focus`, `--vendor-overlay`, `--vendor-space-1..8`, `--vendor-z-*`.
- `.dark` remapeia **apenas** esses novos nomes.
- Importar em `main.tsx` **antes** de `index.css`.
- **Aceite:** nenhuma propriedade definida duas vezes; nenhuma regra de seletor de página no arquivo; build não depende da ordem de import para resolver valores.

### T2 — Paridade tokens.ts ↔ theme.css
- `artifacts/frontend/src/styles/tokensParity.ts` — leitura e comparação com mapa explícito TS → custom property.
- `tokensParity.test.ts` — teste vitest (roda no gate com dependências instaladas).
- `scripts/design-tokens-parity.mjs` — runner Node para evidência imediata.
- **Aceite:** runner exit 0 no estado atual; erro claro quando um valor é alterado só de um lado.

### T3 — Contrato
- `docs/design/contrato/tokens.md`, `componentes.md`, `EXCECOES.md`.
- 12 primitivos: button, input, field/label, card, table, tabs, dialog, sheet/drawer, badge, alert/toast, empty, skeleton.
- **Aceite:** cada primitivo com propósito, variantes, tamanhos, estados obrigatórios, a11y, quando não usar; nenhum "TBD".

### T4 — Fichas de cenário
- `docs/design/cenarios/C1-login.md` … `C8-estados.md`.
- **Aceite:** rota real, perfil/permissão, dados de teste, passos, 360/768/1440, claro/escuro, critérios por dimensão, âncora visual (estado: não capturada + caminho previsto).

### T5 — Rubrica operacional
- `docs/design/RUBRICA.md`: 8 dimensões, níveis 0–3, teto estrutural, evidência, validade, calibração, agregação.
- **Aceite:** qualquer avaliador consegue pontuar C2 sem consultar o spec; exemplos de 1 vs 2 para D1, D2, D4 e D6.

### T6 — `design.config.json`
- 8 cenários × rota, seletor de espera, viewports, temas, perfil.
- **Aceite:** audit valida a forma do arquivo e falha em cenário sem rota/seletor.

### T7 — `scripts/design-audit.mjs`
- Varredura: cor literal, `rgb()/hsl()`, `!important`, estilo inline em JSX, seletor `.dark` em CSS de feature.
- Saída JSON + Markdown com commit, data, versão, contagem por diretório e top arquivos.
- **Aceite:** roda no repositório, produz relatório reproduzível; ignora `theme.css`, `semantic-tokens.css`, `vendor-brand.css` e assets.

### T8 — `scripts/design-capture.mjs`
- `puppeteer-core` (já no api-server), Chromium por env `DESIGN_CAPTURE_CHROME`, login por env, 8 cenários × 3 viewports × 2 temas, `manifest.json` com hash.
- **Aceite:** `--dry-run` valida config e nomes de saída sem abrir browser; captura real documentada para a Contabo.

### T9 — Registro do lote
- `docs/entregas/D-01-fundacao-design.md` com estados, arquivos, validações, evidências e pendências.

### T10 — Commit
- Commits separados por natureza: `feat(design)` fundação, `docs(design)` contrato/cenários/rubrica, `chore(design)` scripts.
- Sem push/PR nesta execução (não solicitado).

## Validação desta execução

```
node scripts/design-tokens-parity.mjs
node scripts/design-audit.mjs --out docs/design/auditoria-2026-11-28.json
node scripts/design-capture.mjs --dry-run
```

Evidência = comando + exit code + artefato gerado, registrados em `docs/entregas/D-01-fundacao-design.md`.

`vitest` do teste de paridade fica pronto e é executado no gate com `pnpm install` (dependências ausentes neste worktree) — declarado como pendência de validação, não como aprovado.

## Riscos do lote

| Risco | Mitigação |
|---|---|
| `semantic-tokens.css` duplicar nome existente e vencer/ perde r a cascata | só aliases de nomes novos; nenhum `--vendor-primary` redefinido |
| Audit gerar ruído em arquivo legado | relatório por arquivo, sem gate bloqueante; baseline é o número |
| Capture sem browser na Contabo | `DESIGN_CAPTURE_CHROME` explícito; falha vira pendência, não imagem vazia |
| Ficha virar texto genérico | cada ficha referencia rota e seletor do `design.config.json` |

## Fora de escopo (D-03+)

Corrigir telas, migrar hex legado, gate na `main`, Arqdor Studio, mobile nativo.
