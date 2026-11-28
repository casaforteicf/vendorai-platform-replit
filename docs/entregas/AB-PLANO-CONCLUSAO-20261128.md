# Restaurante A&B — plano de conclusão e critérios de aceite

PR #3820. Não publicar até revisão, build, testes e validação das migrations.
A branch divergiu da main; reconciliar sem sobrescrever mudanças de outros agentes.

## Lotes pendentes e critérios de aceite

1. UX: menu contextual sem redundância, tema do tenant, navegação responsiva, indicadores reais com estados de erro e carregamento.
2. Ocupação: persistir adesão e equivalência por serviço/tenant, distinguir presentes de check-in/out, importação de imagem/PDF/planilha com revisão, sem sobrescrever previsões aprovadas. Validar concorrência e isolamento.
3. Receitas: importar os 37 documentos originais com referência à fonte; conferir unidade, rendimento, peso bruto/líquido, fator de correção, subreceitas, alergênicos, custo e equipamento. Não inventar valores ausentes. Fichas incompletas não podem gerar compra automaticamente.
4. Cardápios: importar os dois modelos semanais originais, posições de buffet, saladas, churrasco, sopas, refeitório e extras. Associar fichas existentes, sinalizar faltantes; permitir aprovação e versão por data/serviço. Não presumir se os modelos são almoço/jantar ou semanas alternadas.
5. Estoque: confirmar fonte de verdade hotel_stock_locations, hotel_stock_location_balances e hotel_stock_transfer_ledger; reconciliar espelhos A&B. Locais hierárquicos, lotes, FEFO, inventários, transferências e reservas. Transferência interna não é consumo nem despesa.
6. Compras: demanda líquida por data e local, saldos utilizáveis, pedidos aprovados e recebimentos previstos, reservas e validade. Não duplicar ordens; aprovação humana antes de compromisso financeiro.
7. Produção/equipamentos: capacidades, ciclos, disponibilidade e programação por serviço. Validar rendimentos e parâmetros de segurança alimentar com responsável técnico. Não presumir inventário de equipamentos.
8. Equipe: integrar escala existente, demanda por serviço, extras cadastrados, valores de dias úteis/fins de semana, folgas e custo real. Sem duplicar cadastro de colaboradores.
9. Sobras: separar sobra limpa, buffet exposto e resto de prato; registro de peso, lote, destino e autorização técnica. Sem reaproveitamento automático.
10. CMV: consumo valorizado, estoque inicial + entradas - estoque final conciliados, transferências sem dupla contagem, perdas discriminadas, custo por atendimento e por hóspede-dia com denominador validado. Separar mão de obra e despesas operacionais do CMV de alimentos.
11. Vendi existente: recomendações explicáveis, previsões com dados reais, histórico de erro, permissões e aprovação de ações; sem novo agente.
12. QA: testes unitários, integração DB/API, tenant cruzado, zero vs desconhecido, equivalência decimal, mudanças de previsão, importação duplicada, compras e recebimentos parciais, saldo por local, CMV reconciliado; build e validação visual. Conferir todos os writers legados de ocupação para limpar equivalência incompatível. Conferir sequência e registro das migrations conforme runner existente.

## Restrições
Não alterar Arqdor, não criar infraestrutura paralela, não aplicar dados de exemplo em produção. Materiais originais precisam ser recuperados e conferidos antes de importação. Os commits atuais não equivalem a entrega testada.
