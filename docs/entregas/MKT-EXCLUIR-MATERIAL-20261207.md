# MKT-EXCLUIR-MATERIAL-20261207 — Excluir material de uma ação

- **Lote:** MKT-EXCLUIR-MATERIAL-20261207
- **Versão:** v1 (2026-12-07)
- **Origem:** pedido do usuário — "opção de excluir materiais"
- **Estado:** implementado e validado em build. Não publicado.

## 1. O que faltava

A revisão permitia remontar o vídeo, mas não havia como **descartar** um material ruim/duplicado.
Quando a peça ficava com texto sobreposto ou conteúdo sem valor, o usuário não tinha saída: ou
aproveitava a base, ou ficava presa com o material.

## 2. O que foi entregue

Botão **"Excluir material"** na linha *Mídia utilizada* da revisão, com confirmação explícita:

- apaga a geração da peça (`DELETE /tenants/:tenantId/content/:generationId`);
- devolve a ação do calendário para **`planejado`**, sem geração e sem variação
  (`PATCH /content-calendar/:id`);
- o plano, o calendário e as fotos da Biblioteca **não** são tocados;
- confirmação em `AlertDialog` avisando que a ação não pode ser desfeita.

Nenhum endpoint novo foi criado: as rotas de exclusão já existiam, faltava a interface.

## 3. Validação

| Gate | Resultado |
|---|---|
| `vite build --config vite.config.ts` | **EXIT 0** |

Execução ponta a ponta fica para o usuário (apagar de fato o material de uma peça de teste).

## 4. Pendente

- Excluir **campanha inteira** pela visão geral ainda não tem confirmação na UI (existe
  `DELETE /content-calendar/:id` por peça).
- Excluir mídia da Biblioteca tem endpoint (`DELETE /tenants/:tenantId/media/assets/:assetId`) mas
  não foi exposto nesta tela.

## 5. Atualização

2026-12-07 — criação.
