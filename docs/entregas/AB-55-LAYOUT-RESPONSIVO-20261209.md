# AB-55 — Layout: calendário responsivo e busca nos saldos

Atualização: 2026-12-09. **Versão 1.0.** Branch: `feat/ab-55-layout`.

Primeira fatia do pacote de layout aprovado (o restante está no §4).

## 1. Calendário responsivo (a home)

Antes: tabela de refeição × 7 dias com `min-w-[760px]` e **zero breakpoints** — no
celular, rolagem horizontal e alvos pequenos.

Agora, em telas < 768px o calendário vira **lista de dias**: cada dia é um cartão
com checkbox de seleção e a lista de refeições (horário, cardápio, público), com
alvo de toque de linha inteira. A tabela continua no desktop (`md:block`).

## 2. Busca nos saldos de estoque

`Estoque → Saldos` ganhou busca por insumo. Antes, com ~1.000 insumos, achar um
item era rolar a tabela. O estado vazio diferencia "sem saldo" de "nada com esse
termo".

## 3. Validação

| Checagem | Resultado |
|---|---|
| Suíte A&B | **98/98** em 13 arquivos |
| `tsc` frontend | 1000 pré-existentes; **zero** nos arquivos do lote |
| `vite build` | **exit 0** (1m11s) |

## 4. Ainda no pacote aprovado (próxima fatia)

1. Busca nas listas restantes (Catálogo, Cardápios).
2. Fim dos `window.confirm` em 9 telas.
3. Estados vazios guiados nas telas que ainda só dizem "nenhum registro".
4. Permissão por destino (perfil → área), para quem opera no dia a dia.
