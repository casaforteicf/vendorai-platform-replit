# AB-FICHAS-20261201 — fichas técnicas do cardápio AJ (lote 1)

- **Lote:** AB-FICHAS-20261201
- **Versão:** v1 (lote 1 de 2)
- **Data:** 2026-12-01
- **Responsável:** agente DeepSeek Harness (execução), Marcos Reisdorfer (aprovação)
- **Estado:** gerado e validado no formato do importador · **importação na base pendente (ação do usuário)**

## Objetivo

Preencher as fichas técnicas de receita do hotel (Hotaria → Gestão → **Fichas técnicas**),
que hoje estão cadastradas **sem insumos** (313 fichas, todas "rende 1 porção · 0 insumo").

## Escopo deste lote

**133 pratos** do cardápio A&B que já existem no repositório
(`artifacts/api-server/src/lib/ab/__fixtures__/matriz-semanal-aj.md` — matriz semanal AJ:
seção de almoço/jantar, saladas e refeitório).

Ficam para o **lote 2**: as demais fichas das 313, que dependem da lista completa do banco
(não disponível neste ambiente — ver "Pendências").

## Como foi feito

1. **Extração**: nomes lidos da matriz semanal AJ, normalizados (caixa alta, espaços,
   pontuação) e classificados por categoria (salada, acompanhamento, guarnição, proteína,
   massa, risoto, salgado), com alvo de massa por porção por categoria.
2. **Ficha por prato**: rendimento (10–40 porções), modo de preparo em 2–4 frases
   (ordem, tempo, ponto) e 3–9 insumos em **g / ml / un**, com quantidade **por porção**.
3. **Normalização de rendimento de cocção**: arroz 60 g cru, feijão 45 g cru, massa 85–90 g
   crua, lasanha 75 g — para a porção pronta ficar em 130–260 g, e não em 400 g.
4. **Validação** com o próprio parser do importador (`parseReceitasDelimitado`), não com
   um simulador: **133 fichas, 853 insumos, 0 avisos**.

## Arquivos

| Arquivo | Uso |
|---|---|
| `fichas-tecnicas-aj.csv` | **importar** (A&B → Importar → tipo "receitas") |
| `fichas-tecnicas-aj.xlsx` | conferência humana (abas Resumo e Linhas) |
| `fichas-tecnicas-aj.json` | dados completos, para auditoria/rollback |
| `pratos-aj.json` | lista de origem (nome, categoria, alvo de porção) |

## Como importar

1. Abra **A&B → Importar** (a tela nova de importação, não a de ficha individual).
2. Tipo: **Receitas**. Arquivo: `fichas-tecnicas-aj.csv`.
3. Confira o **preview**: 133 receitas, ~853 insumos. O sistema mostra quantas serão
   **atualizadas** (nome já existente) e quantas **criadas**.
4. Confirme. O importador:
   - casa por nome (sem diferenciar maiúsculas);
   - **substitui** os insumos das fichas existentes;
   - cria no catálogo os insumos que não existem (sem preço — precificar depois);
   - converte a quantidade total do CSV para **por porção**, dividindo pelo rendimento.

> Não abra o CSV no Excel e salve por cima: o Excel troca separador/encoding e quebra a
> leitura. Para editar, use o arquivo `.xlsx`.

## Garantias e limites

- **Formato**: validado com o parser real do servidor (`avisos: []`).
- **Unidades**: apenas `g`, `ml`, `un` (o importador não aceita "colher", "xícara").
- **Fator de correção**: 1,00 em todos os insumos (decisão do lote). O custo por porção não
  terá perda de limpeza até uma passada específica de FC.
- **Fonte da pesquisa**: não gravada na ficha (decisão do lote); as receitas seguiram
  preparações clássicas de buffet brasileiro. Referências usadas para pratos menos comuns:
  [Fortaia (Receitas Globo)](https://receitas.globo.com/fortaia-gnt.ghtml),
  [filé de peixe frito (Vovó Cristina)](https://vovocristina.com.br/acervo/file-de-peixe-frito-302205/).
- **Receitas da casa** (BOLINHO DONA SOELI, FORTAIA, PEIXE ARUANA PALITO, PORCO PARAGUAI,
  MONDONGO): aproximação técnica — **validar com o chef** antes de custear.
- **Nomes**: o casamento é por nome exato (ignorando caixa). Se o nome no banco estiver
  diferente (grafia/acento), a importação **cria** uma ficha nova em vez de atualizar.
  O preview mostra isso antes de gravar; se aparecer ficha criada que já existia, me diga
  que eu ajusto o nome exato e reemito.

## Curadoria da lista (o que não é prato e o que é duplicata)

A lista das 313 fichas veio do cardápio bruto e trouxe **instruções de armazenamento**
("ARMAZENAR EM POTINHOS PARA O QUIOSQUE", "ARMAZENAR PARA O BUFFET DO REFEITÓRIO DO DIA
SEGUINTE"), **rótulos de seção** ("SALADAS", "REFEITÓRIO", "QUIOSQUE") e **duplicatas**
que só diferem em caixa/acento/grafia ("ALFACE" × "Alface", "ABOBRINHA" × "ABÓBRINHA").

`curar-fichas.js` classifica em três baldes e **não apaga nada sem confirmação**:

| Balde | Critério | Ação |
|---|---|---|
| **Não é prato** | começa com verbo de instrução (ARMAZENAR, GUARDAR, SEPARAR, COLOCAR, LIXO, GRATINAR, SERVIR…), contém destino/armazenamento (PARA O QUIOSQUE, DIA SEGUINTE, EM SACOS…), é rótulo de seção, termina em ":" ou é quebra de conta (`BIFE NA CHAPA + 100/BUFFET-100`) | apaga após confirmação |
| **Duplicata exata** | mesmo nome ignorando caixa, acento e pontuação (ABOBRINHA = ABÓBRINHA) | mantém a de caixa alta e o nome correto, apaga as demais |
| **Parecido** | um nome contido no outro por palavras (ARROZ ⊂ ARROZ BRANCO; TOMATE ⊂ MOLHO DE TOMATE) | **só relata** — é decisão humana (podem ser pratos diferentes) |

Uso: na tela de Fichas técnicas, `F12` → Console → colar o conteúdo de `curar-fichas.js`.
Ele lista os três baldes, baixa `plano-fichas.json` (com backup de todos os nomes e ids) e
só então pergunta, em dois diálogos separados, se apaga os "não pratos" e as duplicatas.

Teste das regras com nomes reais do cardápio: 13 "não pratos" detectados, 3 grupos de
duplicata exata e 4 parecidos para revisão — sem tocar no banco.

## Pendências

1. **Lista das 313 fichas** (as demais ~180) para gerar o lote 2 — basta o CSV exportado da
   tela (script de console já enviado ao usuário).
2. Precificação dos insumos novos no catálogo (sem preço, o custo da ficha fica incompleto).
3. Passada de **fator de correção real** por insumo, se o cliente quiser custo de compra fiel.
4. Após importar, conferir 3 fichas no app (ex.: FEIJOADA COMPLETA, LASANHA BOLONHESA,
   RISOTO BRIE E FIGO) e validar porções com o chef.

## Evidência de validação

```
parser: parseReceitasDelimitado(parseDelimited(csv))
=> { delimiter: ";", linhas: 854, fichas: 133, insumos: 853, avisos: 0 }
```
