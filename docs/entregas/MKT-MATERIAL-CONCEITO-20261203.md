# MKT-MATERIAL-CONCEITO-20261203 — O material da peça como máquina de estados

- **Lote:** MKT-MATERIAL-CONCEITO-20261203
- **Versão:** v1 (2026-12-03)
- **Origem:** o dono apontou que as correções anteriores eram remendo: *"preciso que faça uma melhoria conceitual completa… sabe para que serve essa ferramenta?"*
- **Branch:** `feat/mkt-material-conceito-20261203`
- **Estado:** implementado e validado (build + 11 testes). Não publicado neste momento.

## 1. Para que serve esta ferramenta (o conceito que faltava)

A tela **Revisão do material** é o **portão humano** de uma peça do plano de marketing.
Uma peça não é "um texto" nem "uma imagem": ela é composta por **três artefatos** que podem
existir ou faltar de forma independente:

| Artefato | O que é | De onde vem |
|---|---|---|
| **Texto** | headline, apoio e CTA | IA de copy com os fatos do Perfil da Empresa |
| **Mídia** | imagem da peça com a marca aplicada | gerador de conteúdo + camada de design |
| **Vídeo** | arquivo final do Reel/Short | montador de vídeo com as fotos da Biblioteca |

O trabalho da tela é: **dizer o que falta, gerar só o que falta, e então pedir aprovação humana**.
Publicação é outra etapa — nunca acontece aqui.

O que estava errado antes: a tela **não sabia** o que existia. Ela disparava o passo de vídeo mesmo
quando a peça **já tinha vídeo final**, e o servidor respondia *"Este vídeo já é arquivo final"* —
um erro correto do backend parecendo defeito do produto. Repetir a geração refazia passos prontos e
gastava crédito.

## 2. Modelo novo: o servidor é a fonte da verdade

### 2.1 `lib/material-pipeline.ts` (função pura, testável)

Recebe o tipo da peça e a geração e devolve o estado de cada artefato:

```
texto:  pronto | pendente
midia:  pronto | pendente
video:  pronto | pendente | nao_aplicavel   (não-vídeo nunca fica "pendente")
nextStep: "texto" | "midia" | "video" | null
hasFinalVideo: boolean
```

### 2.2 `GET /tenants/:tenantId/content-calendar/:id/pipeline`

Somente leitura. Lê o item + a geração e devolve o estado acima. É a **única** fonte que a tela usa
para decidir o que fazer.

### 2.3 Tela: executa só o pendente, em sequência, revalidando

- O botão muda de rótulo conforme o que falta: *Gerar material completo* → *Gerar a imagem* →
  *Montar o vídeo* → *Material completo* (desabilitado).
- Cada execução começa **consultando o pipeline** e roda do `nextStep` em diante, revalidando
  depois de cada passo — repetir o comando **retoma de onde parou**, em vez de refazer tudo.
- **Vídeo com arquivo final nunca é chamado de novo** — fim do erro "Este vídeo já é arquivo final".
- Formato que não é vídeo mostra a etapa como **"Não se aplica"**, em vez de "Pendente".
- Falha em qualquer passo aparece no passo certo, com o motivo, e o botão *Tentar novamente*.

## 3. Testes

`src/lib/material-pipeline.test.ts` — **5/5**:

1. sem geração → tudo pendente, próximo passo `texto`;
2. texto+imagem prontos → próximo passo `video`;
3. com vídeo final → nada pendente, `hasFinalVideo` verdadeiro, **não chama o montador**;
4. formato não-vídeo → etapa `nao_aplicavel`;
5. sem imagem → próximo passo `midia`.

Somados aos 6 do portão de copy (`copy-quality.test.ts`): **11/11**.

Frontend: `vite build` **EXIT 0**. Backend: `node build.mjs` **EXIT 0**.

## 4. O que continua pendente (honesto)

- Execução ponta a ponta real ainda não foi feita em ambiente isolado (homologação sem Storage/créditos).
  Com o pipeline, cada passo agora é observável no log e a tela informa o estado real.
- O endpoint `PATCH /content/:id/design` é aplicado quando há copy; se o gerador já devolve design,
  é sobrescrito com a mesma copy — sem efeito duplo.
- O gate de tipos do deploy continua não cobrindo `content_calendar.ts` (dívida registrada no lote
  MKT-COPY-QUALIDADE-20261203).

## 5. Atualização

2026-12-03 — conceito de três artefatos, estado no servidor e execução incremental implementados.
