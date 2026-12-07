# MKT-VIDEO-OVERLAY-20261207 — Texto sobreposto no vídeo (burn duplo)

- **Lote:** MKT-VIDEO-OVERLAY-20261207
- **Versão:** v1 (2026-12-07)
- **Origem:** print do usuário — "sobreescrevendo materiais e ficando alinhamento péssimo"
- **Estado:** implementado e validado em build. Não publicado.

## 1. Problema observado

Na revisão, o vídeo mostrava **duas headlines sobrepostas** ("Descubra tudo sobre" e "Planeje suas férias com os pacotes de 2027"), com alinhamento ruim e CTA colidindo.

## 2. Causa

`POST /content-calendar/:id/apply-video-brand` queima o texto no MP4 e grava o resultado em
`automation.videoUrl`. Na aplicação seguinte, a fonte era lida de `automation.videoUrl` — **o próprio
vídeo já com texto** — então o novo texto era queimado por cima do anterior.

O "auto-cura" existente procura o vídeo limpo por `media_assets.metadata.calendarItemId`, mas o vídeo
original montado pelo `photo-video` **não era etiquetado** com esse campo. Resultado: a busca não
achava nada, caía no vídeo com texto e sobrepunha de novo.

Evidência (produção, tenant do print): todos os vídeos com `deterministic_video_overlay` têm
`calendarItemId`; os vídeos **limpos** (fonte vazia) não têm. Ou seja, a fonte limpa existia no
storage, mas era invisível para a busca.

## 3. Correção

1. **`startVendorAiPhotoVideo`** passa a receber `calendarItemId` e a gravar isso em
   `metadata.calendarItemId` no asset do vídeo limpo → a auto-cura passa a encontrar a fonte correta.
2. **Guarda contra burn duplo**: se não houver cópia limpa e o vídeo atual já tiver `textOverlay`,
   o endpoint responde **409 `VIDEO_ALREADY_BRANDED`** com instrução, em vez de empilhar texto.
   Peça corrompida não é produzida em silêncio.
3. **Saída de recuperação na tela**: peça de vídeo que já tem arquivo final ganha o botão
   *"Remontar vídeo com as fotos (base limpa)"*. Peças já estragadas (sem `sourceVideoUrl`) voltam a
   ter base limpa e o texto pode ser aplicado uma única vez.

## 4. Validação

| Gate | Resultado |
|---|---|
| `node build.mjs` (api-server) | **EXIT 0** |
| `vite build` (frontend) | **EXIT 0** |
| Teste em banco de produção (leitura) | confirmado: vídeos limpos sem `calendarItemId`, overlays com |

Execução real de "remontar + aplicar texto" fica para o reteste do usuário (depende de fotos na
Biblioteca e créditos de vídeo).

## 5. Pendente

- Peças já corrompidas continuam corrompidas até o usuário clicar em **Remontar vídeo** (não há como
  reconstruir o texto original de um MP4).
- Alinhamento do overlay em si (posição do bloco headline/CTA) não foi alterado: com o burn duplo
  removido, o texto volta a ficar em uma única camada na posição calculada.

## 6. Atualização

2026-12-07 — causa isolada (burn sobre burn), correção da etiqueta, guarda e botão de recuperação.
