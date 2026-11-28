# MKT-CTAFIX — Destino do CTA amarrado à campanha

Data: 2026-11-28
Branch: `feat/mkt-cta-site-match` (base `main` @ fde651f11)

## Problema
O CTA usava a **landing page mais recente do tenant**. Se o tenant tinha um site
antigo/irrelevante publicado, o botão apontava para o lugar errado (ex.: slug de outro
negócio), e rótulo e URL podiam divergir.

## Correção
- `publishedSites` lista apenas sites **publicados** do tenant.
- `siteMatchesCampaign` (contrato puro + 3 testes) exige correspondência entre
  **nome/slug do site** e um dos identificadores da peça: **nome da campanha**,
  **produto/serviço** ou **nome fantasia/razão social** do tenant.
- Se o tenant tem **um único site publicado**, ele é usado (sem ambiguidade).
- Sem correspondência → **CTA sem URL** (a revisão mostra “Destino não configurado”)
  em vez de apontar para o site errado.
- Guardas de host:
  - WhatsApp só aceita `wa.me`/`whatsapp.com`;
  - LP só aceita `*.appvendorai.com`.
- Cache por tenant evita consulta repetida.

## Validação
- API build **EXIT 0**.
- Testes: vendor-brain **54/54** (inclui 3 novos); funil **7/7**.

## Consequência esperada
Peças cuja campanha ainda não tem LP publicada com o nome da campanha ficam **sem destino**
até a LP correta ser publicada — melhor do que mandar o cliente para o site errado.
