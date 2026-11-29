# MKT-THEME-ALL — Todo o frontend em tokens de tema

Data: 2026-11-29
Branch: `feat/mkt-theme-all` (base `main` @ 32f3e1ae3)

## Entregue
Varredura de **todo o frontend** substituindo cores fixas por **tokens semânticos**
(`bg-card`, `bg-muted/*`, `text-foreground`, `text-muted-foreground`, `border-border`,
`bg-*-500/10`, `text-*-### dark:text-*-###`):

- **830 arquivos** alterados;
- **12.770 ocorrências** de classes de cor migradas;
- **1.429** `bg-white` → `bg-card`;
- `text-white` **mantido** (texto sobre botões/capas coloridas);
- build do frontend **EXIT 0**.

## Efeito
Qualquer tela responde ao seletor **Claro / Escuro / Sistema / Por horário** —
não só Marketing.

## Pendente
- **444 cores em hexadecimal** (`bg-[#...]`, `text-[#...]`) para migrar em lote próprio.
- Revisão visual fina (contraste AA, imagens, gráficos) nas telas mais usadas.
- Testar os dois temas nas telas de CRM, Inbox, Dashboard, Configurações e Arábico.
