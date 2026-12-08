# Pacote Restaurante A&B — índice para aprovação (2026-12-08)

Consolida os seis lotes executados a partir do diagnóstico AB-40 e do Briefing
Executivo. **Nada foi publicado**: todas as branches aguardam aprovação.

---

## 0. Publicação (2026-12-08)

**Aprovado e publicado.** Registro com evidência:

| Etapa | Evidência |
|---|---|
| PR | **#4112** — `feat/ab-46-impressao-lote` → `main`, 18 commits, +4064/−661 |
| Merge | commit **`024380d60c53cacef0dd74477b8b2a1aaa936a12`** na `main` |
| Backend | imagem `vendorai-api:main-390a82ac6` em HOMOLOG e PROD; `/api/auth/healthz` = **200** |
| Frontend | release `67ee4ce236776623f2ac04225f60504c64482662` publicado em `/var/www/vendorai-app/current` |
| Bundle novo | contém "Operação do dia", "Revisar seleção", "Política de reposição", "Adjudicar itens" |
| Rotas novas | `/ab/planejamento/necessidades-selecao` e `/ab/ordens-compra/a-partir-necessidade` respondem **401** (existem, exigem auth) |
| Rollback | imagens anteriores preservadas (`*-prev-*`) e release anterior no symlink |

Conflitos resolvidos no merge: `docs/entregas/AB-36-…` (mantida a versão da main) e
`routes/ab_planejamento.ts` (mantida a versão da main com itens comprados do
#4111; a rota de seleção foi isolada em `ab_necessidade_selecao.ts`).

**Limite conhecido:** o cálculo por seleção usa `lib/ab/necessidade-cardapio.ts`
e **não** soma itens "comprados de fornecedor", que o cálculo por intervalo
passou a somar no #4111. Unificar os dois motores é o próximo passo (AB-51).

---

## 1. Branches e ordem de merge

Empilhadas — cada uma contém a anterior. O merge é **sequencial**:

| Ordem | Branch | Commit final | Conteúdo |
|---|---|---|---|
| 1 | `feat/ab-41-operacional` | `2e892be9c` | órfãs no menu, CMV único, fim do dado falso |
| 2 | `feat/ab-42-compra` | `f66841a7a` | necessidade → OC, política de estoque, consumo real |
| 3 | `feat/ab-43-cotacoes` | `ad5d81c0b` | cotações com proposta por item e adjudicação |
| 4 | `feat/ab-44-integridade` | `9044f82d9` | escopo de tenant, double count, idempotência |
| 5 | `feat/ab-45-revisao-selecao` | `ab717a0da` | seleção por ocorrência → revisão → ordem |
| 6 | `feat/ab-46-impressao-lote` | `d2b74d121` | impressão em lote (AB-46) + teste da seleção por ocorrência (AB-47) |

Todas compartilham `artifacts/frontend/src/lib/ab/client.ts`. Mergear fora de
ordem gera conflito — a pilha é linear.

---

## 2. O que mudou para o usuário

| Antes | Depois |
|---|---|
| Calendário, Briefing e Equipe existiam sem entrada no menu | **"Operação do dia"**, **"Briefing do dia"** e **"Equipe"** no menu |
| Duas telas de CMV com números diferentes | **uma** tela de CMV; `/hotelaria/ab/cmv` redireciona |
| Recebimento, Sobras e Mapeamento decidiam com dado falso | catálogo **real** da API; falha vira erro visível |
| "Gerar ordem" no Compras voltava vazia | **"Gerar pelo cardápio"** cria ordem a partir de cardápio × previsão − estoque, com bloqueio falado |
| Cotações só listavam | proposta **por item**, comparativo e **adjudicação item a item** |
| Seleção do calendário era um intervalo de datas | seleção **por ocorrência** (data + serviço) até a ordem e a impressão |
| Impressão em lote imprimia todos os serviços | imprime **somente as ocorrências marcadas** |
| Motor de compra sem base (política 0, consumo 0) | política de reposição editável + consumo gravado na baixa |

---

## 3. Evidência de validação por lote

| Lote | API `tsc` | API `build.mjs` | `vitest src/lib/ab` | Frontend `tsc`¹ | `vite build` |
|---|---|---|---|---|---|
| AB-41 | exit 0 | exit 0 | 150/150² | 0 nos arquivos do lote | exit 0 |
| AB-42 | exit 0 | exit 0 | 150/150 | 0 nos arquivos do lote | exit 0 |
| AB-43 | — | — | — | 0 nos arquivos do lote | exit 0 |
| AB-44 | exit 0 | exit 0 | 150/150 | — | — |
| AB-45 | exit 0 | exit 0 | 150/150 | 0 nos arquivos do lote | exit 0 |
| AB-46 | — | — | — | 0 nos arquivos do lote | exit 0 |
| AB-47 | exit 0 | exit 0 | **157/157** | — | — |
| AB-49 | — | — | — | 0 nos arquivos do lote | exit 0 |

¹ O frontend tem ~1000 erros **pré-existentes** de `main` (resolução de
`lib/*/dist` e tipos implícitos em arquivos fora do A&B). Nenhum lote adicionou
erro nos arquivos que tocou; o AB-41 ainda removeu 5 (tipo duplicado em
`Recebimento`).

² AB-41 rodou 17 testes de tela (`Sobras` 9 + `Recebimento` 8) além dos motores.

³ Suíte de tela A&B completa após AB-49: **95/95** em 12 arquivos
(`vitest run src/pages/hotelaria/ab src/lib/ab`).

---

## 4. O que NÃO foi validado (e por quê)

1. **Nenhuma rota nova foi executada contra banco.** As validações são de tipos,
   bundle e motores puros. As rotas de AB-42 (necessidade→OC, política),
   AB-44 (sync, idempotência) e AB-45 (necessidades-selecao) só provam compilar.
2. **Nenhuma homologação visual.** Nada foi aberto em navegador com dados reais.
3. **Divergência de dados do AB-40 não resolvida**: AB-29 registra 313 fichas no
   tenant e AB-34 afirma "0 fichas em produção". Continua exigindo consulta ao
   banco de produção.
4. **FEFO por lote não implementado.** Não existe saldo por lote
   (`hotel_stock_location_balances` não tem lote/validade; `ab_estoque_movimentos`
   é razão, não saldo). Fazer isso direito é migration nova + baixa por lote —
   lote próprio, não remendo.
5. **AB-44 muda contrato de rota interna**: `/internal/ab/estoque/*` agora exige
   `tenantIds`; chamada manual sem o campo recebe 422.

---

## 4.1 Pré-requisitos de ambiente (auditados em 08/12 — ver AB-48)

Homologação está **vazia** (0 fichas, 0 matrizes, 0 cardápios) e **faltam duas
dependências de schema**:

- `hotel_stock_location_balances` (HOTEL-01) — usada pelo sync (AB-42), baixa de
  requisição e recebimento;
- `ab_cotacao_fornecedor_itens` (`202612081000`) — usada pelo comparativo e pela
  adjudicação por item (AB-43).

Sem aplicar essas migrations primeiro, AB-42/43/44 falham em execução em
homologação, mesmo compilando.

## 5. Como validar em homologação antes do merge

1. Subir a branch 6 (contém todas) na Contabo de homologação — **sem tocar
   produção**.
2. Rodar as migrations pendentes (AB-41 a AB-46 não criam migration; a base já
   tem o schema necessário).
3. Cenários mínimos:
   - `/hotelaria/restaurante` → menu mostra "Operação do dia", "Briefing do dia", "Equipe".
   - Compras → "Gerar pelo cardápio" com período sem cardápio: deve retornar
     **"Cálculo pendente · faltam cardápio e previsão"** (não ordem vazia).
   - Estoque → salvar política de um insumo → "Gerar pelo estoque mínimo".
   - Cotações → registrar preços de 2 fornecedores → comparativo marca o menor →
     adjudicar itens → ordens `sugerida` aparecem em Compras.
   - Calendário → marcar 2 datas → "Revisar seleção" → desmarcar uma refeição →
     conferir que ela não entra na compra → "Imprimir selecionadas".
4. Registrar tenant, dados usados e resultado por cenário (briefing §5.3).

---

## 6. Rollback

Nada foi mergeado, então o rollback é descartar as branches. Se um dia forem
publicadas: o deploy da Contabo mantém a imagem anterior
(`DEPLOY_IMAGE=<imagem-anterior>`) e o release de frontend anterior no symlink
`current`.

---

## 7. Próximos passos sugeridos

| Passo | Depende de |
|---|---|
| Homologação dos 6 lotes na Contabo | autorização de deploy em homolog |
| Aprovação e merge 41→46 | decisão do Marcos |
| Teste de integração das rotas novas | banco de homologação |
| FEFO por lote (migration + baixa por lote) | decisão de produto + schema |
| Conferir contagem real de fichas em produção | acesso ao banco |
