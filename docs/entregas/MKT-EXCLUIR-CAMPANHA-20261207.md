# MKT-EXCLUIR-CAMPANHA-20261207 — Excluir a campanha inteira

- **Lote:** MKT-EXCLUIR-CAMPANHA-20261207
- **Versão:** v1 (2026-12-07)
- **Origem:** pedido do usuário — "quero a opção de excluir a campanha toda"
- **Estado:** implementado e validado em build. Não publicado.

## 1. O que faltava

Só existia exclusão **por peça** (material). Uma campanha com 10–34 ações sem valor obrigava a excluir
peça por peça, e a campanha continuava no planejamento.

## 2. O que foi entregue

### Backend — `DELETE /tenants/:tenantId/media-plan/:planId/campaigns/:campaignId`

- valida tenant e posse do plano;
- remove a campanha do JSON do plano (`conteudo.campanhas`);
- apaga as **ações do calendário** daquela campanha (vínculo pelo prefixo do pilar:
  `"<nome da campanha> · <pilar>"`, com fallback para pilar igual ao nome);
- apaga as **gerações** vinculadas a essas ações (texto, imagem, vídeo);
- as demais campanhas e o plano continuam intactos;
- se o plano estava **aprovado**, volta para **`em_revisao`** com versão incrementada (excluir campanha
  é edição de planejamento);
- registra `warn` no log com campanha, nº de ações e de gerações excluídas;
- resposta devolve `acoesExcluidas`, `geracoesExcluidas`, `campanhasRestantes` e `statusPlanejamento`.

### Frontend — cartão da campanha (Visão geral do Marketing)

Ícone de lixeira ao lado de **"Abrir campanha"**, com confirmação que descreve exatamente o que será
apagado (ações + gerações), avisa que as outras campanhas continuam e que o planejamento volta para
revisão. Após excluir, a lista recarrega e mostra um aviso com o total de ações removidas.

## 3. Validação

| Gate | Resultado |
|---|---|
| `node build.mjs` (api-server) | **EXIT 0** |
| `vite build` (frontend) | **EXIT 0** |

Execução ponta a ponta (excluir uma campanha real) fica para o reteste do usuário — é destrutivo e
não deve ser disparado por script sem confirmação humana.

## 4. Riscos e mitigação

- **Destrutivo**: a confirmação descreve o impacto e não há exclusão silenciosa.
- **Regeneração automática**: o `GET /content-calendar` recria lote quando o plano tem campanhas e o
  calendário está vazio; excluir **uma** campanha não dispara isso (as outras ações existem).
- **Mídias na Biblioteca** não são apagadas (ficam como histórico); a peça e as gerações saem.

## 5. Atualização

2026-12-07 — criação.
