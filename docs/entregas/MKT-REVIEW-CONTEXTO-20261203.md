# MKT-REVIEW-CONTEXTO-20261203 — Avaliação do material por segmento do negócio

- **Lote:** MKT-REVIEW-CONTEXTO-20261203
- **Versão:** v1 (2026-12-03)
- **Origem:** revisão do material no tenant CasaForteICF (campanha "Pacotes 2027 · AJ Termas Hotel Iraí") exibia a sugestão **"Sem prova: cite obra entregue, número de clientes, avaliação ou garantia"** — linguagem de construção civil numa peça de hotelaria.
- **Branch:** `feat/mkt-review-contexto-20261203`
- **Estado:** implementado e validado tecnicamente (`vite build` + 9 testes). Não publicado.

## 1. Causa

`artifacts/frontend/src/components/video/MediaPlanReviewWorkspace.tsx` avaliava o material com uma
**lista fixa de prova e oferta** pensada para construção:

```ts
const PROVA_CONCRETA = /(obra|obras|cliente|clientes|avalia|case|entrega|entregamos|garantia|\d+\s*(anos|obras|clientes|projetos))\b/i;
...
else sugestoes.push("Sem prova: cite obra entregue, número de clientes, avaliação ou garantia");
```

Consequências em hotelaria:

1. sugestão sem sentido (**"obra entregue"**) para um pacote de hotel;
2. **"Nenhuma oferta concreta"** mesmo com "diárias a partir de R$ 890" — o regex de oferta não
   conhecia pacote/diária/temporada;
3. a peça perdia pontos por não ter "obra", inflando a lista de ajustes.

## 2. Correção

Nova lib `artifacts/frontend/src/lib/material-review.ts` (extraída do componente, agora testável):

- `inferirContexto(...textos)` — detecta **hotelaria, construção, varejo, serviços, saúde, educação,
  veículos** a partir do nome da campanha, produto/serviço, tema da peça e headline. Sem sinal
  suficiente devolve **`geral`** (nunca chuta segmento).
- `avaliarMaterial(input, contexto)` — mesma heurística determinística (sem IA, sem custo), mas com
  **vocabulário, prova e oferta por segmento**:

| Segmento | Prova aceita | Oferta aceita |
|---|---|---|
| hotelaria | avaliação, nota, hóspede, TripAdvisor/Booking/Google, tempo de operação, suítes | diária, pacote, temporada, café da manhã, all inclusive, R$, noites |
| construção | obra, projeto, entrega, cliente, m², engenheiro, garantia | R$, %, prazo, parcelas, entrada, financiamento |
| varejo | cliente, avaliação, vendas, tempo de loja, troca, garantia | R$, %, frete, parcelas, desconto |
| saúde | paciente, avaliação, credencial (CRM/CRO), formação | consulta, check-up, convênio, pacote |
| educação | aluno, aprovação, avaliação, nota, tempo de escola | mensalidade, bolsa, matrícula, turma |
| veículos | cliente, laudo, revisão, garantia, km | R$, entrada, parcelas, troca, financiamento |
| serviços | case, resultado, depoimento, tempo de atuação | escopo, investimento, prazo |
| geral | resultado, cliente, avaliação, depoimento, garantia | preço, prazo, condição, benefício |

A tela continua **não afirmando** que a peça tem prova social: ela só diz o que falta, com o
vocabulário do segmento. Segmento errado não gera sugestão de outro segmento.

## 3. Evidência do bundle publicado

Antes (release anterior): `Sem prova: cite obra entregue, número de clientes, avaliação ou garantia` —
presente no chunk `MediaPlanReviewWorkspace`.

Depois do build deste lote:

```
Sem prova: cite um resultado concreto, avaliação de cliente, depoimento ou garantia   (geral)
Sem prova: cite avaliação de hóspedes, nota, tempo de operação ou depoimento real      (hotelaria)
```

O texto com "obra entregue" passou a existir **somente** no vocabulário de construção.

## 4. Validação

| Gate | Resultado |
|---|---|
| `vitest` — `src/lib/material-review.test.ts` (novo) | **9/9 passam** |
| `vite build --config vite.config.ts` | **EXIT 0** (1m24s) |
| Backend | não alterado |

Casos cobertos nos testes: hotelaria **nunca** recebe sugestão com "obra"; hotelaria reconhece
pacote/diária como oferta; construção mantém a linguagem de obra e não cita diária; inferência
devolve `geral` sem sinal; regras gerais (headline curta, CTA ausente, sem mídia) preservadas.

## 5. Pendente

- O pedido original do usuário — **"a geração do material pela IA deveria ser algo bem diferenciado
  nessa tela"** — segue **sem decisão de formato** (A faixa no topo / B estúdio na coluna / C wizard).
  Nada foi implementado nesse sentido para não fazer retrabalho.
- O tenant CasaForteICF está cadastrado com `segmento = construcao`, embora opere campanhas de
  hotelaria para clientes. Enquanto o segmento do **tenant** for usado em outras telas, o mesmo tipo
  de viés pode aparecer lá. Aqui a inferência usa a **campanha**, que é o contexto correto.

## 6. Atualização

2026-12-03 — lote criado a partir do print do usuário (revisão do material, hotel).
