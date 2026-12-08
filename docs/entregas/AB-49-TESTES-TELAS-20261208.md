# AB-49 — Testes das telas novas e correção de regressão de teste

Atualização: 2026-12-08. **Versão 1.0.**
Branch: `feat/ab-46-impressao-lote` (mesma pilha; commit deste lote).
Estado: **implementado e validado tecnicamente**. Não homologado, não publicado.

---

## 1. Objetivo

As duas telas criadas nos lotes anteriores — `RevisaoSelecao` (AB-45) e
`AbCotacoes` reescrita (AB-43) — não tinham teste. Como o resto da validação
está bloqueado por ambiente (ver AB-48), cobrir essas telas é o ganho real
possível sem banco.

---

## 2. O que mudou

### 2.1 `RevisaoSelecao.test.tsx` (novo — 7 testes)

| Teste | Garante |
|---|---|
| um checkbox por refeição de cada data | a tela abre os serviços da data marcada |
| cálculo só das ocorrências marcadas | desmarcar o café remove `cafe_manha` da seleção enviada |
| tabela necessário / estoque / a comprar | os três números aparecem; sem falta vira "—" |
| avisos do cálculo | pendência do servidor aparece para o operador |
| gera a ordem | `gerarOrdemDaNecessidade` recebe exatamente as ocorrências marcadas |
| bloqueio da API | erro "faltam fichas e porções" aparece em `role="alert"` |
| sem seleção | orienta a marcar datas e **não** chama a API |

### 2.2 `AbCotacoes.test.tsx` (novo — 5 testes)

| Teste | Garante |
|---|---|
| abre o comparativo | fornecedores e itens aparecem |
| pré-seleção do menor preço | o select de cada item nasce no `melhor.fornecedorId` |
| adjudicação | `adjudicarItens` recebe `[{ itemId, fornecedorId }]` do menor preço |
| proposta por item | digitar `1,75` envia `precoUnitario: 1.75` (número, não texto) |
| erro da API | "fornecedor sem preço" aparece em `role="alert"` |

### 2.3 Correção de regressão do AB-41 (encontrada agora)

`MapeamentoInsumos.test.tsx` estava **quebrado desde o AB-41**: o lote removeu o
catálogo mock da tela, mas o teste continuava esperando os quatro produtos fixos
e o contador "1 de 4". Como no AB-41 só rodei os dois testes daquele lote
(`Sobras` e `Recebimento`), a quebra passou.

Correção: o teste passou a mockar `listarProdutosEstoque` com os mesmos quatro
produtos — a tela continua sem mock, o mock ficou no teste, que é o lugar dele.
Os 7 testes voltaram a passar.

**Lição registrada:** rodar o **diretório inteiro** (`src/pages/hotelaria/ab
src/lib/ab`), não só os arquivos do lote.

---

## 3. Validação executada (evidência)

| Checagem | Comando | Resultado |
|---|---|---|
| Suíte de tela + libs A&B | `vitest run src/pages/hotelaria/ab src/lib/ab` | **95/95** em 12 arquivos |
| Tipos do frontend | `tsc -p tsconfig.json --noEmit` | 1000 erros pré-existentes; **zero** nos arquivos deste lote |
| Build do frontend | `vite build` | **exit 0** (2m09s) |

Antes deste lote a mesma suíte tinha **7 falhas** (todas em
`MapeamentoInsumos`), herdadas do AB-41.

---

## 4. Limites

- Testes de tela usam o cliente mockado: provam comportamento da UI e o
  contrato de chamada, **não** o backend. Integração real segue bloqueada por
  ambiente (AB-48).
- `BriffingPrint` continua sem teste (impressão; exigiria snapshot de DOM).
- Nenhuma alteração de código de produção neste lote — só testes.

---

## 5. Situação do lote

| Estado | Situação |
|---|---|
| Planejado | sim |
| Em implementação | concluído |
| Implementado | **sim** (testes + correção de teste) |
| Validado tecnicamente | **sim** (95/95, tsc, build) |
| Homologado | não |
| Aprovado | não |
| Publicado | não |
