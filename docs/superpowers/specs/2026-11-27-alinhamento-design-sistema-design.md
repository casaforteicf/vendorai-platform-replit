# Alinhamento do design do sistema — norma, cenários e rubrica

Data: 2026-11-27
Status: desenho aprovado pelo solicitante em 2026-11-27; este texto aguarda a revisão final antes da implementação. Não altera nenhuma tela por si: define como a norma é escrita, provada e cobrada.
Base: `origin/main` em `da9289bc4`.
Relação com o padrão vigente: operacionaliza o `docs/ux/VENDORAI-UNIFIED-UX-STANDARD-V1.md` (fases 0–4) sem substituí-lo; onde os dois divergirem, este documento prevalece sobre **como medir**, e o padrão v1 prevalece sobre **o que é desejável**.

## 1. Objetivo

Transformar o padrão visual e de UX (hoje um texto aprovado) em um modelo executável: uma norma atômica e testável, um conjunto fixo de cenários de referência, uma rubrica com evidência obrigatória e um ciclo de melhoria por lotes que produz nota, delta e dono.

O resultado esperado não é "todas as telas bonitas". É poder responder, para qualquer tela, **quanto ela está alinhada, com que prova, e o que falta** — e que a resposta seja comparável entre lotes e entre agentes.

## 2. Problema e evidências

Medições feitas em 2026-11-27, em `artifacts/frontend/src`:

- **173 páginas** em `src/pages`, com roteamento dividido entre `App.tsx`, `AppLegacy.tsx` e páginas que montam rotas próprias.
- **5 folhas concorrentes** de estilo global: `index.css` (398 linhas), `vendorai-ui2.css` (588), `ui-standard.css` (1022), `dark-theme.css` (191), `vendor-brand.css` (114). A precedência depende da ordem de import e de `!important`.
- **~2.769 ocorrências de cor hex em 190 arquivos**, incluindo 65 usos de `#f97316` e 43 de `#ff4b12` — laranjas que o padrão v1 manda remover.
- **60 primitivos** em `components/ui`, mas sem contrato escrito de variantes e estados.
- O padrão v1 é prosa: não há teste, rubrica nem artefato de comparação. "Concluído" depende de quem avalia.
- Sintoma direto: commits recentes corrigem tema tela a tela (`e47d7ba7e`, `50a53e9d7`). Cada correção isolada pode ser desfeita pela próxima tela que não segue o mesmo critério.

Consequência: não existe base comum para um agente provar que melhorou, nem para outro verificar sem refazer o trabalho. O custo aparece como retrabalho e como regressão silenciosa.

## 3. Princípios

1. **Norma executável.** Regra que não pode ser verificada por teste, script ou evidência visual não entra na norma.
2. **Evidência antes da nota.** Nível 2 ou 3 sem captura datada e commit de referência é inválido.
3. **Corrigir na camada certa.** Token ausente se resolve em token; componente errado, no contrato; só o layout se resolve na tela.
4. **O padrão aprende por exceção repetida.** Uma divergência legítima é exceção com dono e prazo; a mesma exceção em três telas vira contrato.
5. **Lotes pequenos e reversíveis.** Nenhuma migração visual em massa; cada lote tem entrada, saída e nota.
6. **Sem veredito sem prova.** Build verde e import de CSS não homologam tela.
7. **Produção intocada até promoção** pelo fluxo de release já aprovado (homologação → gates → produção).

## 4. Artefatos e onde vivem

```
lib/vendor-brand/src/tokens.ts        primitivos da marca (TS, consumido fora do CSS)
lib/vendor-brand/src/theme.css        primitivos + aliases semânticos (--vendor-*)
artifacts/frontend/src/styles/
  semantic-tokens.css                 NOVO: camada semântica + remapeamento .dark
docs/design/
  contrato/
    tokens.md                         regras das 3 camadas e proibições
    componentes.md                    contrato dos 12 primitivos núcleo
    EXCECOES.md                       exceções com dono, prazo e condição de remoção
  cenarios/
    C1-login.md … C8-estados.md       fichas de cenário
  RUBRICA.md                          dimensões, níveis, teto estrutural, evidência
  baseline-<data>.md                  retrato medido (tabela + prioridades)
  baseline-<data>.json                mesma medição em formato comparável
  evidencias/atual/                   capturas do baseline corrente (sobrescritas)
scripts/
  design-audit.mjs                    varredura estática (D1/D2 parcial)
  design-capture.mjs                  captura puppeteer dos cenários
design.config.json                    cenários, rotas, viewports, temas, seletores
```

`semantic-tokens.css` é importado antes das folhas existentes e contém **somente** definições de token — nenhuma regra de seletor de página.

Compatibilidade: o D-01 introduz a camada primitiva (ex.: `--vendor-blue-600`) e mantém os nomes atuais (`--vendor-primary`, `--vendor-canvas`, `--vendor-surface`…) como **aliases semânticos** apontando para ela. Nenhuma tela precisa ser renomeada para o lote começar; o que muda é de onde o valor vem.

### 4.1 Camadas de token

| Camada | Exemplos | Onde pode ser definida | Quem consome |
|---|---|---|---|
| Primitivo | `--blue-600`, `--slate-900`, `--space-4` | `theme.css` (espelhado em `tokens.ts`) | só a camada semântica |
| Semântico | `--vendor-surface`, `--vendor-surface-raised`, `--vendor-text`, `--vendor-text-muted`, `--vendor-border`, `--vendor-focus`, `--vendor-overlay`, `--vendor-danger`, `--vendor-success` | `semantic-tokens.css` | componentes e telas |
| Componente | `--vendor-button-primary-bg` | `semantic-tokens.css` | só o primitivo correspondente |

Regras:

- Feature e tela usam **apenas** token semântico. Cor literal (`#rrggbb`, `rgb()`, `hsl()`) fora de `theme.css` e `semantic-tokens.css` é violação de D1, exceto em SVG de asset e conteúdo gerado (imagem/render).
- Tema escuro **só** remapeia semânticos em `.dark`. É proibido seletor de tema por tela (`.dark .minha-tela`, classe de módulo condicionada a tema).
- Espaçamento e raio seguem escala (`--vendor-space-1..8`, `--vendor-radius-*`); valor avulso em layout é dívida registrada, não regra nova.
- O laranja sai das superfícies de interface; a paleta azul do padrão v1 (`#2563EB` / `#1D4ED8` / `#EFF6FF`) permanece a primária.

### 4.2 Paridade entre TS e CSS

Um teste lê os primitivos de `tokens.ts` e de `theme.css` e falha se um valor existir em um e não no outro (nome ou valor), usando um mapa explícito de nomes TS → custom property. Sem isso, o TS usado por e-mail/PDF/mobile diverge do CSS do app em dois lotes. O teste roda no gate local/Contabo.

### 4.3 Contrato de componentes

`contrato/componentes.md` cobre os **12 primitivos núcleo**: button, input, field/label, card, table, tabs, dialog, sheet/drawer, badge, alert/toast, empty, skeleton.

Para cada um, o contrato declara: propósito, anatomia, variantes permitidas, tamanhos, **estados obrigatórios** (default, hover, focus, disabled, loading quando aplicável, error quando aplicável), regras de acessibilidade (alvo ≥ 44 px, foco visível, nome acessível, não depender só de cor), **quando não usar** e um exemplo de referência (rota + cenário).

Regras de composição:

- Página compõe primitivos; não cria botão, card, tabela, modal ou badge local.
- Variante nova exige atualização do contrato no mesmo lote, com justificativa e exemplo.
- Divergência legítima (ex.: canvas especializado) entra em `EXCECOES.md`, nunca como estilo solto.
- Estado "em integração"/indisponível é estado do produto: precisa ser legível e **não** parecer botão ativo.

## 5. Cenários de referência

Unidade do cenário: **tipo de tela**, ancorado em rota real. Versão **v1 congelada em 8 cenários**; trocar um cenário exige registrar qual sai e por quê.

| # | Cenário | Rota âncora | Perfil | O que exercita |
|---|---|---|---|---|
| C1 | Login público | `/login` | anônimo | marca, foco, erro de credencial, ausência de shell autenticado |
| C2 | Launcher / central | `/tad` | admin do tenant | shell, grade de módulos, estado "em integração", tema escuro |
| C3 | Lista com filtros | `/leads` | gestor de CRM | tabela, filtros, ações em lote, vazio, card no mobile |
| C4 | Detalhe com abas | `/leads/:id` | gestor de CRM | Voltar com rota-pai, breadcrumb, abas, estados |
| C5 | Formulário com validação | `/propostas` (criação); `/propostas/:id` (edição) | vendedor | rótulo persistente, erro junto ao campo, confirmação de saída |
| C6 | Dashboard com métricas | `/vendi/operacoes` | admin do tenant | cards, gráfico, skeleton, densidade, tema escuro |
| C7 | Tabela densa no mobile | `/admin/financeiro` e `/comissoes` | financeiro | rolagem, hierarquia, ações identificáveis em 360 px |
| C8 | Estados transversais | C2 + telas de C1–C7 | perfis variados | vazio, carregando, erro, sem permissão, desabilitado |

C8 não tem captura própria obrigatória: reaproveita as imagens de C1–C7 nos estados que elas exibem e acrescenta as capturas manuais de erro, sem permissão e desabilitado. A ficha de C8 lista qual estado foi observado em qual tela, com a prova correspondente.

Cada ficha em `docs/design/cenarios/` contém, sem placeholder: objetivo, rota, perfil e permissão, dados de teste, passos, viewports (360/768/1440), temas (claro e escuro), critérios observáveis por dimensão, âncora visual (arquivo + commit + data) e o que **não** é escopo do cenário.

Condições de dados:

- Captura e avaliação usam **tenant de homologação** com dados de teste; nunca produção.
- Navegação é somente leitura; nenhuma captura cria, altera ou apaga dado de negócio.
- Estado "sem permissão" usa usuário de teste com papel restrito; se o ambiente não tiver esse usuário, o estado é registrado como pendência do lote, não como "não se aplica".

## 6. Rubrica

8 dimensões, nota inteira de 0 a 3 por cenário.

| Dim. | Nome | Nível 2 exige (com evidência nos 3 viewports e 2 temas) |
|---|---|---|
| D1 | Tokens e tema | nenhuma cor literal fora da camada de token nos arquivos da tela; claro/escuro sem regra de tema por tela |
| D2 | Componentes | usa apenas primitivos do contrato; nenhuma variante local de botão/card/tabela/modal |
| D3 | Hierarquia e próxima ação | título + descrição curta e **uma** ação primária visível sem rolar |
| D4 | Estados funcionais | carregando, vazio, erro, sem permissão e desabilitado presentes e distinguíveis entre si |
| D5 | Formulários e dados | rótulo persistente, erro junto ao campo, ação destrutiva com confirmação |
| D6 | Acessibilidade | teclado percorre a tela, foco visível, contraste AA, alvo ≥ 44 px |
| D7 | Responsividade | 360/768/1440 sem corte de conteúdo nem rolagem horizontal acidental |
| D8 | Navegação e conteúdo | Voltar com destino explícito em página interna; nome igual ao do menu; PT-BR simples |

Semântica dos níveis:

- **0 — ausente:** a regra não existe na tela e não há evidência de tentativa.
- **1 — parcial:** existe em parte dos viewports/estados, ou existe sem evidência completa.
- **2 — atende:** cumpre a coluna acima com captura datada e commit registrado.
- **3 — referência:** atende e é citado no contrato como exemplo para outras telas, com link.

Regra de teto (estruturais): **D1, D2, D4 e D6** travam a nota. Se qualquer uma delas estiver abaixo de 2, o cenário não pode passar de **1**, independentemente da média.

Agregações:

- Nota do cenário = média simples das 8 dimensões.
- **"Alinhado"** = média ≥ 2,5 **e** todas as estruturais ≥ 2.
- Nota do módulo = média dos cenários que o exercitam. Módulo sem cenário é **"não medido"**, nunca "ok".

Evidência e validade:

- Todo nível ≥ 2 exige screenshot por viewport e tema, mais registro do teste de teclado (passos e resultado).
- A evidência vence quando `git diff` do commit da captura até o commit avaliado toca `artifacts/frontend/src`, `lib/vendor-brand/src` ou o contrato; até recapturar, a nota máxima é 2 e o motivo é registrado no baseline.
- Calibração: C2 é avaliado duas vezes antes do primeiro baseline, por dois avaliadores distintos (agente e revisor). Divergência de mais de um nível vira regra escrita na rubrica antes de medir os demais cenários.
- Duas execuções no mesmo commit devem produzir as mesmas notas; divergência indica critério ambíguo, não "sorte".

## 7. Evidência e automação

### 7.1 `scripts/design-audit.mjs` — varredura estática

Produz relatório JSON + Markdown com: cor literal por arquivo/linha, `!important`, estilo inline em JSX, seletor de tema por feature, e contagem por diretório. Alimenta D1 e parte de D2; não substitui inspeção visual.

Saída obrigatória no relatório: comando executado, commit, data, versão do script e caminho do log.

### 7.2 `scripts/design-capture.mjs` — captura

- Usa `puppeteer`, já presente no `api-server`; nenhuma dependência nova paga.
- Configuração em `design.config.json`: cenário → rota, seletor de espera, viewports, temas, perfil.
- Credenciais por variável de ambiente (`DESIGN_CAPTURE_BASE_URL`, `DESIGN_CAPTURE_EMAIL`, `DESIGN_CAPTURE_PASSWORD`), apontando para homologação e nunca commitadas.
- Gera `docs/design/evidencias/atual/C<n>-<viewport>-<tema>.png` e `manifest.json` com rota, viewport, tema, commit, data e hash da imagem.
- Espera explícita por seletor e por ausência de skeleton; falha de captura é erro do lote, não imagem em branco aceita.

### 7.3 O que continua manual

- Teste de teclado por cenário (percurso e foco visível).
- Estados que dependem de dado difícil: erro de rede, sem permissão, limite de plano.
- Confirmação de conteúdo e de navegação (Voltar com destino explícito, nome igual ao menu).

O manual é registrado na ficha do cenário com passos e resultado, não só "ok".

### 7.4 Execução

- Rodar em homologação; nunca contra produção.
- Comandos, log e commit anexados ao registro do lote em `docs/entregas/`.
- GitHub Actions continua bloqueado; a validação é a execução local/Contabo, com evidência guardada.
- `docs/design/evidencias/atual/` guarda só o baseline corrente (sobrescrito). O histórico é o próprio git; PNGs antigos são podados a cada baseline para não inflar o repositório.

## 8. Ciclo de melhoria e lotes

Ciclo, repetido por lote:

1. **Medir** — auditoria estática + captura + rubrica nos 8 cenários.
2. **Escolher** — 1 cenário × 1–2 dimensões, priorizando estruturais baixas (D1, D4), porque são elas que travam a nota.
3. **Corrigir na camada certa** — token → `semantic-tokens.css`; componente → contrato; layout → tela.
4. **Re-medir** — recapturar, atualizar baseline e registrar o **delta**, não apenas a nota nova.
5. **Registrar** — divergência legítima em `EXCECOES.md`; exceção repetida em 3 telas vira contrato na mesma versão.
6. **Publicar** — homologação → gates → promoção pelo fluxo existente. Sem merge/deploy automático por push.

| Lote | Entrega | Produção |
|---|---|---|
| **D-01 Fundação** | `semantic-tokens.css`, contrato dos 12 primitivos, teste de paridade, `design-audit.mjs`, `design-capture.mjs`, `design.config.json`, 8 fichas de cenário | Não |
| **D-02 Baseline** | Primeira medição C1–C8, `baseline-<data-de-execução>.md/.json`, ranking de prioridade | Não |
| **D-03 Piloto** | C2 (`/tad`) e C6 (`/vendi/operacoes`) corrigidos e validados em homologação | Só após gate |
| **D-04 Operacional** | C3/C4 (CRM), C5 (formulário), C7 (mobile/financeiro), C8 (estados) — 1 PR por cenário, antes/depois + delta | Após gate |
| **D-05 Fechamento** | Re-medição geral, relatório de evolução, exceções com dono e prazo | Não |

D-01 e D-02 formam o plano imediato. D-03 a D-05 dependem do baseline: a ordem dos cenários em D-04 pode mudar, desde que o motivo esteja registrado no relatório de D-02.

Ranking de prioridade do D-02: menor média primeiro; empate resolvido pela estrutural mais baixa; persistindo, pela tela com mais rotas afetadas. Sem "nota de cortesia" para módulo não medido.

Critérios de saída por lote:

- **D-01:** teste de paridade verde; contrato cobre os 12 primitivos sem "TBD"; as 8 fichas completas; `design-audit.mjs` roda e reproduz o relatório; `design-capture.mjs` captura C1 e C2 em homologação com `manifest.json` válido.
- **D-02:** 8 cenários medidos com evidência; nenhuma nota 2+ sem screenshot; baseline e JSON consistentes; prioridades com dono.
- **D-03 e D-04:** delta ≥ +0,5 na média do cenário, nenhuma estrutural < 2, retrocesso em qualquer dimensão explicado; validação em homologação registrada.
- **D-05:** re-medição dos 8 cenários; relatório com evolução por dimensão; exceções remanescentes com responsável e prazo.

## 9. Governança e exceções

- `EXCECOES.md` registra: id, cenário, regra violada, motivo, dono, prazo e condição de remoção.
- Exceção não some sem nota de remoção e sem a medição que comprova.
- Nesta versão a rubrica **não bloqueia merge sozinha**; o gate é a validação do lote em homologação. Gate automático na `main` fica para um lote posterior (D-06), depois que o baseline mostrar que o critério é estável.
- Nenhum agente declara "alinhado" sem baseline datado; e nenhum módulo entra como "concluído" por ter trocado tokens.

## 10. Riscos e mitigação

| Risco | Mitigação |
|---|---|
| Captura desatualizada vira "prova" | âncora datada com commit; nota cai para 2 quando arquivos mudam |
| Dois avaliadores divergirem | calibração dupla em C2 e regra escrita antes do baseline |
| Escopo explodir para 173 telas | 8 cenários congelados por versão; novo cenário só entra saindo outro |
| CSS global quebrar tela não migrada | migração por camada, sem trocar valores; smoke nas rotas C1–C8 antes de publicar |
| "Bonito, mas vazio" | estruturais D1/D2/D4/D6 travam a nota em 1 |
| Evidência inflar o repositório | pasta `atual/` sobrescrita; histórico no git, PNG antigo podado |
| Credencial de captura vazar ou tocar produção | env vars, conta de leitura, base homolog; proibido apontar para produção |
| Rubrica virar burocracia | 8 dimensões, nota inteira, sem planilha por tela; só cenários |

## 11. Validação do próprio modelo

Provas que o modelo funciona antes de medir telas:

1. Teste de paridade falha quando um primitivo é adicionado só de um lado (fixture).
2. `design-audit.mjs` detecta cor literal plantada em arquivo de fixture e não gera falso positivo nos arquivos de token.
3. `design-capture.mjs` gera as 6 imagens de C1 (3 viewports × 2 temas) em homologação com manifesto válido.
4. Dupla avaliação de C2 diverge no máximo um nível por dimensão.
5. Duas execuções no mesmo commit produzem o mesmo baseline.

## 12. Fora de escopo

- Redesign de telas e troca de biblioteca de componentes.
- Migração das 173 páginas em massa ou em uma única PR.
- Gate bloqueante na `main` nesta versão.
- Identidade do Arqdor Studio 2.0 (tem especificação própria aprovada; usa este processo, não a paleta do produto).
- Site público, e-mails, PDFs e render (consomem tokens de marca por processo próprio).
- Mobile nativo, além do alinhamento de tokens e estados.

## 13. Rastreabilidade

- Cada lote D-0x mantém registro em `docs/entregas/` com objetivo, escopo, commits, evidência de execução, homologação e pendências.
- Baseline e rubrica versionados no git; a nota só existe acompanhada de commit e captura.
- Estados são declarados separadamente: planejado, em implementação, implementado sem validação, validado tecnicamente, homologado, aprovado, publicado. Nenhum estado posterior sem evidência.

## Decisões fechadas nesta especificação

- Unidade de cenário: tipo de tela com âncora real; 8 cenários na v1.
- Fonte da verdade: `tokens.ts` + `theme.css` (primitivos) e `semantic-tokens.css` (semânticos), com teste de paridade.
- Evidência: híbrida — captura automatizada onde é estável, manual registrado onde não é.
- Rubrica: 8 dimensões, 0–3, teto por estruturais, módulo sem cenário = "não medido".
- Governança: exceções com dono e prazo; gate automático adiado.
- Nada muda em produção antes de homologação e promoção pelo fluxo aprovado.
