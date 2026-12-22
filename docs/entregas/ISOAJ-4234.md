# ISOAJ-4234 · Escopo de empresa nas rotas autenticadas

22/12/2026 · v1 · Codex · fix/isolamento-escopo-20261222 · base 89fe197d2c20 (PR #4234 integrada).

O solicitante autorizou a correção global e a publicação. Este lote mantém as verificações específicas de cada módulo e resolve a empresa da sessão antes delas. Rejeita identidade ausente, parâmetro inválido e divergência. Só módulos com exceção administrativa prévia usam a política de plataforma, ainda sujeita à verificação original. A&B e hotelaria continuam limitados à empresa do token. Não altera banco, limite da auditoria, script de auditoria, mensagens a fornecedores ou regras de negócio.

## Impacto e evidências
- 490 acessos em 49 arquivos de rotas, incluindo construção, hotelaria, A&B, ERP, marketing e comércio. Lista de arquivos e commits no diff da PR associada à branch.
- Nova função e testes em artifacts/api-server/src/lib/resolve-route-tenant*.ts. Conferência de sintaxe e simulação das 490 entradas para sessão válida, empresa divergente, sessão ausente e administrador de plataforma. Verificações originais preservadas. Cinco testes unitários locais com executador simulado.
- Auditoria original sobre o subconjunto local de fontes da API, 809 para 320 alertas altos. A leitura central permanece auditável. Resultado parcial. O total do projeto deve ser medido na Contabo.
- A&B em cd45b2fa passou testes e compilações de API e frontend no lote AJABC-4234. Isolamento retornou 1. Estes resultados não validam a nova revisão.
- backend/Dockerfile.isoaj é exclusivo de validação. Inclui testes de troca de empresa e contexto da sessão, testes do novo resolvedor, verificações do A&B, builds e auditoria global com o limite original.

## Estado
Implementado e aguardando validação integral na Contabo, homologação e publicação. Operador deve confirmar o SHA da revisão, saúde em homologação e produção e manter rollback disponível. Acompanhar frontend e API separadamente. Não promover a imagem de testes. Se houver regressão, reverter o lote e restaurar a versão anterior pelo procedimento padrão.

## Atualização de 22/12/2026
A API da PR #4234 chegou à homologação e produção com a imagem main-89fe197d2 e ambas responderam ok. A integração de navegador confirmou que o cadastro real do AJ Thermas corresponde ao UUID documentado na auditoria HOT-AUD-01. AJHOTEL não foi encontrado. A correção de ocupacao-aj.ts usa o identificador permanente, sem aplicar a regra por semelhança de nome. O teste da ocupação agora percorre a identificação real do hotel, sem forçar o indicador. O teste local com 145 adultos e 72 crianças produziu 217 em cada serviço e preservou a empresa distinta. A validação em dados reais do dia 24 permanece pendente.
