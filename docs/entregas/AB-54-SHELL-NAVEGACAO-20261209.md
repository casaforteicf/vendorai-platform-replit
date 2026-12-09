# AB-54 — Shell de 7 destinos, Operação como home e cardápios consolidados

Atualização: 2026-12-09. **Versão 1.0.**
Branch: `feat/ab-54-shell`. Estado: **implementado e validado**. Publicação via pipeline.

---

## 1. Motivo

A análise AB-53 mediu o problema de uso: **41 itens de menu em 6 menus suspensos**,
**11 telas com navegação diferente** e o dia a dia fragmentado em 6 telas. O
solicitante aprovou: Operação do dia como home e consolidação dos cardápios.

---

## 2. O que mudou

### 2.1 Shell de 7 destinos

`RestaurantModulesNav.tsx` reescrito: **não há mais menus suspensos**.

```
Operação · Planejamento · Compras · Estoque · Custos · Cadastros · Configurações
```

Cada destino abre **abas** na segunda linha (5 itens por destino em média). O
componente é o **mesmo** em todas as telas do módulo.

| Destino | Abas |
|---|---|
| Operação | Operação do dia · Serviços de hoje · Ocupação · Alertas · Recomendações |
| Planejamento | Matriz semanal · Previsão de demanda · Briefing · Planejamento mensal · Planejamento integrado |
| Compras | Revisar seleção · Cotações · Ordens · Recebimentos · Mapeamento |
| Estoque | Saldos · Transferências · Inventários · Requisições · Consumo |
| Custos | CMV · Sobras · Desperdícios · Qualidade · Lucratividade |
| Cadastros | Fichas · Ingredientes · Equipamentos · Cardápios do dia · Escalas · Catálogo |
| Configurações | Parâmetros · Serviços e horários · Permissões · Cargos · Equipe |

### 2.2 Operação do dia é a casa

`/hotelaria/restaurante` agora abre o **calendário**. "Serviços de hoje" passou
para `/hotelaria/restaurante/hoje` (link na aba).

### 2.3 Navegação unificada

As **11 telas** que usavam o menu da Hotelaria (Cotações, Compras, Recebimento,
Requisição, Sobras, Briffing, Cardápios, Modelos, Mapeamento, Cargos, Equipe)
passaram a usar o menu do Restaurante. Navegar entre elas não "sai" mais do módulo.

### 2.4 Cardápios consolidados

"Modelos de cardápio" saiu do menu; o acesso ficou **dentro de Cardápios do dia**,
rotulado **"Modelos antigos (grade semanal)"**. A tela e a rota continuam
existindo (nenhum dado perdido) — só deixou de competir como destino.

---

## 3. Validação

| Checagem | Resultado |
|---|---|
| Suíte A&B | **98/98** em 13 arquivos |
| `tsc` frontend | 1000 erros pré-existentes (baseline); **zero** nos arquivos do lote |
| `vite build` | **exit 0** (1m09s) |

---

## 4. Próximo (layout e funções, não navegação)

1. Responsivo real do calendário (hoje sem breakpoint).
2. Busca/filtro nas 35 telas que não têm.
3. Estados vazios guiados (produção está sem dados).
4. Fusão dos 3 planejamentos de compra em "Compras → Necessidade".
