# HOTELARIA-4228 · Cobertura e extras · v1
Atualizado em 20/12/2026. Implementado sem validação técnica na Contabo.

## Entrega
[PR 4228](https://github.com/casaforteicf/vendorai-platform-replit/pull/4228) em fix/hotelaria-cobertura-extras-20261220. Testes db9987e17f0a10be0f8d6cd0cc051b5807cdd513 e correção 3beb85ba7dfff006cf4711cd76dab532bb1c058c nos arquivos artifacts/frontend/src/lib/escala-ab.test.ts e artifacts/frontend/src/lib/escala-ab.ts, além deste registro.

A revisão de escalas, extras e ocupação ajusta os alertas mensais para descontar reservas por data e turno, ignorar dias integralmente não aplicáveis e avaliar domingos aplicáveis no mês. Preserva demanda bruta, tarifas e dados. O alerta conta vagas por turno. A cobertura por intervalo continua no gráfico. Sem alteração de API ou banco.

## Evidências
Node 24.24 com adaptador temporário de Vitest para node:test e assert, TZ America/Sao_Paulo. Antes passaram 17 de 20 casos. O alerta apontava quatro vagas quando restavam duas e havia dois falsos avisos de folga. Após a mudança passaram 20 de 20. Navegação somente em leitura na versão em produção confirmou abertura de Escalas, Ocupação e metas, Extras e Cobertura. Isso não valida o código da PR.

## Pendências
Contabo retornou LOT_NOT_REGISTERED e BUILD=BLOCKED. O operador request_test exige par AGENT e LOT numérico autorizado, sem alocação identificada para esta PR. Operador central deve atribuir o par e executar testes de frontend, Vitest nativo, tipos e build isolado no SHA da PR. Pendentes homologação, aprovação, merge e publicação. Produção inalterada.
