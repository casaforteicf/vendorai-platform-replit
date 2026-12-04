# MKT — diagnóstico de falhas do planejamento e da execução

Data: 2026-12-03 · escopo: módulo Marketing (plano → produção → publicação → lead)
Método: leitura do código atual (`main`), histórico de commits e sintomas relatados em tela.

## Evidência objetiva

| Indicador | Número | O que revela |
|---|---|---|
| Commits em marketing (30 dias) | 47 | ritmo alto, pouca consolidação |
| Arquivo mais alterado | `MediaPlanReviewWorkspace.tsx` — **17 vezes** | ponto instável; cada entrega mexeu na mesma tela |
| `content_calendar.ts` | 13 alterações, 1.269 linhas | rota acumulando responsabilidades |
| `ContentProductionQueue.tsx` | 2.031 linhas, 12 alterações | componente monolítico |
| `content.ts` | 1.949 linhas | mesma lógica de copy em dois lugares |
| Testes do módulo | 5 arquivos, **nenhum** cobre revisão→publicação | regressão descoberta por print do usuário |
| `sessionStorage` como estado | 12 gravações | estado de execução vive no navegador |
| `temaSugerido` como fallback de texto | 23 ocorrências | a pauta vaza para copy **e** para prompt de imagem |
| Itens marcados "planned" na UI | 15 | parte já existe no backend (GTM, Business Profile, Lead Ads) |

---

## A. Falhas de planejamento (produto)

1. **Nenhum KPI definido.** Nunca dissemos qual número deveria subir. Sem alvo, layout e modelo de IA viram opinião.
2. **Segmento foco indefinido.** Hotelaria e esquadria têm vocabulário, oferta e prova diferentes; o código já precisou de `ContextoNegocio` para não sugerir "obra entregue" a hotel.
3. **Brief raso.** A campanha tem 15 campos, nenhum de **prova** e nenhum de **objeção**. Copy específica não nasce de brief genérico.
4. **Sem definição de pronto por etapa.** "Build verde + merge" foi tratado como entrega; não havia critério de aceite funcional.
5. **Escopo por tela, não por jornada.** Melhoramos telas isoladas sem fechar o caminho do lead (peça → clique → formulário → CRM → receita).

## B. Falhas de arquitetura

6. **Dois caminhos de geração com regras diferentes.**
   - lote (`media-plan-auto-production.ts`) já gera copy (`copySource: "ai_auto"`);
   - manual (`apply-video-brand`) compunha com `temaSugerido` até ontem.
   O mesmo produto produz peças com critérios distintos conforme o botão clicado.
7. **Direção de arte pela pauta.** `directionText()` usa `temaSugerido` para o prompt da imagem — a foto é dirigida pelo ângulo interno, não pela campanha/oferta.
8. **Estado no `sessionStorage`.** 12 gravações; recarregar/limpar o navegador muda o comportamento da revisão.
9. **Arquivos monolíticos.** Quatro arquivos acima de 1.200 linhas concentram copy, arte, revisão e publicação.
10. **Fallback de headline espalhado.** 23 pontos escolhem texto diferente (design → brief → cópia → pauta).
11. **Sem teste de ponta a ponta.** Nenhum cobre "gerar peça → revisar → salvar → publicar → lead".
12. **UI desalinhada do backend.** 15 recursos "planned" na Central de Conexões; GTM, Business Profile e Lead Ads já têm rota/tabela.

## C. Falhas de processo

13. **Módulo tocado por vários agentes ao mesmo tempo** (hub novo, máquina de estados da peça, qualidade). Cada entrega envelheceu no mesmo dia.
14. **Validação só técnica.** `build` verde ≠ funcional; três defeitos (nota falsa, salvar sem redesenhar, editor abrindo vazio) só apareceram no print.
15. **Sem telemetria de funil.** Eventos de marketing vão para log estruturado, sem tabela — não há como medir nada.
16. **Sem versionamento de conteúdo.** Re-render sobrescreve a peça aprovada; não há "voltar à versão anterior".
17. **Decisão sem dado real.** Sem acesso à base, ajustes foram por leitura de código.

## D. Falhas de negócio e risco

18. **Publicação sem política.** Não há regra de quem aprova o quê por canal.
19. **Custo de IA sem teto por tenant.** Tier barato por padrão, mas nenhum limite/orçamento.
20. **Atribuição incompleta.** Google Lead Forms não tem entrada; vínculo lead↔peça depende de `ad_id` casar.
21. **Consentimento/LGPD** do formulário não é registrado junto ao lead.

---

## Por que você viu o que viu

| Sintoma | Causa raiz |
|---|---|
| "Não gera o que planejamos" | brief raso (3) + direção de arte pela pauta (7) + copy opcional em um dos caminhos (6) |
| "Parece que não funciona" | dois caminhos divergentes (6) + estado no navegador (8) + fallback espalhado (10) |
| "Já pedi isso e voltou" | arquivos instáveis (9) + edição paralela (13) + sem teste de ponta a ponta (11) |

## Correções, em ordem de impacto

| # | Correção | Esforço | Depende de |
|---|---|---|---|
| 1 | Brief com prova/objeção/oferta numérica; bloquear geração sem insumo | 2–3 d | decisões 2–5 |
| 2 | Unificar geração num único pipeline (lote e manual chamam o mesmo) | 2 d | — |
| 3 | Direção de arte derivada da campanha (não da pauta) | 1 d | 1 |
| 4 | Fonte de verdade da peça no servidor (aposentar sessionStorage) | 2 d | 2 |
| 5 | Teste de ponta a ponta (peça → publicação → lead) | 2 d | 2 |
| 6 | Telemetria de funil em tabela + painel por origem | 1 d | — |
| 7 | Versionamento de conteúdo (re-render não sobrescreve aprovada) | 1 d | 4 |
| 8 | Alinhar UI ↔ backend (remover "planned" falso) | 2 h | — |
| 9 | Fonte da marca, presets extras, carrossel coerente | 3 d | 1–3 |

## Decisões pendentes (9)

Negócio: 1) KPI; 2) segmento foco; 3) oferta com número; 4) três provas; 5) três objeções.
Operação: 6) publicação automática ou manual; 7) score mínimo; 8) Google por importação ou API.
Ativo: 9) arquivo da fonte da marca.

## Regra de parada

Até as correções 1–4 fecharem: **não** mexer em estética, **não** trocar modelo de IA, **não** criar tela nova no marketing.
