# VENDI-PROD-CRM-01 — briefing read-only do CRM de produção via MCP

- **Data:** 2026-12-03
- **Branch:** `feat/vendi-prod-crm` (base `origin/main` `da8bf57ef`)
- **Status:** implementado e validado tecnicamente (tsc + build). Deploy e teste ponta a ponta em andamento.

## Objetivo

Dar ao Vendi leitura real do CRM de **produção** (não só homologação): leads ativos,
atividades vencidas e próximas atividades por tenant, sem escrita.

## Alterações

| Arquivo | Mudança |
|---|---|
| `artifacts/api-server/src/routes/browser_agent_mcp.ts` | novo `POST /internal/browser-mcp/crm-briefing` (somente leitura): contagem de leads ativos, atividades vencidas/próximas e `nextBestActions`; auth pelo `BROWSER_MCP_ACCESS_TOKEN` já existente; escopo por tenant |
| `artifacts/cloudflare-mcp/src/index.ts` | nova tool `vendi_crm_briefing`, que chama o endpoint acima na base de produção (`VENDORAI_API_BASE`) |

Sem migration, sem escrita, sem mudança de schema.

## Evidências

- `tsc -p tsconfig.launch-ci.json --noEmit` → **EXIT 0**
- `node build.mjs` → **EXIT 0**
- `pnpm --filter @workspace/cloudflare-mcp build` → **EXIT 0**

## Validação de produção (a preencher)

- Tenant de teste: `krafht-esquadrias-de-pvc-vdvr` (KRAFT).
- Leitura direta pela API em 2026-12-03: `ok:true`, `activeLeads: 122`.
- Pendente: publicar a API, atualizar o bundle do MCP em `/opt/vendi-mcp/index.js` e chamar `vendi_crm_briefing` pelo MCP.

## Riscos

- Endpoint é read-only e usa o token interno já existente; não expõe dados sem `tenantKey` válido.
- O MCP roda com bundle montado (`/opt/vendi-mcp/index.js`); a atualização exige backup + restart do container `vendi-mcp`.

## Próximo passo

1. Merge → auto-deploy da API; healthcheck.
2. Backup do bundle, aplicar a tool, `docker restart vendi-mcp`, testar `tools/call`.
3. Se OK, habilitar a rotina diária de briefing.
