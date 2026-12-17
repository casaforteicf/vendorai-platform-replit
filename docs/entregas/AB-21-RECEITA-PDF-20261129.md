# AB-21 — Importação de receita por PDF com leitura e interpretação

Atualização: 2026-11-29. Branch: `feat/ab-receita-pdf`.
Estado: implementado, testado, **publicado** (merge `61c871cf`, deploy `3c7b73e20`) e com leitura real validada em produção.

## 1. Objetivo

Permitir que o operador envie o PDF de uma receita e o sistema **leia e
interprete** o documento (ingredientes, quantidades, rendimento, etapas e
equipamentos), apresente uma prévia revisável e só grave depois da confirmação.

Não é upload de arquivo: o PDF é interpretado pela IA existente e normalizado
por regras determinísticas. Campo ausente não vira zero.

## 2. Fluxo

1. `POST /ab/receitas/importar-pdf/previa` — recebe o PDF, a IA lê o documento
   e devolve a receita estruturada + pendências. **Nada é gravado.**
2. Tela `/hotelaria/restaurante/receitas/importar` — revisão de nome, código,
   rendimento, pesos, ingredientes (quantidade por porção), modo de preparo e
   equipamentos; pendências visíveis.
3. `POST /ab/receitas/importar-pdf` — grava a ficha como `pendente`, vincula
   insumos ao catálogo quando o nome bate e equipamentos já cadastrados.
   Ficha `validada` só é sobrescrita com opção explícita e volta a `pendente`.

## 3. Regras de integridade

- `kg→g`, `l→ml`; medida caseira (colher, xícara, pitada) vira pendência, não
  conversão inventada.
- Quantidade da ficha é **por porção**; a quantidade original do documento fica
  na observação do insumo.
- Rendimento ausente bloqueia a gravação (sem rendimento não há rateio).
- Insumo sem quantidade fica pendente e a ficha não gera compra (`pendente`).
- Nenhuma ficha nasce `validada`; a validação continua no fluxo do responsável
  técnico.
- PDF digital ou digitalizado (a IA recebe o arquivo, não só texto).

## 4. Evidências

- Testes de normalização: **7/7** (unidades, porção, a gosto, rendimento,
  medida caseira, modo de preparo).
- Suíte A&B completa: **13 arquivos, 107 testes, 107 passando**.
- Build backend: exit 0; build frontend: exit 0.
- PDF sintético de teste: `docs/evidencias/receita-teste.pdf` (não é uma das 37
  receitas; serve para provar leitura).

## 5. Leitura real em produção (prévia)

PDF sintético `docs/evidencias/receita-teste.pdf` enviado ao endpoint de prévia
em produção (tenant AJ Thermas). Resultado **HTTP 200**, `gravado=false`:

| Campo | Resultado |
|---|---|
| Nome | Bolo de Cenoura com Cobertura de Chocolate |
| Código | TESTE-PDF-01 |
| Rendimento | 12 porções |
| Ingredientes | 9 (quantidades convertidas para porção) |
| Etapas | 5 (preservadas) |
| Equipamentos | Forno combinado Rational (Dry Heat, 160 °C, 35 min) e liquidificador |
| Pendências | colher de sopa, pitada, "a gosto" e quantidade ausente do sal — sem invenção |
| Confiança | 100% |

Resposta completa em `docs/evidencias/receita-teste-extracao.json`.
Tela com a prévia: `docs/evidencias/importar-receita-pdf.png`.

### Gravação ponta a ponta

- `POST /ab/receitas/importar-pdf`: **201**, ficha `pendente`, 7 insumos,
  5 etapas, documento de origem com hash.
- Reimportação do mesmo PDF: **200**, `criada=false`, versão **2**, sem
  duplicar insumos.
- Ficha de teste removida ao final (`DELETE` **204**, `GET` **404**).
- Equipamentos não cadastrados no AJ voltaram como pendência, não foram
  inventados.

## 6. Pendências

- Os 37 PDFs originais ainda não foram enviados. Quando chegarem, cada um é
  importado por este fluxo e revisado; nenhum ingrediente será inventado.
- OCR/visão usam o gateway de IA existente; custo/limite seguem a política atual.
