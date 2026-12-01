# Tipografia e layout — medidas oficiais do Vendor.ai

Vigência: 2026-11-30 · Arquivos-fonte: `artifacts/frontend/src/responsive-type-scale.css` (escala fluida),
`artifacts/frontend/src/ui-standard.css` (tokens de página), `artifacts/frontend/src/mobile-floating-controls.css`
(base rem do mobile).

## 1. Por que existia a sensação de "às vezes pequeno, às vezes bom"

Medição em produção (antes deste lote), contando **todo** elemento que renderiza texto:

| Tela | 1920×1080 | 1366×768 | 390×844 |
|---|---|---|---|
| Dashboard | 49% do texto < 12px | 49% | **85%** |
| Leads | 47% | 47% | 65% |
| Negócios (kanban) | 33% | 33% | 73% |
| Conversas | 58% | 58% | 67% |
| Configurações | 63% | 63% | 72% |
| Usuários | 30% | 30% | 74% |

Histograma no desktop: **32% de todo o texto em 10px**, 12% em 11px, 15% em 12px e só 36% em 14px.
No mobile, ~59% ficava entre 10px e 11px.

Causas encontradas:

1. **2.849 tamanhos fixos minúsculos** no código: `text-[10px]` (1.447), `text-[11px]` (1.181),
   `text-[9px]` (221), além de 7.673 `text-xs` (12px).
2. **Corpo fixo em 14px** (`main.vendor-scrollbar { font-size: .875rem }`) independente do tamanho da tela —
   em monitor grande o texto não acompanhava a largura, em notebook ficava apertado.
3. **Base rem do mobile reduzida para 14px** (`@media max-width:640px { html { font-size:14px } }`),
   encolhendo **todos** os componentes com CSS próprio (que usam `rem`) em 12,5% — daí telas de celular
   com texto de 9,7px.
4. **Tabela de Leads espremida** por um patch (`leads-table-fix.css`) com `table-layout: fixed`,
   `overflow-x: clip` e cabeçalhos de 9–9,5px (inclusive `font-size: 0` + `::after` para abreviar rótulos),
   gerando colisão de colunas no 1366.

## 2. Escala oficial (tokens fluidos)

Tudo em `clamp()` — o tamanho cresce com a viewport entre 390px e 1920px.
**Revisão v2 (30/11/2026):** o usuário pediu "fontes um pouco maior" depois de ver o resultado da v1 —
a escala inteira subiu ~1px (corpo 14,5→15,5 no mobile e 15,5→16,5 no desktop).

| Token | 390px | 1366px | 1920px | Uso |
|---|---|---|---|---|
| `--vendor-type-caption` | 13px | 13,6px | 13,6px | selo, legenda, metadado, `text-[9px]`/`text-[10px]` |
| `--vendor-type-label` | 13px | 14px | 14px | rótulo de tabela, ajuda de campo, `text-[11px]`, `<small>` |
| `--vendor-type-compact` | 13,5px | 14,5px | 14,5px | `text-xs` — base de cards e listas |
| `--vendor-type-body` | 15,5px | 16,5px | 16,5px | corpo, `text-sm`, células de tabela, inputs |
| `--vendor-type-title-sm` | 21,5px | 25,6px | 25,6px | título de seção (`--vendor-font-h2`) |
| `--vendor-type-title` | 26px | 32px | 32px | título de página (`--vendor-font-h1`) |

**Piso absoluto: nenhum texto abaixo de 13px** (desktop e mobile). Corpo nunca abaixo de 15,5px.

### Base rem do mobile

- ≥ 641px: base do navegador 16px (padrão).
- ≤ 640px: `html { font-size: 15.5px }` (era 14px na v1, 15px na v1.5).
- ≤ 380px: `html { font-size: 15px }`.

Motivo: o app usa `rem` em componentes com CSS próprio (configurações, relatórios, sidebar). Reduzir a
base rem encolhia esses componentes sem que ninguém visse na revisão de código.

## 3. Disposição (medidas de layout)

| Medida | Valor |
|---|---|
| Largura máxima de conteúdo | `1440px`; **`1560px` a partir de 1800px** de viewport |
| Gutters laterais | 16px (mobile) · 24px (tablet) · 32px (desktop) · 40px (≥1800) |
| Padding vertical da página | 20px (mobile) · 28px (desktop) |
| Raio de card / controle | 16px / 12px |
| Altura de controle | 40px (48px em toque, via `pointer: coarse`) |
| Alvo de toque mínimo | 24×24px desktop · 40×40px em toque (antes: 12–17px) |
| Medida de linha de texto corrido | `68ch` |

Regra de ouro da disposição: **a coluna de conteúdo nunca comprime o texto** — quando não couber,
tabelas rolam na horizontal dentro do próprio card (o wrapper já tem `overflow-auto`) em vez de
reduzir a fonte.

## 4. Regras por tipo de componente

- **Kanban / cards**: título do card = `--vendor-type-body` (16,5px no desktop) peso 600; metadado = `caption`;
  nunca usar `text-[10px]` para nome de cliente/valor.
- **Tabelas**: cabeçalho = `label` (12.6–13px, peso 650, `white-space: normal`); célula = `body`;
  colunas numéricas com `tabular-nums`; largura mínima por coluna em vez de `table-layout: fixed`.
- **Formulários**: label = `body` (peso 500); texto de ajuda = `label`; erro = `label` + cor semântica.
- **Sidebar / navegação**: item = `body` (peso 500); badge numérico = `caption` com área ≥ 20px.
- **Modais**: título = `title-sm`; corpo = `body`; nunca herdar 10px de tabela.
- **Mobile**: corpo 14.5–15px; inputs com 16px no foco (evita zoom automático do iOS em campos);
  alvos de toque ≥ 40px.

## 5. Como usar no código

```tsx
// ✅ certo
<p className="text-sm">Corpo padrão (15.1–15.5px)</p>
<span className="text-xs text-muted-foreground">Metadado (13.2px)</span>
<span className="text-[10px]">Selo — vira 12.6px automaticamente</span>

// ❌ evitar
<span className="text-[9px]">              // abaixo do piso
<h1 className="text-[24px]">               // tamanho fixo: use .vendor-page-title
<table className="table-fixed">            // comprime colunas: use largura mínima + scroll
```

- `text-[9px]`, `text-[10px]`, `text-[11px]`, `text-xs`, `text-sm` **são remapeados** pelo
  `responsive-type-scale.css`: o call site antigo continua válido, o tamanho final vem do token.
- Para um componente novo, use os tokens (`var(--vendor-type-*)`), não px avulso.
- Nunca aplicar `!important` de fonte em CSS de página: a folha `responsive-type-scale.css` é importada
  por último em `main.tsx` justamente para ser a última palavra em tamanho de texto.

## 6. Como validar (repetível)

O script de auditoria usado neste lote (`/tmp/audit-type.mjs`, reproduzido no registro do lote) abre o app
em navegador headless, com sessão somente leitura, e para cada rota × viewport mede:

- histograma de `font-size` computado de todos os elementos com texto próprio;
- % de texto abaixo de 12px;
- `scrollWidth` vs `innerWidth` (overflow horizontal da página);
- menor alvo de toque (`button/a/[role=button]/input/select/textarea`).

Critérios de aceite: **< 3% de texto abaixo de 12px por tela**, **0px de overflow horizontal da página**,
**alvo mínimo ≥ 28px** (40px em toque).
