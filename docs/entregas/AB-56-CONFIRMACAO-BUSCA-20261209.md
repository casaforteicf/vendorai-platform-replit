# AB-56 — Fim do `window.confirm` e busca no catálogo

Atualização: 2026-12-09. **Versão 1.0.** Branch: `feat/ab-56-resto`.
Segunda fatia do pacote de layout aprovado.

## 1. Confirmação dentro do app

Antes: **11 ações** em 9 telas usavam `window.confirm` — diálogo do navegador, que
bloqueia a thread, ignora o tema, não tem label de ação e não é acessível.

Agora: componente único `ConfirmadorGlobal` montado no app; a API é
`await confirmar(mensagem)`. Diálogo com `role="alertdialog"`, `Esc` fecha e
devolve `false`, e a Promise preserva o fluxo de cada tela.

Telas migradas: Cotações, Equipe, Planejamento integrado (2), Cardápios,
Modelos, Fichas, Ingredientes, Matriz semanal, Ordens de compra (2).

## 2. Busca no catálogo

`Catálogo` ganhou busca por código ou nome (antes eram até 273 linhas sem filtro).

## 3. Validação

| Checagem | Resultado |
|---|---|
| Suíte A&B | **98/98** em 13 arquivos |
| `tsc` frontend | 1000 pré-existentes; **zero** nos arquivos do lote |
| `vite build` | **exit 0** (1m07s) |

## 4. O que ficou de fora (e por quê)

- **Permissão por destino**: exige storage no backend e enforcement por rota, não
  é ajuste de tela. Lote próprio.
- **Cardápios (lista de menus)**: volume pequeno por tela; busca fica para quando
  houver mais de ~50 cardápios por tenant.
- **Estados vazios guiados**: os principais (Operação, Compras, Revisão) já têm
  texto de próximo passo; a varredura das 43 telas é lote de acabamento.
