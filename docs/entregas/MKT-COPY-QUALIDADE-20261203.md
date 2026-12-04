# MKT-COPY-QUALIDADE-20261203 — Copy gerada com fatos do negócio + portão de qualidade

- **Lote:** MKT-COPY-QUALIDADE-20261203
- **Versão:** v1 (2026-12-03)
- **Origem:** revisão de material no tenant **Aj termas irai** gerava texto sem valor — exemplo real na tela: apoio **"Entenda as opções disponíveis e o que faz a diferença na sua escolha."**
- **Branch:** `feat/mkt-copy-quality-20261203`
- **Estado:** implementado e validado tecnicamente (build + 6 testes). Não publicado.

## 1. Diagnóstico (dados de produção)

Tenant `25632d04-dfba-4d51-a43a-554426b12096` ("Aj termas irai"), campanha "Aquisição de novas
oportunidades" · produto "Pacote tiradentes 2027" · oferta "Reserve agora!".

O Perfil da Empresa **tem** material forte: 689 caracteres de diferenciais (All-Inclusive,
Open Bar + Open Food, famílias com crianças…).

**O endpoint de copy não lia nada disso.** `POST /content-calendar/:id/ai-copy` montava o contexto
apenas com tema, canal, formato e campos genéricos da campanha
(`Público: "Consumidor final"`, sem diferenciais). Sem fato concreto e com a regra "não invente
preços/prazos", o modelo só podia escrever enchimento — e escreveu.

Agravantes encontrados no caminho:

1. nada validava a saída: o prompt proibia "saiba mais"/"conheça", mas o modelo escapou com
   "entenda as opções disponíveis";
2. `campaign.oferta` ("Reserve agora!") era repassado como `desiredCta` (que espera um código de
   tipo de CTA), então a instrução de CTA saía sem sentido.

## 2. Correção

### 2.1 Contexto com fatos reais (`routes/content_calendar.ts`)

Antes da chamada, o endpoint passou a carregar o **Perfil da Empresa**:

```
Marca anunciada, Segmento, Público do negócio,
Diferenciais reais (use como FATOS, sem inventar), Tom de voz
```

Somado ao tema/canal/campanha que já existia. Sem perfil preenchido, o comportamento continua o
anterior (não bloqueia).

### 2.2 Portão de qualidade (`lib/copy-quality.ts`)

Verificação determinística da saída (sem custo de IA):

- **Bloqueantes:** frase vazia ("entenda as opções", "o que faz a diferença", "saiba mais",
  "descubra tudo", "imperdível", "qualidade e confiança"…), headline repetindo o tema,
  headline fora de 18–70 caracteres, apoio curto demais, CTA ausente ou sem verbo de ação.
- **Avisos (não bloqueiam):** ausência de qualquer elemento concreto (número, moeda, amenidade,
  produto, lugar), apoio acima de 140, CTA acima de 6 palavras.

Fluxo: se houver bloqueante, o endpoint faz **uma segunda tentativa** com instrução corretiva
citando os problemas. Se ainda falhar, responde **502 com o motivo** — em vez de entregar texto
vazio para o usuário aprovar.

## 3. Testes

`src/lib/copy-quality.test.ts` — **6/6 passam**:

1. rejeita exatamente a copy vazia observada em produção;
2. aceita copy com fato concreto e CTA com verbo;
3. rejeita headline que repete o tema;
4. rejeita CTA sem verbo;
5. avisa (sem bloquear) quando não há elemento concreto;
6. instrução corretiva cita os problemas encontrados.

`node build.mjs` (esbuild) → **EXIT 0**.

## 4. O que ainda não foi tratado (registrado)

- **`/content/generate`** (geração do material completo) já recebe o Perfil da Empresa e os
  diferenciais via `buildBrandContext`, mas **não passa pelo portão**: uma legenda genérica ainda
  pode ser aceita. Próximo passo natural é aplicar o mesmo gate (adaptado a legenda longa).
- **`desiredCta: campaign.oferta`** em `routes/content.ts` continua semanticamente errado
  (oferta ≠ tipo de CTA). Precisa de decisão de contrato antes de mexer.
- O tenant **Aj termas irai** está cadastrado com `segmento = "servicos"`; com isso a UI de cota e
  outras telas podem tratá-lo como serviço genérico em vez de hotelaria.

## 5. Atualização

2026-12-03 — lote criado a partir do print do usuário ("gerando conteúdo sem valor").
