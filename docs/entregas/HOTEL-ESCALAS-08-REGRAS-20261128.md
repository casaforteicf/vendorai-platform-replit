# HOTEL-ESCALAS-08 — regras de folgas obrigatórias (2/semana e 1 domingo/mês)

Data: 2026-11-28. Base: `main` `ac953b534`.

## Objetivo

Impedir salvar uma escala que não cumpra as regras operacionais:

1. **Mínimo de 2 folgas por semana** em cada semana completa do mês
   (equivale a no máximo 5 dias trabalhados).
2. **Pelo menos 1 domingo de folga por mês** por colaborador.
3. **Nenhum dia sem ninguém trabalhando** — corrige o caso em que todos
   apareciam de folga no dia 31.

## Implementação

- `gerarEscala` reescrito: gera a escala 5x2 do mês com 2 folgas por semana
  completa (3 para 5x2 parcial), um domingo de folga por colaborador,
  distribuição rotativa e reparo de dia sem cobertura. Dias fora das semanas
  completas (ex.: 29–31/12) ficam trabalhados, garantindo o dia 31.
  `12x36` é preservado.
- `problemasEscala` centraliza as pendências que bloqueiam o salvamento:
  semana com menos de 2 folgas, sem domingo de folga e dia sem cobertura.
- **Salvar bloqueado**: se houver pendência, mostra `Não é possível salvar: …`
  com os primeiros itens e não envia o PUT.
- **Trocar período** agora gera a escala automaticamente para o novo mês
  (em vez de herdar as folgas do mês anterior, que deixavam o dia 31 todo de
  folga).
- Botão **Gerar / melhorar escala** aplica o gerador e informa eventuais
  pendências restantes.
- Aba **Validação** lista as pendências que impedem o salvamento.
- Mensagens de validação mais claras: “semana N com X folga(s) (mínimo 2)” e
  “sem domingo de folga no mês”.

## Arquivos

- `artifacts/frontend/src/lib/escala-ab.ts`
- `artifacts/frontend/src/lib/escala-ab.test.ts`
- `artifacts/frontend/src/pages/hotelaria/HotelEscalas.tsx`
- `docs/entregas/HOTEL-ESCALAS-08-REGRAS-20261128.md`

## Validação (local, 2026-11-28)

- `vitest` (escala + xlsx + impressão): **16/16** (inclui geração 5x2,
  domingo de folga, cobertura e bloqueio).
- `vite build`: exit 0.
- `tsc` do frontend: sem erros nos arquivos alterados (erros antigos em outros
  módulos permanecem).
- API inalterada; `tsc launch-ci` + `esbuild`: exit 0.
- Estado real salvo (novembro/2026, 30 pessoas): **55 pendências** antes;
  **0** depois de gerar. Em dezembro gerado: **30 pessoas trabalhando no dia
  31**, 0 sem domingo de folga, 2–3 folgas por semana e cobertura mínima de 19
  pessoas/dia.
- Escala sem colaboradores pode ser salva (não trava o início).

## Publicação

Merge na `main` dispara o auto-deploy da Contabo (backend + frontend).

## Observação sobre o estado atual

A escala de dezembro já salva foi gerada antes desta regra e mantém o dia 31
todo de folga. Depois do deploy, abra a escala, clique em **Gerar / melhorar
escala** e **Salvar** (ou troque o período); o gerador distribui as folgas e
libera o salvamento. O salvamento bloqueia qualquer estado que viole as regras.

## Pendências de dados (inalteradas)

- Aba COZINHA de novembro ausente (a do arquivo está em dezembro, sem folgas).
- Definir turno **Salão P**.
- Tarifas/feriados reais, pares críticos e banco de extras.
