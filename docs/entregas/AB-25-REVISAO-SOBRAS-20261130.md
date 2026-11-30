# AB-25 — Onde alimentar os dados e revisão da demanda pelas sobras

Atualização: 2026-11-30. Branch: `feat/ab-revisao-sobras`. Estado: **publicado** (`a988e7791`).

## 1. Onde alimentar cada dado

| Dado | Onde | Para que serve |
|---|---|---|
| Hóspedes previstos do mês | Restaurante → **Planejamento mensal** | distribui por dia e alimenta briefing/compras |
| Briefing diário/semanal | Planejamento mensal → **Gerar briefings** ou Demanda | pessoas por serviço |
| Adesão, equivalência, margem | **Configurações → Parâmetros** | demanda por serviço |
| Metas de sobra (kg/R$) | **Configurações → Parâmetros** | compara com o desperdício |
| Fichas técnicas | **Importar receita (PDF)** / Fichas técnicas | receita, rendimento, ingredientes |
| Matriz semanal | **Matriz semanal importada** | uma por serviço (café/almoço/jantar) |
| Estoque inicial/saldos | **Estoque e posições** / Inventários | desconto nas compras |
| Sobras | **Sobras** | registro que alimenta a revisão |
| Equipe | **Escalas e equipe** | capacidade de produção |
| Equipamentos | **Equipamentos** | capacidade e conflitos |

A tela de Planejamento mensal agora tem o cartão **“Onde alimentar cada dado”**
com atalhos para todas essas telas.

## 2. Revisão da demanda pelas sobras

`GET /ab/qualidade/revisao-demanda?dias=28`

- Agrupa sobras aprovadas/pendentes por serviço e por item/receita.
- Compara com os briefings do período:
  - `kg por 100 atendimentos = kg ÷ pessoas × 100`;
  - `custo por atendimento = custo ÷ pessoas`;
  - `meta do período = meta mensal × dias ÷ 30`.
- Tendência: metade recente vs metade anterior (subindo/caindo/estável).
- **Sugestão de ajuste** (reduzir produção) só quando há meta e excesso,
  limitada a 15% para não reagir a um dia atípico.
- **Nada é aplicado automaticamente**: o gestor decide ajustar produção,
  briefing ou meta. A resposta carrega metodologia e avisos (meta ausente,
  sobra sem custo, briefing ausente).

Tela: **Controle → Revisão de demanda**, com tabela por serviço, top itens e o
fluxo de retorno para o planejamento.

## 3. Evidências

Runtime em clone de schema de produção, com 10 kg de sobra de almoço,
1.000 pessoas de briefing e meta de 5 kg/mês (28 dias):

| Verificação | Resultado |
|---|---|
| HTTP | 200 |
| kg | 10 |
| pessoas | 1.000 |
| kg/100 atendimentos | 1,0 |
| meta proporcional | 4,667 kg |
| sugestão | **−15%** (limite) |
| custo | R$ 200 |
| top item | Arroz |

**8/8 OK.** Banco descartável removido.

## 3.1 Produção

- Backend/frontend `main-a988e7791`; health 200.
- `GET /ab/qualidade/revisao-demanda?dias=28` no AJ: **200**, 0 kg, com avisos
  “nenhuma sobra registrada” e “meta não configurada” — sem número inventado.
- Tela: `docs/evidencias/revisao-demanda.png`.
- Cartão “Onde alimentar cada dado” no Planejamento mensal:
  `docs/evidencias/planejamento-mensal.png`.

## 4. Pendências de dados no AJ

- Nenhuma sobra registrada ainda → a análise responde com aviso, sem inventar.
- Metas de sobra ainda não configuradas.
- Briefings dependem da adesão por serviço.
- Fichas e estoque continuam pendentes (PDFs e saldos reais).
