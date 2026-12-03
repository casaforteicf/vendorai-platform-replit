# MKT — especificação do fluxo (o que é para executar)

Versão 1 · 2026-12-03 · documento de alinhamento, sem código

## 0. Conceitos (para não confundir nas telas)

| Conceito | O que é | O que **não** é |
|---|---|---|
| **Pauta** | ângulo interno do calendário ("Educação: medir o vão") | não é o texto da peça |
| **Copy** | headline + apoio + CTA da peça | não é a pauta |
| **Arte** | foto/vídeo + camada de texto determinística (preset) | não é a IA escrevendo letra na imagem |
| **Destino do CTA** | WhatsApp · landing · formulário Meta/Google | não é decorativo |
| **Tier de imagem** | rascunho (barato) · padrão · premium | não é sempre o topo |

## 1. Plano de mídia

**Usuário:** objetivo, produto, público, oferta, período, orçamento, canais.
**Sistema:** gera campanhas, distribui ações por canal, calcula quantidades.
**Usuário:** edita (campos, canais, quantidades, link do formulário) e **aprova**.
**Saída:** plano aprovado com campanhas e canais fechados.
**Aceite:** campanha aprovada, canais com quantidade de materiais > 0, oferta preenchida.

## 2. Campanha (cockpit)

**Sistema:** mostra total de ações, a preparar, em produção, publicadas, por canal.
**Usuário:** clica em **Preparar materiais**.
**Saída:** ações materializadas no calendário com data e canal.
**Aceite:** cada ação existe, tem data e canal, e aparece na fila.

## 3. Calendário

**Sistema:** agrupa por dia, mostra estágio por cor, respeita filtro.
**Usuário:** arrasta para reagendar, clica para abrir a peça.
**Aceite:** arrastar persiste a data; peça publicada não reagenda.

## 4. Produção (o coração)

Ordem obrigatória:

1. **Copy primeiro** — headline (≤70), apoio (≤140), CTA (≤4 palavras, com verbo). IA redige; sem inventar preço/prazo/número.
2. **Arte depois** — foto/vídeo gerado com direção de arte (respiro para o texto, luz, lente, sem texto queimado).
3. **Composição** — preset (oferta/institucional) + selo de marca + chip + kicker + headline + CTA.
4. **Destino** — CTA resolvido para WhatsApp, landing ou formulário.

**Aceite:** peça tem copy, mídia e destino resolvido antes de aparecer como "Pronto".

## 5. Revisão

**Sistema:**
- nota por rubrica (headline, oferta, prova, CTA, mídia, repetição);
- revisão por IA (ortografia, promessa vaga, CTA fraco) + reescrita sugerida;
- "Salvar texto" **aplica na peça** (recompõe sem custo de IA).

**Usuário:** ajusta, aplica reescrita, aprova.
**Aceite:** aprovada com score ≥ 80 e destino configurado.

## 6. Publicação

**Sistema:** publica no canal (Instagram/Facebook) quando permitido, ou deixa em fila manual.
**Aceite:** publicação com id externo e status rastreável; falha mostra motivo.

## 7. Leads e resultados

**Sistema:** webhook do formulário Meta cria lead com atribuição (campanha/anúncio); painel soma lead, ganho e receita por campanha.
**Aceite:** lead aparece em CRM com origem `meta_lead_form` e a campanha correta no painel.

---

## Status em 2026-12-03

| Etapa | Estado |
|---|---|
| 1. Plano editável + aprovação | ✅ |
| 2. Cockpit por canal | ✅ |
| 3. Calendário + arrastar | ✅ |
| 4. Copy antes da arte (vídeo) | ✅ · **imagem pendente** |
| 4. Direção de arte no prompt | ✅ |
| 4. Composição com presets | ✅ |
| 5. Rubrica + revisão IA + salvar aplica | ✅ |
| 6. Publicação | ✅ existente · **fila central por canal pendente** |
| 7. Lead Meta (webhook) | ✅ código · **falta teste real** |
| 7. Google lead forms | ❌ |
| 7. Painel por origem (form × WhatsApp × landing) | ❌ |
| Fonte da marca | ❌ |
| Carrossel coerente (mesma luz/paleta) | ❌ |

## Decisões que preciso de você (4)

1. **Publicação**: pode ser automática depois de aprovada, ou sempre manual?
2. **Score mínimo** para aprovar: 80 é aceitável, ou exige 90+?
3. **Google leads**: importação de planilha resolve, ou precisa da API do Google Ads?
4. **Fonte da marca**: você tem o arquivo da fonte (ttf/woff) do cliente? Sem isso a peça fica em DejaVu.

Com essas quatro respostas, a ordem de execução fica fechada e não voltamos a mexer no que já está pronto.
