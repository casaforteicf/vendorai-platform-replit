# MKT — diagnóstico: criação e desenvolvimento

Data: 2026-12-03 · complemento de `MKT-DIAGNOSTICO-20261203.md`
Foco: (1) a **criação** — copy, arte, marca, formato; (2) o **desenvolvimento** — como o código nasce, é validado e chega à produção.

---

# Parte 1 — Criação

## Evidência

| Fato medido | Número |
|---|---|
| Campos de marca no tenant | **2** (`logoUrl`, `corPrimaria`) |
| Prompts de copy | **1** para todos os canais |
| Exemplos (few-shot) da própria marca no prompt | **0** |
| Campos de prova/objeção no brief | **0** |
| Métrica por criativo (peça) | **0** — só por campanha |
| Fonte tipográfica | inexistente (DejaVu) |

## As 8 falhas de criação

1. **Sem voz de marca.** Não existe tom de voz, palavras proibidas, claims permitidos ou exemplos aprovados. A IA escreve "português correto", não "como o AJ Termas fala".
2. **Um prompt para todos os canais.** Reels, Google Search, landing e WhatsApp têm comprimento, intenção e CTA diferentes; usam o mesmo `SYSTEM_PROMPT`.
3. **Contexto sem prova e sem objeção.** O gerador recebe nome, objetivo, produto, público, oferta e mensagem — nada que sustente promessa.
4. **Zero referência visual.** Nenhuma foto do cliente, nenhum moodboard, nenhuma peça aprovada como referência. Cada geração começa do nada.
5. **Direção de arte pela pauta** (`directionText` usa `temaSugerido`), não pela campanha/oferta.
6. **Sem coerência entre peças irmãs.** Carrossel e lote não compartilham seed/estilo — cada imagem é um universo.
7. **Sem métrica por criativo.** Sabemos o resultado da campanha, nunca "esta peça vendeu". Sem isso, não há aprendizado criativo.
8. **Aprovação por heurística, não por mérito comercial.** A rubrica mede forma (tamanho, verbo, número); não mede "esta peça tem argumento de venda".

## O que "criação de agência" exigiria

| Item | Hoje | Alvo |
|---|---|---|
| Voz de marca | ausente | 5 regras + 3 exemplos aprovados por tenant |
| Brief criativo | 6 campos rasos | oferta numérica, 3 provas, 3 objeções, diferencial |
| Referência visual | nenhuma | 5–10 fotos reais aprovadas como estilo |
| Coerência de lote | nenhuma | seed/estilo compartilhado por campanha |
| Aprovação | rubrica de forma | rubrica de forma **+** checklist comercial |
| Aprendizado | nenhum | métrica por peça alimentando o próximo lote |

---

# Parte 2 — Desenvolvimento

## Evidência

| Fato medido | Número |
|---|---|
| Commits em marketing/30 dias | 47 |
| Alterações no mesmo arquivo de revisão | 17 |
| Testes do módulo | 6 arquivos, todos unitários |
| Teste de integração (gerar → revisar → publicar → lead) | **0** |
| Lint (eslint) | **não existe** |
| Gate de tipos | parcial (`launch-ci` cobre subconjunto) |
| Error tracking (Sentry ou similar) | **não existe** |
| Telemetria de produto em tabela | **não existe** (só log) |
| Feature flags sistemáticas | 179 envs ad hoc, sem sistema |
| Merge → produção | automático em minutos |

## As 10 falhas de desenvolvimento

1. **Merge = produção.** Não há estágio de homologação de UX: o PR aprovado vira produção em minutos, sem flag e sem janela.
2. **Sem lint.** Nem estilo nem erro óbvio de import; o único gate é o `build.mjs`.
3. **Gate de tipos parcial.** `launch-ci` cobre subconjunto; o resto depende do esbuild.
4. **Sem teste de integração do fluxo.** As 6 suítes são unitárias (policy, canal, normalização). O caminho HTTP completo não é testado.
5. **Sem error tracking.** Um 500 em produção só aparece em `docker logs`. Descoberta por print do usuário.
6. **Sem telemetria de produto.** Eventos de marketing são log estruturado; nada consultável.
7. **Estado no cliente.** 12 gravações em `sessionStorage` — o "estado da peça" depende do navegador.
8. **Arquivos monolíticos.** 2.031 e 1.949 linhas no mesmo componente/rota.
9. **Sem versionamento de conteúdo.** Re-render sobrescreve peça aprovada; não há histórico nem rollback de peça.
10. **Paralelismo sem ownership.** Vários agentes no mesmo módulo, sem WIP limit nem arquivo de coordenação.

## Maturidade (1 = inexistente, 5 = referência)

| Dimensão | Criação | Engenharia |
|---|---|---|
| Estratégia/insumo | 2 | — |
| Padrão de qualidade | 2 | — |
| Consistência de marca | 1 | — |
| Medição de resultado | 1 | 1 |
| Automação de teste | — | 2 |
| Observabilidade | — | 1 |
| Governança de release | — | 2 (deploy automático, sem flag) |
| Rollback | — | 3 (deploy) / 1 (conteúdo) |

---

# Plano 30 / 60 / 90

**30 dias — parar de produzir genérico**
- Voz de marca (5 regras + 3 exemplos) e brief com prova/objeção/oferta.
- Bloquear geração sem insumo mínimo.
- Unificar os dois caminhos de geração.
- Alinhar UI ↔ backend (remover "planned" falso).

**60 dias — medir e aprender**
- Telemetria de funil em tabela + painel por origem.
- Métrica por peça (impressão, clique, lead).
- Teste de integração do fluxo completo.
- Error tracking (Sentry free tier) + lint no gate.

**90 dias — consistência de marca**
- Fonte + paleta + referência visual por tenant.
- Coerência de lote/carrossel (seed compartilhado).
- Versionamento de conteúdo com rollback.
- Flags para mudanças de risco (nada direto na main sem flag).

## Regra de parada

Enquanto 30 dias não fechar: **não** trocar modelo de IA, **não** criar tela nova, **não** mexer em estética.
