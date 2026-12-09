# AB-53 — Análise de usabilidade do Restaurante (A&B)

Atualização: 2026-12-09. **Versão 1.0.**
Escopo: **todas as telas e o layout** do módulo Restaurante, a partir do código de
`main`, dos mockups aprovados e das métricas de navegação.
Base: `origin/main` (pós AB-41…AB-52).

> **Limite declarado:** esta análise é de **código e estrutura**. Não houve sessão
> autenticada em navegador; portanto não há medição de tempo de tarefa com usuário
> real. Onde digo "o usuário", estou inferindo do fluxo implementado.

---

## 1. Veredito

A sensação de "muito difícil de usar" tem **quatro causas concretas** — nenhuma
delas é estética:

1. **41 itens de menu** para operar um restaurante.
2. **A navegação muda** conforme a tela: 11 telas usam um menu diferente das outras 32.
3. O fluxo diário está **fragmentado em 6 telas** que não se conhecem.
4. **Tudo está vazio** em produção, então cada tela exibe estado vazio — e estado
   vazio parece defeito.

---

## 2. Evidência (medida no código)

| Métrica | Valor | Por que importa |
|---|---|---|
| Itens de menu | **41** em 6 grupos | o usuário escolhe entre 41 caminhos para achar 1 |
| Telas no módulo | **43** | quase 1 tela por item de menu |
| Telas com menu **diferente** (`HotelModulesNav`) | **11** | Compras, Recebimento, Requisição, Cotações, Sobras, Briffing, Cardápios, Modelos, Mapeamento, Cargos, Equipe |
| Telas com busca/filtro | **8 de 43** | listas de 1.000 insumos sem busca |
| Telas com `window.confirm` | **9** | diálogo nativo bloqueante, sem contexto |
| Larguras de container diferentes | **7** (`max-w-sm` … `max-w-none`) | o conteúdo "pula" de largura entre telas |
| Telas com tabela de largura mínima | **17** | scroll horizontal no celular |
| Breakpoints responsivos em `Calendario.tsx` | **0** | calendário de 7 colunas fixas no mobile |

### 2.1 O menu é o maior problema

```
Gestão 4 · Planejamento 11 · Cadastros 5 · Suprimentos 8 · Controle 8 · Configurações 5
```

Um gerente de A&B usa de verdade **5 a 7** desses itens por dia. Os outros 34 são
de configuração, cadastro ou uso ocasional — e todos competem no mesmo nível
visual, no topo da tela, em menus suspensos.

Cada item é um destino de página inteira, com título, descrição longa e botão
"Atualizar". Isso transforma uma tarefa contínua (operar o dia) em 41 "sistemas".

### 2.2 O fluxo diário está quebrado em 6 telas

Caminho real hoje para comprar o que o cardápio pede:

```
Operação do dia (calendário)
  → clicar a data
  → clicar a refeição (abre diálogo)
  → marcar datas
  → "Revisar seleção"
  → marcar/desmarcar refeições
  → "Revisar ordem sugerida"
  → sair para Compras
  → aprovar
```

Seis telas, três delas sem link de volta entre si. A seleção viaja por
`sessionStorage` — se o usuário atualizar a página, perde o contexto.

### 2.3 A navegação troca de "dono" no meio do caminho

Ao clicar em **Compras**, **Recebimento** ou **Cotações**, o menu do topo deixa
de ser o do Restaurante e passa a ser o da Hotelaria. Para o usuário, é como
sair do módulo.

### 2.4 O vazio domina

Produção: `fichas=0, cardápios=0, matrizes=0, previsões=0`. As 43 telas abrem
vazias. Sem um roteiro de primeiro uso, o usuário conclui que "não funciona".

---

## 3. Proposta de arquitetura: de 41 para 7 destinos

```
┌ Restaurante ────────────────────────────────────────────────────────────┐
│  Operação   Planejamento   Compras   Estoque   Custos      ⚙ Cadastros │
└─────────────────────────────────────────────────────────────────────────┘
```

| Destino | Absorve | Uso |
|---|---|---|
| **Operação** | Operação do dia (calendário), Serviços de hoje, Alertas | diário |
| **Planejamento** | Matriz semanal, Previsão de demanda, Briefing, Planejamento mensal | semanal |
| **Compras** | Necessidade, Cotações, Ordens, Recebimentos, Fornecedores | semanal |
| **Estoque** | Saldos, Transferências, Inventários, Requisições, Política | diário |
| **Custos** | CMV, Sobras, Desperdícios, Lucratividade | mensal |
| **Cadastros** | Fichas, Insumos, Equipamentos, Cardápios-modelo, Equipe, Cargos | ocasional |
| **Configurações** | Parâmetros, Serviços/horários, Permissões | ocasional |

Dentro de cada destino: **abas** (não menu). Máximo 5 abas por destino.

### 3.1 Operação — a home (segue o mockup aprovado)

```
┌ Calendário do mês ─────────────┐ ┌ Quinta, 24 de dezembro ──────────┐
│  Dezembro 2026      ‹  ›       │ │ 07:30  Café da manhã         ›   │
│  D S T Q Q S S                 │ │ 11:30  Almoço                ›   │
│  ...  [24]  [25]  ...          │ │ 20:00  Ceia de Natal         ›   │
│  marcações: ● ceia ● almoço    │ ├──────────────────────────────────┤
│                                │ │ [ Cardápio ] [ Briefing ] [ $ ]  │
│  ☐ marcar datas p/ compra      │ │   conteúdo da aba ativa          │
│  [ Revisar seleção (2) ]       │ │                                  │
└────────────────────────────────┘ └──────────────────────────────────┘
```

Regras de layout:
- desktop: calendário 40% / painel 60%, altura fixa, sem scroll duplo;
- mobile: **lista de dias** (calendário vira seletor) e o dia abre em sheet de tela cheia;
- a seleção para compra é **um estado visível** (barra inferior "2 datas · 3 refeições · Revisar →").

### 3.2 Compras — uma esteira, não cinco páginas

```
[ Necessidade ] → [ Cotação ] → [ Ordem ] → [ Recebimento ]
   (o que falta)   (preço)      (decisão)    (chegada)
```

Com um indicador de etapa no topo e o botão de avançar no rodapé de cada etapa.
Hoje essas quatro vivem em telas separadas, com navegação de hotel.

---

## 4. Problemas por tela (amostra priorizada)

| Tela | Problema | Correção |
|---|---|---|
| `Calendario` | zero breakpoints; tabela de 7 colunas no mobile | lista de dias no mobile; calendário só em ≥768px |
| 11 telas | `HotelModulesNav` em vez do menu do restaurante | unificar no shell novo |
| 8 telas | listas longas sem busca (1.000 insumos) | busca + filtro por categoria em todas |
| 9 telas | `window.confirm` para ação destrutiva/irreversível | modal com consequência explícita |
| 9 telas | `<input className="border p-2">` cru | componentes do design system |
| 17 telas | tabela com `min-w-[...]` | tabela responsiva (colunas secundárias em detalhe) |
| 7 larguras | `max-w-sm` a `max-w-none` | `max-w-6xl` como padrão, `prose` para leitura |
| `AbPlanejamento`, `PlanejamentoMensal`, `RevisaoSelecao` | três telas de "planejar compra" | fundir em **Compras → Necessidade** |
| `Cardapios`, `CardapiosModelos`, `MatrizCardapio` | três telas, duas estruturas | fundir em **Planejamento → Cardápios** |

---

## 5. Plano de execução

### Fase 1 — P0 (o que faz parecer "outro sistema")
1. Shell novo com **7 destinos** e abas internas; remove o menu de 41 itens.
2. **Operação do dia** como home, no layout do mockup aprovado.
3. Unificar a navegação (eliminar `HotelModulesNav` das telas do restaurante).
4. Barra de contexto do fluxo ("Necessidade → Cotação → Ordem → Recebimento").

### Fase 2 — P1 (usar sem treinar)
5. Busca/filtro em todas as listas.
6. Responsivo real (calendário, tabelas, sheets no mobile).
7. Padronizar componentes e largura; fim dos `window.confirm`.
8. Estados vazios **guiados**: cada tela vazia diz o próximo passo e leva até ele.

### Fase 3 — P2 (consolidação)
9. Fundir as 3 telas de cardápio.
10. Fundir as 3 telas de planejamento de compra.
11. Onboarding de primeiro uso (tenant novo): 4 passos até a primeira ordem.

---

## 6. O que eu preciso de você

| Decisão | Por quê |
|---|---|
| Aprovar a IA de **7 destinos** | muda rotas e menu; é a base de tudo |
| Confirmar que **Operação do dia** vira a home | hoje a home é "Serviços de hoje" |
| Autorizar a fusão dos 3 cardápios | envolve escolher qual estrutura de dados sobrevive |
| Dizer quem opera (gerente? nutricionista? recepção?) | define densidade e permissões da tela |

Sem essas quatro respostas, qualquer redesenho vira palpite.
