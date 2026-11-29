# MKT-THEME-HEX — Cores neutras em hexadecimal migradas

Data: 2026-11-29
Branch: `feat/mkt-theme-hex` (base `main` @ 71cdb98c9)

## Entregue
- **66 arquivos / 219 ocorrências** de cores neutras em hexadecimal migradas para tokens:
  - `bg-[#f7f7f8]`, `bg-[#F7F9FC]`, `bg-[#081322]` → `bg-background`;
  - `bg-[#0c1523]`, `bg-[#181818]`, `bg-[#171126]` → `bg-card`;
  - `bg-[#16283b]`, `bg-[#20354a]` → `bg-muted`;
  - `text-[#64748B]` → `text-muted-foreground`; `text-[#0B2240]`, `text-[#e8e4f8]` → `text-foreground`;
  - `border-[#CBD5E1]`, `border-[#E5EAF0]` → `border-border`.
- Build **EXIT 0**.

## O que permanece (decisão de design)
As ~225 cores restantes são **paleta de marca** e não neutras:
- dourado `#d8c88d`, `#ffd12a`, `#e9b900`;
- laranja `#ff4b12`;
- fundos escuros de tabela `#181818`/`#171126` usados com texto dourado.

Essas telas (escala A&B / Arqdor) têm identidade própria (dourado sobre escuro). Migrar para
tema claro exige redesenhar o contraste do dourado — fica como decisão separada.
