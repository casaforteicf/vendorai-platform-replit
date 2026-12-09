# MKT-MATERIAIS-GUIADOS · v0.1

Atualização em 2026-12-08. Branch `codex/marketing-materiais-guiados`.

Primeira implementação na fila de Marketing. A campanha indica o próximo passo, a geração direta usa uma estrutura de quatro cards para carrossel e registra o briefing e as referências enviados. O editor permite pedir uma sugestão de texto por campo, aplicar ao rascunho e salvar pelo fluxo existente. A geração após edição do plano depende do sucesso do salvamento.

Arquivos principais: `CampanhasHub.tsx`, `ContentProductionQueue.tsx`, `ContentMaterialEditor.tsx` e `content_calendar.ts`. A sugestão usa o gateway de IA existente. O histórico usa projetos de mídia. A alteração não exige migração.

Aceite funcional na Contabo: abrir a campanha de hospedagem do AJ Thermas Iraí, gerar um carrossel, inspecionar os insumos, pedir uma alteração só na legenda, conferir a prévia, salvar e aprovar novamente. Confirmar que uma falha ao salvar o planejamento impede a geração.

O estado de validação, a referência do commit e o resultado da publicação constam na PR. O assistente de briefing, a biblioteca por segmento e o novo modelo de página de cotação ainda estão pendentes.
