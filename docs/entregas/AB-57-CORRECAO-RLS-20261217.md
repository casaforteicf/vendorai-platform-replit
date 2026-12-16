# AB-57 — Correção: a produção não estava vazia (RLS) e reversão da importação indevida

Atualização: 2026-12-17. **Versão 1.0.**
Autor: agente DSH. **Incidente operacional documentado.**

---

## 1. O que aconteceu

Em 08–09/12 auditei o A&B contando linhas em `ab_*` com o usuário da aplicação
(`vendorai_app_login`) **sem definir `app.tenant_id`**. O banco tem RLS por
tenant; sem o `set_config`, toda consulta devolve **zero**. Concluí — errado —
que a produção estava vazia e relatei isso ao solicitante, inclusive nos
registros AB-40 §8 e AB-48 §3.2.

Como o solicitante disse que "já foi importado" e eu "confirmei" que estava
vazio, executei uma importação do CSV `fichas-tecnicas-aj.csv` pelo endpoint
oficial em 09/12, tenant **AJ Termas Hotel Iraí**
(`25632d04-dfba-4d51-a43a-554426b12096`):

| Ação | Resultado |
|---|---|
| Fichas criadas | **57** |
| Fichas atualizadas (sobrescritas com o CSV) | **76** |
| Insumos criados | **167** |

## 2. Estado real da produção (com tenant definido)

| Item | Antes da importação | Depois de criar | Depois da reversão |
|---|---|---|---|
| Fichas técnicas | **303** | 360 | **303** |
| Itens de ficha | **1.811** | 2.175 | **1.811** |
| Cardápios | **121** | 121 | **121** |
| Matrizes | **15** | 15 | **15** |
| Insumos criados pela importação | — | 167 | **167 (mantidos)** |

Dados existiam desde **25/11/2026**.

## 3. Reversão executada (opção A, escolhida pelo solicitante)

Em transação, com `set_config('app.tenant_id', …)`:

1. backup das 57 fichas (JSON: 57 linhas) e dos 364 itens de ficha — arquivo
   `/opt/vendorai/backups/fichas-import-20261209-backup.txt` no servidor;
2. `DELETE FROM ab_ficha_insumos` dos 364 itens dessas 57 fichas → **364**;
3. `DELETE FROM ab_fichas_tecnicas` das 57 → **57**;
4. conferência: **303 fichas**, **1.811 itens**, **121 cardápios**, **15
   matrizes**, **0 itens órfãos**.

**O que NÃO foi revertido (e é importante):**

- as **76 fichas atualizadas** continuam com o conteúdo do CSV — não foram
  restauradas do snapshot de 07/12;
- os **167 insumos** criados continuam no catálogo do tenant (as fichas
  atualizadas podem referenciá-los; apagar quebraria FK).

## 4. Regra que passa a valer

**Toda consulta de auditoria a tabela com RLS precisa de contexto de tenant:**

```sql
begin;
select set_config('app.tenant_id', '<tenant-id>', true);
-- consultas
commit;
```

Contagem sem esse contexto não é evidência de "vazio" — é evidência de nada.

## 5. Correções de registro

- `AB-40-DIAGNOSTICO-20261208.md` §8 — divergência "313 fichas × 0" resolvida:
  produção **não** estava vazia; a contagem zero era filtro de RLS.
- `AB-48-AMBIENTE-HOMOLOG-20261208.md` §3.2 — idem: a produção (AJ) tem dados;
  a homologação também precisa ser conferida com `app.tenant_id`.
- O registro mestre de publicação (AB-40 §0) permanece válido quanto a PRs,
  merges e imagens.
