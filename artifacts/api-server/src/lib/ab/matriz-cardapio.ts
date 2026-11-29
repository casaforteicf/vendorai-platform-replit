/**
 * Parser da matriz semanal de cardápio (documento original do hotel).
 *
 * O documento é uma tabela Markdown colada de uma planilha. Ele NÃO tem
 * fichas técnicas associadas: traz o texto original de cada posição do buffet,
 * a lista de churrasco, as saladas com o destino sugerido da sobra e o
 * refeitório dos colaboradores.
 *
 * Regras deliberadas:
 *  - preservar o texto original (só desescapar `&#x20;`/`<br>` e remover o
 *    negrito do Markdown), sem "corrigir" nome de prato;
 *  - não presumir serviço (almoço/jantar) nem semana alternada: a finalidade
 *    fica pendente até confirmação humana;
 *  - célula vazia vira ausência de item, nunca um prato inventado;
 *  - o parser é determinístico e não acessa banco — pode ser testado isolado.
 */

export const DIAS_SEMANA_MATRIZ = [
  { diaSemana: 1, nome: "SEGUNDA" },
  { diaSemana: 2, nome: "TERÇA" },
  { diaSemana: 3, nome: "QUARTA" },
  { diaSemana: 4, nome: "QUINTA" },
  { diaSemana: 5, nome: "SEXTA" },
  { diaSemana: 6, nome: "SÁBADO" },
  { diaSemana: 7, nome: "DOMINGO" },
] as const;

export type SecaoMatriz = "buffet" | "churrasco" | "saladas" | "refeitorio";

export interface ItemMatriz {
  secao: SecaoMatriz;
  /** Posição no documento (1..22 no buffet, 1..9 no refeitório, 1..n em saladas). */
  posicao: string | null;
  /** Categoria original da linha ("Gado", "PROTEÍNA", "MAIONESE DE BATATA"). */
  tipo: string;
  /** Dia ISO 1..7. Nulo em churrasco e saladas (não variam por dia). */
  diaSemana: number | null;
  /** Texto original do prato, preservado. */
  item: string;
  /** Destino sugerido da sobra (somente saladas). */
  destinoSobra: string | null;
  /** Ordem estável para reconstruir o documento. */
  ordem: number;
}

export interface MatrizParseada {
  dias: Array<{ diaSemana: number; nome: string }>;
  itens: ItemMatriz[];
  resumo: {
    buffet: number;
    churrasco: number;
    saladas: number;
    refeitorio: number;
    pratosDistintos: number;
    diasCobertos: number;
    posicoesBuffet: number;
  };
  avisos: string[];
}

function limparCelula(valor: string): string {
  return valor
    .replace(/&#x20;/gi, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function celulas(linha: string): string[] {
  const partes = linha.split("|");
  // Linha de tabela Markdown começa e termina com "|".
  if (partes.length && partes[0]?.trim() === "") partes.shift();
  if (partes.length && partes[partes.length - 1]?.trim() === "") partes.pop();
  return partes.map(limparCelula);
}

function ehLinhaTabela(linha: string): boolean {
  return linha.trim().startsWith("|") && linha.includes("|");
}

function chaveDia(texto: string): number | null {
  const alvo = texto.trim().toUpperCase();
  if (!alvo) return null;
  const achado = DIAS_SEMANA_MATRIZ.find((dia) => dia.nome === alvo || dia.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "") === alvo.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
  return achado ? achado.diaSemana : null;
}

function numeroPosicao(texto: string): string | null {
  const match = texto.trim().match(/^(\d{1,3})$/);
  return match ? String(Number(match[1])) : null;
}

/**
 * Converte o documento em itens estruturados, sem gravar nada.
 * Lança erro apenas quando o texto não contém nenhuma tabela reconhecível —
 * matriz vazia não pode ser "confirmada" silenciosamente.
 */
export function parseMatrizCardapio(texto: string): MatrizParseada {
  if (typeof texto !== "string" || texto.trim().length === 0) {
    throw new Error("Documento vazio: cole a matriz semanal em formato de tabela.");
  }

  const linhas = texto.split(/\r?\n/).filter((linha) => ehLinhaTabela(linha));
  if (linhas.length === 0) {
    throw new Error("Nenhuma tabela encontrada. A matriz precisa estar em formato Markdown com colunas separadas por |.");
  }

  const itens: ItemMatriz[] = [];
  const avisos: string[] = [];
  const diasVistos = new Set<number>();
  const colunasDia = new Map<number, number>();
  let secao: SecaoMatriz = "buffet";
  let ordem = 0;
  let indiceLinhaBuffet = 0;
  let temCabecalhoChurrasco = false;

  for (const linha of linhas) {
    const cols = celulas(linha);
    const primeira = (cols[0] ?? "").toUpperCase();

    // Marcadores de seção vêm em uma linha só com o rótulo.
    if (primeira === "SALADAS") {
      secao = "saladas";
      colunasDia.clear();
      continue;
    }
    if (primeira === "REFEITÓRIO") {
      secao = "refeitorio";
      colunasDia.clear();
      continue;
    }

    // A coluna final do bloco de buffet lista os cortes de churrasco. O
    // cabeçalho "Itens churrasco:" pode estar na mesma linha dos dias.
    if (cols.some((valor) => /^itens churrasco:?$/i.test(valor))) {
      temCabecalhoChurrasco = true;
    }

    // Cabeçalho com os dias: mapeia índice da coluna -> dia ISO.
    const diasNaLinha = cols
      .map((valor, indice) => ({ indice, dia: chaveDia(valor) }))
      .filter((item): item is { indice: number; dia: number } => item.dia !== null);
    if (diasNaLinha.length >= 2) {
      colunasDia.clear();
      for (const { indice, dia } of diasNaLinha) {
        colunasDia.set(indice, dia);
        diasVistos.add(dia);
      }
      continue;
    }

    // Cabeçalho da tabela de saladas: "O QUE FAZER COM A SOBRA".
    if (cols.some((valor) => valor.toUpperCase().includes("O QUE FAZER COM A SOBRA"))) continue;

    if (secao === "saladas") {
      const posicao = numeroPosicao(cols[0] ?? "");
      const nome = (cols[1] ?? "").trim();
      if (!posicao || !nome) continue;
      // No documento a coluna 2 é reservada e a 3 traz o destino.
      const destino = (cols[3] ?? "").trim() || null;
      itens.push({
        secao,
        posicao,
        tipo: nome,
        diaSemana: null,
        item: nome,
        destinoSobra: destino,
        ordem: ordem++,
      });
      continue;
    }

    // Linhas de posição (buffet e refeitório) têm número na primeira coluna.
    const posicao = numeroPosicao(cols[0] ?? "");
    if (!posicao) continue;

    const tipo = (cols[1] ?? "").trim() || `Posição ${posicao}`;

    // Churrasco: a coluna final do bloco de buffet lista os cortes.
    if (secao === "buffet") {
      indiceLinhaBuffet += 1;
      const ultima = (cols[cols.length - 1] ?? "").trim();
      if (temCabecalhoChurrasco && ultima && !/^itens churrasco:?$/i.test(ultima)) {
        itens.push({
          secao: "churrasco",
          posicao: null,
          tipo: "Churrasco",
          diaSemana: null,
          item: ultima,
          destinoSobra: null,
          ordem: ordem++,
        });
      }
    }

    for (const [indiceColuna, diaSemana] of colunasDia) {
      const valor = (cols[indiceColuna] ?? "").trim();
      if (!valor) continue;
      itens.push({
        secao,
        posicao,
        tipo,
        diaSemana,
        item: valor,
        destinoSobra: null,
        ordem: ordem++,
      });
    }
  }

  if (itens.length === 0) {
    throw new Error("A tabela foi lida, mas nenhum item de cardápio foi reconhecido. Confira as colunas de dia e de posição.");
  }

  if (diasVistos.size < 7) {
    avisos.push(`O documento cobre ${diasVistos.size} de 7 dias da semana; os dias ausentes permanecem sem cardápio.`);
  }
  if (!itens.some((item) => item.secao === "churrasco")) {
    avisos.push("Lista de churrasco não identificada no documento.");
  }
  if (!itens.some((item) => item.secao === "saladas")) {
    avisos.push("Bloco de saladas não identificado no documento.");
  }
  if (!itens.some((item) => item.secao === "refeitorio")) {
    avisos.push("Cardápio do refeitório não identificado no documento.");
  }

  const buffet = itens.filter((item) => item.secao === "buffet");
  const posicoesBuffet = new Set(buffet.map((item) => item.posicao)).size;
  const pratosDistintos = new Set(
    itens.filter((item) => item.secao !== "saladas").map((item) => item.item.toLowerCase()),
  ).size;

  return {
    dias: DIAS_SEMANA_MATRIZ.filter((dia) => diasVistos.has(dia.diaSemana)).map((dia) => ({ ...dia })),
    itens,
    resumo: {
      buffet: buffet.length,
      churrasco: itens.filter((item) => item.secao === "churrasco").length,
      saladas: itens.filter((item) => item.secao === "saladas").length,
      refeitorio: itens.filter((item) => item.secao === "refeitorio").length,
      pratosDistintos,
      diasCobertos: diasVistos.size,
      posicoesBuffet,
    },
    avisos,
  };
}
