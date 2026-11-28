# Contrato — 12 primitivos núcleo

Versão: 1 (D-01, 2026-11-28).
Base: `artifacts/frontend/src/components/ui`. Norma: spec §4.3.

## Regras de composição

1. Página compõe primitivos; **não** cria botão, card, tabela, modal ou badge local.
2. Variante nova exige atualização deste contrato no mesmo lote, com motivo e exemplo.
3. Divergência legítima (canvas, editor, ferramenta 3D) entra em `EXCECOES.md`, nunca como estilo solto.
4. Estado "em integração" / indisponível é estado do produto: legível, não interativo, não disfarçado de botão ativo.
5. Todo controle interativo tem nome acessível e alvo de toque ≥ 44 px em contexto touch.
6. Onde a coluna "Gap atual" existir, ele é dívida declarada — não permissão para inventar variação local.

---

## 1. button — `button.tsx`

- **Propósito:** ação. Não navegação.
- **Variantes:** `default`, `destructive`, `outline`, `secondary`, `ghost`, `link`.
- **Tamanhos:** `sm` (36 px), `default` (40 px), `lg` (44 px), `icon` (40 × 40).
- **Estados:** hover, focus-visible (anel 2 px + offset), disabled (opacidade 45, sem ponteiro), active (escala 0,98).
- **A11y:** alvo mínimo 44 px em touch — `sm` e `icon` só em desktop ou com área de toque ampliada; ícone sozinho exige `aria-label`.
- **Gap atual:** não há estado `loading` embutido. Exige `disabled` + `aria-busy` + spinner.
- **Não usar:** como link (use âncora/rota), ação destrutiva sem confirmação, ícone decorativo como único conteúdo.

## 2. input — `input.tsx`

- **Propósito:** entrada de texto de uma linha.
- **Variantes:** nenhuma (a apresentação vem do `className` do contexto).
- **Tamanhos:** altura 40 px.
- **Estados:** hover, focus-visible (borda primária + anel 4 px), disabled (fundo muted, opacidade 60), readonly.
- **A11y:** sempre acompanhado de `FieldLabel`; placeholder não substitui rótulo; erro ligado por `aria-describedby` + `aria-invalid`.
- **Gap atual:** sem estilo de erro embutido. O estado de erro é do formulário (Field) e deve ser visível sem depender só da cor.
- **Não usar:** como seletor de opções, como área de texto longo, para valor monetário sem máscara (`CurrencyInput`).

## 3. field / label — `field.tsx`

- **Propósito:** estrutura de formulário: rótulo persistente, descrição, erro, agrupamento.
- **Partes:** `Field`, `FieldLabel`, `FieldDescription`, `FieldError`, `FieldGroup`, `FieldLegend`, `FieldSeparator`, `FieldSet`, `FieldContent`, `FieldTitle`.
- **Variantes:** `FieldLegend` — `legend` | `label`.
- **Estados:** normal, foco (herdado do controle), inválido (`FieldError` com `role="alert"`), desabilitado (controle).
- **A11y:** ordem rótulo → controle → descrição → erro; erro anunciado; nunca só cor.
- **Não usar:** rótulo flutuante que some ao digitar; `placeholder` como rótulo.

## 4. card — `card.tsx`

- **Propósito:** agrupar conteúdo relacionado em superfície.
- **Partes:** `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.
- **Variantes:** nenhuma.
- **Estados:** estático; interativo só se o card inteiro for clicável, com foco visível e papel de link.
- **A11y:** título real (`h3`/`h2`) dentro do `CardTitle`; não empilhar card dentro de card sem hierarquia.
- **Não usar:** como layout de página inteira; card dentro de card decorativo; dashboard de cards dentro de editor.

## 5. table — `table.tsx`

- **Propósito:** dados tabulares comparáveis.
- **Partes:** `Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableHead`, `TableRow`, `TableCell`, `TableCaption`.
- **Estados:** carregando (skeleton de linhas), vazio (usar `Empty`), erro (alerta acima), seleção.
- **A11y:** cabeçalho semântico, `caption` ou título visível, ações com nome; no mobile, virar card ou permitir rolagem **dentro** do contêiner (nunca rolagem horizontal da página).
- **Não usar:** para layout de página; para listas curtas de leitura (use lista).

## 6. tabs — `tabs.tsx`

- **Propósito:** alternar visões do mesmo contexto.
- **Partes:** `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent`.
- **Estados:** ativo, hover, foco, desabilitado.
- **A11y:** teclado setas entre abas, `aria-controls`; a aba ativa não pode ser a única indicação visual do estado.
- **Não usar:** como navegação de páginas distintas (use rota) nem para esconder ação crítica.

## 7. dialog — `dialog.tsx`

- **Propósito:** decisão ou formulário focado, bloqueando o fundo.
- **Partes:** `Dialog`, `DialogTrigger`, `DialogContent`, `DialogHeader`, `DialogFooter`, `DialogTitle`, `DialogDescription`, `DialogClose`, `DialogOverlay`, `DialogPortal`.
- **Estados:** aberto, fechando, erro dentro do diálogo.
- **A11y:** `DialogTitle` obrigatório; foco preso no diálogo; Esc fecha; foco volta ao gatilho.
- **Não usar:** para conteúdo longo de leitura; para navegação; para ação destrutiva sem confirmação explícita.

## 8. sheet / drawer — `sheet.tsx`

- **Propósito:** painel lateral/inferior contextual, sem sair da tela.
- **Variantes:** `side` — `top` | `bottom` | `left` | `right` (padrão `right`).
- **Estados:** aberto, fechando.
- **A11y:** mesmo conjunto do dialog (título, foco, Esc); fechar não imita navegação de página.
- **Não usar:** para substituir página inteira; para formulário com perda de dados sem confirmação.

## 9. badge — `badge.tsx`

- **Propósito:** rótulo curto de estado/categoria.
- **Variantes:** `default`, `secondary`, `destructive`, `outline`.
- **Estados:** estático; nunca clicável.
- **A11y:** texto visível suficiente; não depender só da cor para indicar estado (acompanhar de palavra).
- **Não usar:** como botão de filtro; como ação.

## 10. alert / toast — `alert.tsx`, `toast.tsx`

- **Propósito:** comunicar consequência de uma ação ou condição do sistema.
- **Variantes:** `alert` — `default` | `destructive`; `toast` — transitório via provider.
- **Estados:** informativo, sucesso, alerta, erro.
- **A11y:** `role="alert"` para mensagens acionáveis; toast não pode ser o único registro de erro persistente.
- **Não usar:** alert para informação permanente de página (use texto); toast para erro que exige correção do usuário.

## 11. empty — `empty.tsx`

- **Propósito:** explicar ausência de conteúdo e oferecer a próxima ação.
- **Partes:** `Empty`, `EmptyHeader`, `EmptyMedia` (variantes `default` | `icon`), `EmptyTitle`, `EmptyDescription`, `EmptyContent`.
- **Estados:** vazio real, vazio por filtro, vazio por permissão (mensagem diferente de "nenhum item").
- **A11y:** título e descrição legíveis; ação opcional com nome claro.
- **Não usar:** para "carregando" ou "erro"; para esconder falha de carregamento.

## 12. skeleton — `skeleton.tsx`

- **Propósito:** indicar carregamento preservando o layout.
- **Variantes:** nenhuma.
- **Estados:** carregando; deve desaparecer quando o dado real chega.
- **A11y:** `aria-hidden` no skeleton e região com `aria-busy`; tempo de espera longo (> 10 s) vira mensagem com opção de tentar de novo.
- **Não usar:** como placeholder permanente; empilhado sem forma do conteúdo final.
