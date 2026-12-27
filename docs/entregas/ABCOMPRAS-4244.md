# ABCOMPRAS-4244 | Compras, planejamento e escala 5x2
Versão 1.0 • 27/12/2026 • Codex • PR #4244 • fix/ab-compras-escalas-20261227

## Incidente e impacto
SQLSTATE 42703 em necessidades e ordens. A consulta carregava ab_kg_referencia mesmo sem precisar dela. A coluna numeric(12,6) foi adicionada em homologação e produção pelo operador. Confirmado o retorno das telas no AJ em 27/12 a 02/01. A precisão de preco_unitario continua (15,4). Validar separadamente a migração 20261226_ab_preco_kg.sql e o arredondamento antes de alterar preços. Nenhuma ordem gerada ou escala salva nesta validação.

## Código e rastreabilidade
- c73d3a2d, 225fc2c5, 9a048f8d, 58c26573, 3ebf4eeb. Semanas de domingo a sábado no gerador, interface e API. Duas folgas no 5x2 integral em semana completa, sem alterar 12x36. Frações do mês têm tratamento proporcional na geração. Conferir transição de mês e escalas salvas manualmente.
- a71a1242, 2058d3df, 56933eca. Seleção explícita de campos, rateio e conversão de massa antes de descontar estoque. Conferir diferenças nas quantidades sugeridas antes de comprar.
- 7f153724, 53a0e7a0, 428d608a, edc4cacb, 74126ae8. Erros contextualizados, recuperação, custos parciais e indisponibilidade do cálculo.
- b0eb0813. Dockerfile.abcomprasescala para validação isolada.

## Estado e próximo passo
Simulação local com Babel e assert em substituição ao Vitest, 37 casos, 36 meses com oito colaboradores e 24 respostas HTTP simuladas. Pendente executar Vitest real, compilação, validação integrada das telas e conferência de cobertura da escala em ambiente isolado. Registrar lote na Contabo e validar antes de aprovar. Sem merge ou deploy automático.
