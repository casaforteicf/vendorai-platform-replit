# D-02 — Baseline provisório

- **Lote:** D-02 · **Data:** 2026-11-28 · **Estado:** implementado sem validação completa (baseline provisório)
- **Ambiente:** homologação, auto-login (`/api/auth/homolog-login`)
- **Branch:** `docs/design-01-alinhamento`

## Executado

- Captura: 36 imagens (C2, C3, C5, C6, C7, C8 × 3 viewports × 2 temas), `manifest.json` com SHA-256.
- C1 registrado como não capturável na homologação (auto-login não renderiza o formulário).
- C4 bloqueado: tenant sem leads, não há link de detalhe.
- Baseline `docs/design/baseline-2026-11-28.md/.json`: C2 e C3 pontuados; C5–C8 capturados e não pontuados; D5/D6 não medidos.

## Evidência técnica

- `DESIGN_CAPTURE_BASE_URL=https://homolog.appvendorai.com`, Chrome 158 headless, `puppeteer-core` 25.
- Falhas e skips ficam no `manifest.json`, não viram imagem vazia.
- Ajuste necessário no script: repetir a navegação quando o auto-login redireciona para `/tad` (sem isso as capturas de C3–C8 mostravam a central).

## Avanço em 2026-11-28 (2ª rodada)

- D6 medido por contraste em C2/C3/C6/C7 (`evidencias/atual/d6-teclado-contraste.json`): 0, 4, 3 e 5 falhas AA respectivamente. Teclado não percorrido.
- C2, C3 e C6 pontuados; C7 apenas D6; C5/C8 capturados e não pontuados.
- Tentativa de semear leads para C4: `POST /api/leads` retorna **422** sem `nome` e **500** com `{ tenantId, nome, empresa }` — bloqueio registrado, sem log de servidor acessível.

## 3ª rodada (2026-11-28)

- Teclado percorrido (12 Tabs) em C2/C3/C6/C7: 1, 2, 2 e 1 elementos sem indicador de foco (`evidencias/atual/d6-teclado.json`).
- D5 medido em C5: "Salvar e continuar" com lead/título vazios grava rascunho e exibe "Orçamento salvo"; `aria-invalid=0` → **D5 = 0** (`C5-estado-validacao-1440.png`).
- C5 pontuado (teto 1 por D1); C8 corrigido: as imagens são estado default de `/tad`, não os 5 estados.

## 4ª rodada (2026-11-28)

- C8 capturado em 3 estados: carregando (rede lenta), erro (API bloqueada) e desabilitado (diálogo de orçamento).
- Achado grave: com a API indisponível, `/leads` mostra "Nenhum resultado para os filtros aplicados" — erro indistinguível de vazio. **D4 = 0** em C8.
- C8 pontuado: D1=1, D2=1, D3=1, D4=0, D8=1; D5/D6/D7 não avaliados. Sem permissão não reproduzido (admin super_admin).
- Seed de lead segue 500 (correlationIds 208/237/238); C4 continua bloqueado.

## 5ª rodada — investigação do 500 (2026-11-28)

Tentativas para liberar C4, todas sem sucesso:

| Tentativa | Resultado |
|---|---|
| `POST /api/leads` com `{tenantId, nome}` | 500 (correlationId 237) |
| `POST /api/leads` com `{tenantId, nome, telefone}` | 500 (correlationId 238) |
| `POST /api/leads` com payload completo do schema | 500 (correlationId 208) |
| Wizard "Novo Lead" na UI | abre, preenche, "Salvar e iniciar negócio" não persiste (diálogo permanece) |
| `GET /api/admin/relatos-tecnicos` (endpoint não relacionado) | **500** (correlationId 151) |
| `GET /api/health`, `/api/version` | 404 (não existem) |
| `GET /api/healthz`, `/api/auth/healthz` | 200 |

**Hipótese registrada:** não é o payload do lead — dois endpoints não relacionados falham com erro interno. Indica inconsistência entre código e esquema/dados no ambiente de homologação (migração faltando ou backend parcialmente atualizado). Precisa de log do container ou redeploy de homologação para confirmar; sem SSH nesta sessão, não há como provar.

## Pendente

- Massa de teste (leads + proposta) para C4/C5.
- D5/D6 (teclado, contraste, alvos) e pontuação de C5–C8.
- Validação de build do frontend e teste de paridade via vitest no gate da Contabo.

## Produção

Inalterada. Nenhum deploy.
