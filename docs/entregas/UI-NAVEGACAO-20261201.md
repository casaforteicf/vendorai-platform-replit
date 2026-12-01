# UI-NAVEGAÇÃO — voltar/avançar em todas as telas (2026-12-01)

- **Lote:** UI-NAVEGACAO
- **Versão:** v1 (publicada)
- **Solicitante:** Marcos Reisdorfer — "pode colocar uma seta de retorno em todas as telas! para voltar a tela anterior e a tela posterior"

## O que foi entregue

Componente global `HistoryNav` (setas ← e →) presente em **todas as telas autenticadas**:

| Onde | Como aparece |
|---|---|
| Telas do shell padrão (desktop) | barra fina fixa acima do conteúdo, abaixo dos avisos (não rola junto, não sobrepõe título) |
| Shell padrão (mobile ≤ md) | par de setas no canto direito do topo, ao lado do logo |
| Super Admin (`/admin/*`) | mesma barra no desktop e setas no topo mobile |
| ARQDOR (`/arch/studio` e workspace do projeto) | setas no topo escuro (variante `tone="onDark"`), ao lado do menu |
| Páginas públicas (login, propostas, portais) | **não** aparecem (não fazem parte do app logado) |

## Como funciona

O navegador não informa "existe tela à frente?", então o componente mantém uma **pilha de rotas por
sessão** (`sessionStorage`, máx. 60 entradas) com um ponteiro:

- rota nova → entra na pilha e o "avançar" é descartado (comportamento de navegador);
- rota igual à anterior da pilha → é um **voltar** (funciona tanto pelo botão do app quanto pelo
  Alt+←/botão nativo do navegador);
- rota igual à seguinte → é um **avançar**.

Estados: seta desabilitada quando não há para onde ir. `aria-label`, `title` ("Voltar (Alt + ←)") e
`data-testid` (`nav-back` / `nav-forward`) para acessibilidade e teste.

## Teste funcional (navegador headless, build novo)

```
inicial (/leads):                    back=off  forward=off
clique em "Negócios" (/deals):       back=ON   forward=off
clique em Voltar:                    path=/leads  back=off  forward=ON
clique em Avançar:                   path=/deals  back=ON   forward=off
```

## Verificação visual

- Desktop 1366: barra fina com as duas setas acima do conteúdo.
- Mobile 390: setas no topo, ao lado do logo.
- ARQDOR: setas no topo escuro.
  Evidências: `docs/entregas/assets/ui-navegacao/`.

## Impacto

- Puramente frontend; nenhuma rota, permissão ou dado alterado.
- A barra desktop ocupa ~34px no topo do conteúdo (sai do espaço de leitura, não sobrepõe nada).

## Publicação

- PR: [#3895](https://github.com/casaforteicf/vendorai-platform-replit/pull/3895) (merge squash) —
  commit na `main`: `110ff93b0f09d8d1c8f473ce195e68c580e96f93`.
- Deploy automático do frontend: release `154cedadd9e3b4717350261723b505ca0eb7094a`
  em `/var/www/vendorai-app/current` (01/12/2026 ~09:20 -03).
- Teste funcional **em produção** (`https://app.appvendorai.com`, sessão logada):
  `/leads` → clique "Negócios" (`/deals`, voltar ON) → Voltar (`/leads`, avançar ON) → Avançar (`/deals`).
- Evidências: `prod-desktop-1366.png` e `prod-mobile-390.png`.

## Pendências

- Atalhos Alt+←/Alt+→ continuam sendo os do navegador (já funcionam); se quiser atalhos próprios
  (ex.: `Ctrl+←`), é um complemento simples no mesmo componente.
