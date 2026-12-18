# CRM-UPLOAD-ANEXOS-20261218 — Pré-checagem colaborativa de upload de orçamento

- Versão: v1 — 2026-12-18.
- Branch: `fix/crm-upload-anexos-20261218`.
- PR: será aberto após este registro.
- Estado: implementado, validação técnica e promoção pendentes.
- Escopo: CRM / upload de anexo. Não altera titularidade de cadastros ou negócios, dados de clientes, permissões administrativas nem isolamento de tenants.

## Incidente
No cliente Ricardo - Rohr Maquinas, o card e a Central de Trabalho exibem Edi Krasnievicz como responsável, mas importar orçamento exibe LEAD_OUTSIDE_WALLET ("Este lead está com outro responsável"). A base main contém uma pré-checagem de upload em `routes/storage.ts` que chama `resolveLeadWriteAccess` sem escopo, assumindo `lead`. O PATCH de anexos já usa `attachments`. O problema é portanto reproduzível quando responsável do negócio e responsável cadastral do lead diferem; a titularidade real deste cliente não foi consultada na produção.

## Correção
- `artifacts/api-server/src/routes/storage.ts`: usar `{ scope: "attachments" }` explicitamente, preservando autenticação, decisão de acesso interempresa e namespace do storage.
- `artifacts/api-server/src/__tests__/storage-lead-attachments.test.ts`: regressão que exercita a rota com helper real e mocks de persistência/storage; membro do mesmo tenant (inclusive quando outro é responsável do cadastro), responsável próprio, outro tenant sem vínculo, lead inexistente e ausência de autenticação.
- Sem alteração de frontend ou banco. Mantida regra de edição de dados do lead e demais campos.
- Commits de implementação: 45500f47d3e5fda0bda29d0c32d6ddd22e46cd3b; testes: 90e87d6e388b09e5037ba8ec1615a8118f3ef2f2.

## Evidência e gates
Leitura do código da main confirmou divergência no escopo e contrato colaborativo de 02/12/2026. Health da API de produção via MCP Contabo: status ok; não significa correção publicada.
Pendente execução isolada na Contabo (suite CRM, testes de rota e helper), build/checagem de tipos e promoção conforme processo de releases. Nenhum dado de produção foi alterado.

## Próximo passo
Operador central: validar SHA do PR com suíte CRM, revisar logs/build e promover somente pelo fluxo aprovado. Após publicação, Edi deve repetir importação do orçamento nesse cliente; verificar upload e visualização do arquivo e ausência de acesso indevido entre tenants.
