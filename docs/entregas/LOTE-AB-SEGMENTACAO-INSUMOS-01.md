# Lote AB-SEG-INSUMOS-01 — Segmentação alimentar e cortes de proteínas

- **Versão:** 1
- **Atualizado em:** 2026-12-09
- **Estado:** implementado sem validação técnica
- **Branch:** `feat/restaurante-segmentos-cortes-insumos`
- **PR:** #4148 (https://github.com/casaforteicf/vendorai-platform-replit/pull/4148)

## Objetivo e escopo

Corrigir a classificação do catálogo de insumos do restaurante para que categorias como `importado_cardapio` não apareçam como segmento alimentar. Separar segmento (proteína, cereais e grãos, leguminosas, verduras e legumes, frutas, saladas, guarnições e demais grupos) do tipo de alimento e do corte.

Para proteína, o cadastro exige uma subcategoria específica. Carne bovina sem corte é classificada como “Bovinos — corte a definir” e não pode ser salva até que o corte seja escolhido. A lista inclui cortes bovinos e tipos/cortes de suínos, aves, pescados e frutos do mar.

## Concluído

- Criada taxonomia alimentar do restaurante e regras de classificação por nome.
- Rótulos de importação e categorias legadas deixam de prevalecer sobre a classificação alimentar reconhecida.
- Quantitativo do cardápio passou a agrupar pela nova categoria alimentar.
- Ingredientes importados gravam categoria e subcategoria classificadas.
- Cadastro e edição da API validam segmento alimentar e impedem proteína sem tipo/corte definido.
- Planejamento mensal exibe atalho para corrigir o corte pendente e bloqueia compra pontual/ordem sugerida enquanto a proteína não estiver especificada.
- Formulário de ingredientes exige categoria e destaca a seleção de tipo/corte.
- Atualizadas as expectativas dos testes unitários da taxonomia.

## Arquivos alterados

- `artifacts/api-server/src/lib/ab/categorias-insumo.ts`
- `artifacts/api-server/src/lib/ab/quantitativo-cardapio.ts`
- `artifacts/api-server/src/lib/ab/categorias-insumo.test.ts`
- `artifacts/api-server/src/routes/restaurante_importacao.ts`
- `artifacts/api-server/src/routes/restaurante_ingredientes.ts`
- `artifacts/frontend/src/pages/hotelaria/ab/Ingredientes.tsx`
- `artifacts/frontend/src/pages/hotelaria/ab/PlanejamentoMensal.tsx`

## Impactos e dependências

Compras usam o classificador de insumos do planejamento de necessidade, então passam a exibir o segmento alimentar em vez de rótulos de importação. Itens importados sem correspondência confiável podem permanecer sem categoria e precisam ser classificados no cadastro; nenhuma categoria é inventada para alimento desconhecido.

## Validação e publicação

- Testes, checagem de tipos, build e homologação: pendentes; a solicitação de teste isolado retornou `OPERATOR_POLICY_MISSING`.
- Merge: pendente de revisão/validação.
- Produção: não publicado.
- Próximo passo: executar validação isolada na Contabo conforme o fluxo operacional e, após aprovação, seguir o processo de promoção homologação → produção.
