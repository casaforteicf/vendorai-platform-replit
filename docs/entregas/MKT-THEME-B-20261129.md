# MKT-THEME-B — Marketing migrado para tokens de tema

Data: 2026-11-29
Branch: `feat/mkt-theme-marketing` (base `main` @ 30cf72b95)

## Entregue
- **29 arquivos** de Marketing (componentes + `ContentHub`) migrados de cores fixas
  para **tokens semânticos**:
  - `bg-white` → `bg-card`; `bg-slate-*` → `bg-muted/*`;
  - `text-slate-*` → `text-foreground`/`text-muted-foreground`;
  - `border-slate-*` → `border-border`;
  - estados âmbar/verde/vermelho/azul → `bg-*-500/10` + texto com variante `dark:`.
- **129 substituições** no total; build **EXIT 0**.
- Protótipo navegável incluído em `prototype/index.html` (referência de identidade).

## O que isso resolve
As telas de Marketing passam a responder ao seletor **Claro/Escuro/Sistema**, sem faixas
claras “estourando” no tema escuro.

## Pendente
- Revisão visual fina (contraste AA, ícones, gráficos) nas telas migradas.
- Demais módulos (CRM, Arábico, etc.): 121 componentes com cores fixas — próximos lotes.
