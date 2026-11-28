# Rubrica de aderência ao padrão — v1

Base: spec §6. Nota inteira de **0 a 3** por dimensão, por cenário. Toda nota ≥ 2 exige evidência datada.

## Procedimento

1. Rodar `node scripts/design-audit.mjs --out docs/design/auditoria-<data>.json`.
2. Capturar o cenário nos 3 viewports e 2 temas (`design-capture.mjs` ou manual registrado).
3. Percorrer a tela por teclado e anotar o resultado (D6).
4. Pontuar cada dimensão com a coluna "Nível 2 exige".
5. Aplicar o teto estrutural.
6. Registrar nota, evidência e motivo no baseline.

## Níveis

| Nível | Critério |
|---|---|
| 0 | regra ausente; nenhuma evidência de tentativa |
| 1 | existe em parte dos viewports/estados, ou sem evidência completa |
| 2 | cumpre o critério com captura datada e commit registrado |
| 3 | cumpre e é citado no contrato como exemplo para outras telas |

## Dimensões

| Dim. | Nível 2 exige | Como verificar |
|---|---|---|
| **D1** Tokens/tema | nenhuma cor literal fora da camada de token nos arquivos da tela; claro/escuro sem regra por tela | relatório do audit + inspeção do CSS da tela + comparação claro/escuro |
| **D2** Componentes | usa apenas primitivos do contrato; nenhuma variante local | busca por classes de botão/card/tabela locais; diff da captura com o primitivo |
| **D3** Hierarquia | título + descrição curta e uma ação primária visível sem rolar | captura 1440 e 360 |
| **D4** Estados | carregando, vazio, erro, sem permissão, desabilitado presentes e distinguíveis | captura de cada estado + leitura do texto |
| **D5** Formulários | rótulo persistente, erro junto ao campo, destrutiva confirmada | tentar enviar inválido; tentar ação destrutiva |
| **D6** Acessibilidade | teclado percorre a tela, foco visível, contraste AA, alvo ≥ 44 px | Tab/Shift+Tab, captura com foco, medir alvo, checar contraste |
| **D7** Responsividade | 360/768/1440 sem corte nem rolagem horizontal acidental | captura nos 3 viewports + rolagem horizontal |
| **D8** Navegação/conteúdo | Voltar com destino explícito; nome igual ao menu; PT-BR simples | abrir URL direta, usar Voltar, comparar rótulos |

## Exemplos de decisão (calibração)

| Dim. | Nota 1 | Nota 2 |
|---|---|---|
| D1 | tela usa `#f97316` em dois botões, mas o resto usa token | nenhum literal nos arquivos da tela; claro/escuro só via `.dark` |
| D2 | usa `Button` mas tem `div` com estilo próprio de botão | todos os controles vêm do primitivo; nenhum estilo local duplicado |
| D4 | tem spinner; erro e vazio não existem | loading, vazio, erro e sem permissão visíveis e distintos |
| D6 | foco some em parte do formulário; alvo de 32 px | foco visível em todo o percurso; alvos ≥ 44 px; contraste AA |

## Teto estrutural

Se **D1, D2, D4 ou D6** < 2, o cenário tem nota máxima **1**, independentemente da média. "Bonito, mas sem estado de erro" não é alinhado.

## Agregação

- Nota do cenário = média simples das 8 dimensões, depois do teto.
- **Alinhado** = média ≥ 2,5 e todas as estruturais ≥ 2.
- Nota do módulo = média dos cenários que o exercitam. Módulo sem cenário é **não medido**.

## Validade e calibração

- Evidência vence quando `git diff` do commit da captura até o commit avaliado toca `artifacts/frontend/src`, `lib/vendor-brand/src` ou o contrato. Até recapturar, nota máxima 2.
- C2 é avaliado duas vezes antes do primeiro baseline (agente + revisor). Divergência > 1 nível vira regra escrita aqui antes de medir os outros cenários.
- Duas execuções no mesmo commit produzem as mesmas notas; divergência = critério ambíguo, corrigir a rubrica.

## Registro no baseline

Tabela por cenário × dimensão, com: nota, caminho da evidência, commit, data, motivo de nota < 2 e próxima ação. O JSON guarda os mesmos campos para comparação entre lotes.
