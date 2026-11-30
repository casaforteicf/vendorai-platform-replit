# AB-28 — Cadastro dos cardápios (hóspedes, refeitório e temático)

Atualização: 2026-11-30. Estado: **matrizes cadastradas em produção** (dados).

## 1. O que foi cadastrado

Seis matrizes semanais, com o texto original dos arquivos, sem fichas
inventadas:

| Matriz | Serviço | Itens | Fichas |
|---|---|---:|---:|
| Cardápio Semanal — Almoço Hóspedes | Almoço | 139 | 0/139 |
| Cardápio Semanal — Jantar Hóspedes | Jantar | 155 | 0/155 |
| Cardápio Semanal — Refeitório Diurno | Refeitório | 56 | 0/56 |
| Cardápio Semanal — Refeitório Noturno | Refeitório | 28 | 0/28 |
| Cardápio Semanal — Temático 11h | Lanche da manhã | 33 | 0/33 |
| Cardápio Semanal — Temático 17h | Lanche da tarde | 33 | 0/33 |

Todas em **rascunho**, com finalidade confirmada e observação da origem.
As duas matrizes antigas de 212 itens (almoço/jantar) foram preservadas.

## 2. Origem

- `BRIFFING DIURNO Cronograma Almoço.xlsx` — buffet diurno + seção
  `CARDÁPIO FUNCIONÁRIOS` (50/dia).
- `BRIFFING NOTURNO Cronograma Jantar.xlsx` — buffet noturno + refeitório
  (20 seg–qui; 50 sex–dom).
- `BRIFFING DIURNO Cronograma tematica.pdf` — 12 temas com percentuais.

O temático é servido às **11h** e **17h**; o mesmo tema do dia é usado nas duas
janelas. A grade diária usa o Nº do cardápio: 12 = Dia dos Proprietários,
2 = Mexicana, 7 = Gaúcha, 6 = Italiana, 4 = Riqueza das Águas,
9 = Futebolístico.

## 3. Limitações atuais

- **0 fichas vinculadas** nas seis matrizes. Sem ficha, o sistema não gera
  cardápio diário nem calcula compras.
- Refeitório diurno e noturno ainda usam o mesmo serviço `refeitorio`;
  a separação em dois serviços é o próximo passo para planejar os dois no
  mesmo dia.
- Quantidade do temático (11h/17h) ainda não informada; o cadastro do menu
  existe, mas o briefing temático não tem número.
- Os itens vieram sem ingredientes/gramatura por pessoa; o texto original foi
  preservado, sem invenção.

## 4. Evidência

Lista em produção: 6 matrizes novas + 2 antigas; contagens acima conferidas
pela API `/ab/cardapios/matrizes/:id`. Nenhum cardápio diário foi gerado.
