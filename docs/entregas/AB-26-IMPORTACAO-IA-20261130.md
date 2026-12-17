# AB-26 — Importação inteligente de qualquer arquivo

Atualização: 2026-11-30. Branch: `feat/ab-importacao-ia`. Estado: **publicado** (`e1e3d02e6` + correção `8b551c7e5`).

## 1. Problema

A tela de importação só reconhecia formatos tabulares/heurísticos. Um PDF real
de cozinha gerava “não foi possível reconhecer itens”, mesmo com o tipo
selecionado. O operador precisa subir **qualquer arquivo** e receber informação
estruturada para revisar.

## 2. O que foi entregue

- Formatos aceitos: **CSV/TSV, TXT, JSON, PDF, DOCX, XLSX/XLS e imagens**
  (PNG/JPG/WEBP).
- XLSX é convertido para CSV no navegador (primeira aba) e segue o mesmo fluxo.
- Checkbox **“Interpretar com IA”** (ligado por padrão): a IA lê o documento e
  devolve o mesmo formato que a tela já revisa e que o botão Confirmar grava.
- Fallback automático: se a leitura por formato não reconhecer itens, a IA é
  acionada antes de devolver erro.
- Para imagens, a IA lê direto (foto/print), sem OCR separado.
- A resposta informa `origem` (`heuristica`/`ia`) e `confianca`.
- Tipos suportados no mesmo fluxo: **receitas, ingredientes, cardápios e
  briefing/ocupação**.

## 3. Regras de não invenção

- Ocupação sem número é descartada com aviso; zero é preservado.
- Receita sem rendimento ou sem insumo mensurável não é importada.
- Ingrediente sem preço fica com preço nulo.
- Medida caseira (“colher”, “pitada”) vira aviso; não é convertida por chute.
- Documento que não corresponde ao tipo escolhido devolve aviso (ex.: escala
  enviada como ocupação) em vez de números inventados.

## 4. Testes

`npx vitest run src/lib/importacao-ia.test.ts` — **6/6**:
datas, zero × ausente, kg→g e porção, receita sem rendimento/insumo, preço nulo.

Builds backend/frontend: 0. Validação real em produção registrada na sequência.

## 4.1 Produção (AJ Thermas)

| Teste | Resultado |
|---|---|
| Imagem de ocupação (PNG) no importador genérico | **8 itens**, origem IA, confiança 100%, serviço **outro** |
| PDF de receita no tipo Receitas | **1 receita**, 12 porções, 7 insumos, IA |
| PDF de receita enviado como Ocupação | **422** + aviso “documento não parece ser ocupação” — sem invenção |
| PDF de ocupação no importador de ocupação | **8 linhas / 753 pessoas**, zero de 03/12 preservado |
| CSV/tabular | continua pela heurística, sem custo de IA |

Correção encontrada no teste: a IA marcava ocupação geral como “Refeitório”.
O prompt passou a usar **outro** quando não há serviço explícito; o importador
de ocupação também passou a aceitar **PDF**.

Tela: `docs/evidencias/importacao-ia.png`.
PDF de teste: `docs/evidencias/ocupacao-referencia.pdf`.

## 5. Limitações conhecidas

- XLSX usa a primeira aba; múltiplas abas exigem escolha manual (próximo ajuste).
- A IA depende da cota/chave do gateway existente; erro de cota aparece na tela.
- Documentos ambíguos ainda pedem revisão humana — por desenho.
