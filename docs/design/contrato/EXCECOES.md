# Exceções ao padrão de design

Regra: exceção é **divergência legítima e registrada**, não estilo solto. Toda exceção tem dono, prazo e condição de remoção. Exceção repetida em três telas deixa de ser exceção: vira contrato (atualiza `contrato/` e rubrica na mesma versão).

## Como registrar

| Campo | Conteúdo |
|---|---|
| id | `EX-<ano>-<sequencial>` |
| data | abertura |
| cenário | C1–C8 ou rota |
| regra violada | dimensão e item (ex.: D1 — hex literal) |
| motivo | por que a regra não se aplica agora |
| dono | pessoa/agente responsável pela remoção |
| prazo | data limite |
| condição de remoção | o que precisa estar pronto |
| status | aberta / em remoção / removida |

## Exceções abertas

| id | data | cenário | regra | motivo | dono | prazo | condição de remoção | status |
|---|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | — | — |

Nenhuma exceção registrada em 2026-11-28. A primeira captura (D-02) pode abrir exceções para telas cujo custo de correção exceda o lote.

## Regras de remoção

- Remover exige a medição que comprova: nota do cenário antes/depois no baseline.
- Exceção vencida não some da tabela: muda para `status = vencida` e sobe na prioridade do próximo lote.
- Exceção não pode ser usada para justificar violação nova em outra tela.
