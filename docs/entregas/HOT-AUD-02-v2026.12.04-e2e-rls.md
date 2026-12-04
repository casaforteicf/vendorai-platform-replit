# HOT-AUD-02 — E2E em base isolada, RLS real e matriz atualizada

| Campo | Valor |
|---|---|
| Identificador | HOT-AUD-02 |
| Nome | Fechamento das pendências da auditoria: fluxos em base isolada, segurança/RLS e artefatos |
| Versão | 1.0 |
| Data de atualização | 2026-12-04 |
| Estado | **Validado tecnicamente** nos cenários executados. Sem deploy (apenas documentação e artefatos). |
| Branch | `docs/hotelaria-e2e-rls` |
| Depende de | HOT-AUD-01 (`fc7ff6d1a`, publicado) |

## Objetivo

Executar as pendências 1, 3, 5 (parcial), 6 e 7 da auditoria da Hotelaria, sem tocar em
produção como ambiente de teste.

## O que foi executado

| Pendência | Situação | Evidência |
|---|---|---|
| 1 · Fluxos ponta a ponta em base isolada | **Parcial**: estadia (reserva → check-in → ocupação → previsão de refeições → demanda), manutenção (bloqueio → indisponibilidade → desbloqueio) e extras (convocação → idempotência → dimensionamento). Compra → cotação → despacho → recebimento → estoque → CMV **não** executado (falta seed de fornecedor/pedido semanal). | `docs/evidencias/hotelaria-auditoria-20261203/e2e-base-isolada-20261204.txt` |
| 3 · Segurança e RLS | **Parcial**: perfil membro, ator `ai` e tenant vizinho exercitados (403 nos três casos de escrita/isolamento). RLS auditada por catálogo e por runtime com tenant aleatório. O gate `audit:rls:strict` **falha em produção** (204 tabelas sem `vendorai_tenant_guard`, 196 sem `vendorai_tenant_access`, 20 sem RLS) — achado novo, não corrigido aqui. | mesma evidência |
| 5 · Cobertura individual | **Não executado**: 916 registros da matriz continuam sem evidência individual; larguras de tela não medidas. | — |
| 6 · Matriz atualizada | **Feito**: `docs/entregas/assets/Matriz_Auditoria_Hotelaria_atualizada_20261204.html` com seção "Correções aplicadas" e contagem revisada; linhas originais preservadas. | arquivo no repositório |
| 7 · P0 identidade | **Parcial**: imagem de produção `vendorai-api:main-7ad5b79ae` (sha256 `079d2530dd06…`), release do frontend `7ad5b79aecf2…`, `main` no commit `8ec2f66e7`. O digest de registro (RepoDigests) não existe porque a imagem é construída localmente, não puxada de registry. | evidência acima |

## Ambiente isolado

- `vendorai-audit-db` (PostgreSQL 17/pgvector, 127.0.0.1:55432) com schema restaurado do
  dump de produção; role `vendorai_app` criada; 732 tabelas.
- `vendorai-audit-api` (127.0.0.1:5020), imagem de produção, JWT e token MCP próprios,
  sem providers externos.
- Seed de 2 tenants e 3 usuários; tokens por perfil.
- Ambiente removido/isolado: não houve escrita no banco de produção (apenas `SELECT`) nem
  no banco de homologação.

## Achados novos

1. **RLS strict falha em produção** (204/511 tabelas sem policy de guard). O probe de
   runtime nas 8 tabelas sensíveis mostrou 0 linhas visíveis para tenant aleatório, então
   a proteção existe naquelas tabelas; a lacuna é de cobertura/nomenclatura das policies,
   não necessariamente de vazamento. Precisa de lote próprio para padronizar
   `vendorai_tenant_access`/`vendorai_tenant_guard`.
2. **Idempotência da convocação responde 201 também quando devolve a existente**
   (`criado: false`). Funciona, mas o código HTTP ideal seria 200; ajuste pequeno para um
   próximo lote.
3. **Demanda sem ocupação importada** retorna `sem_dados` por serviço (comportamento
   correto, documentado para não ser lido como zero).

## Pendências que permanecem

1. Fluxo de compras completo (fornecedor → pedido semanal → cotação → despacho → recibo →
   estoque → CMV) em base isolada, com canal simulado.
2. Vendi/LLM: provedor, modelo ativo e trilha de uma execução autorizada.
3. Cobertura individual dos 916 registros e validação responsiva (1440/768/390).
4. Padronização de policies RLS (achado novo acima).
5. Integração real de despacho de compras (decisão de produto).

## Situação de deploy

Somente documentação e artefatos. Nenhuma mudança de código neste lote.
