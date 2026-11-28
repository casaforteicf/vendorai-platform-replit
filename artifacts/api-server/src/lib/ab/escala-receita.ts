/**
 * Escala de receita e capacidade de equipamento — A&B.
 *
 * Função PURA. Recebe a ficha (rendimento original + ingredientes) e a
 * quantidade de porções desejada e devolve o que comprar/produzir, com a
 * memória de cálculo exposta para auditoria.
 *
 * Regras que evitam os erros clássicos de ficha técnica:
 *
 *  1. **Fator de correção uma única vez.** A quantidade da ficha é declarada
 *     como `liquido` (padrão) ou `bruto`. `liquido` recebe o FC para virar
 *     quantidade de compra; `bruto` NÃO recebe de novo. Aplicar sempre era o
 *     que inflava a compra em 10–30%.
 *  2. **Quantidade por porção é a divisa.** Toda a escala parte de
 *     `quantidadeTotal / rendimentoOriginal`; nenhum arredondamento acontece
 *     nesse passo, para 50 → 150 não acumular erro.
 *  3. **Unidade é explícita.** `g`, `ml` e `un` nunca são somados entre si.
 *     Uma linha com unidade desconhecida vira pendência, não zero.
 *  4. **Sub-receita é receita de verdade.** Ela é escalada recursivamente e
 *     seus ingredientes entram consolidados no resultado — com detecção de
 *     referência circular.
 *  5. **Lote é capacidade física.** Não existe "meio lote": o número de lotes
 *     é o teto da divisão, e a sobra de capacidade é reportada.
 */

export const UNIDADES_RECEITA = ["g", "ml", "un"] as const;
export type UnidadeReceita = (typeof UNIDADES_RECEITA)[number];

export type BaseCalculo = "liquido" | "bruto";

export type IngredienteReceita = {
  id?: string;
  nome: string;
  unidade: UnidadeReceita;
  /** Quantidade total consumida no rendimento original da receita. */
  quantidadeTotal: number;
  /** Perda/limpeza. 1 = sem perda. */
  fatorCorrecao?: number;
  /** Se a quantidade já é bruta, o FC não incide de novo. */
  baseCalculo?: BaseCalculo;
  /** Quando preenchido, esta linha é uma sub-receita (quantidade em porções). */
  subReceitaId?: string;
};

export type ReceitaEscalavel = {
  id: string;
  nome: string;
  rendimentoPorcoes: number;
  ingredientes: IngredienteReceita[];
};

export type CapacidadeEquipamento = {
  nome: string;
  /** Porções que cabem em um ciclo. Nulo = capacidade desconhecida. */
  porcoesPorLote: number | null;
  /** Tempo de um ciclo, incluindo higienização. */
  minutosPorLote?: number | null;
  quantidadeDisponivel?: number;
};

export type IngredienteEscalado = {
  chave: string;
  nome: string;
  unidade: UnidadeReceita;
  /** Quantidade líquida necessária para as porções alvo. */
  liquido: number;
  /** Quantidade bruta de compra (FC aplicado quando cabível). */
  bruto: number;
  fatorCorrecaoAplicado: number;
  /** Rastreia de qual receita/sub-receita veio. */
  origem: string[];
};

export type ResultadoEscala = {
  receita: string;
  rendimentoOriginal: number;
  porcoesAlvo: number;
  fatorEscala: number;
  ingredientes: IngredienteEscalado[];
  /** Itens que não puderam ser calculados (unidade inválida, quantidade 0…). */
  pendencias: string[];
  equipamento: {
    porcoesPorLote: number | null;
    lotes: number | null;
    capacidadeOciosaPorcoes: number | null;
    minutosTotais: number | null;
  };
};

function positivos(valor: number, campo: string): number {
  if (!Number.isFinite(valor) || valor <= 0) {
    throw new Error(`${campo} precisa ser maior que zero`);
  }
  return valor;
}

function arredondar(valor: number, casas = 3): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

function unidadeValida(unidade: string): unidade is UnidadeReceita {
  return (UNIDADES_RECEITA as readonly string[]).includes(unidade);
}

/**
 * Escala uma receita para `porcoesAlvo`.
 *
 * `subReceitas` é indexado por id e precisa conter todas as sub-receitas
 * referenciadas. A ausência de uma sub-receita vira pendência (não zero).
 */
export function escalarReceita(
  receita: ReceitaEscalavel,
  porcoesAlvo: number,
  opcoes: {
    subReceitas?: ReadonlyMap<string, ReceitaEscalavel>;
    equipamento?: CapacidadeEquipamento | null;
    /** Caminho da recursão — usado para detectar referência circular. */
    caminho?: string[];
  } = {},
): ResultadoEscala {
  const rendimento = positivos(receita.rendimentoPorcoes, `rendimento de "${receita.nome}"`);
  const alvo = positivos(porcoesAlvo, "porções alvo");
  const fator = alvo / rendimento;
  const caminho = [...(opcoes.caminho ?? []), receita.id];

  const consolidado = new Map<string, IngredienteEscalado>();
  const pendencias: string[] = [];

  const somar = (linha: IngredienteEscalado) => {
    const atual = consolidado.get(linha.chave);
    if (!atual) {
      consolidado.set(linha.chave, linha);
      return;
    }
    atual.liquido = arredondar(atual.liquido + linha.liquido);
    atual.bruto = arredondar(atual.bruto + linha.bruto);
    atual.origem = [...new Set([...atual.origem, ...linha.origem])];
  };

  for (const ingrediente of receita.ingredientes) {
    if (!ingrediente.nome?.trim()) {
      pendencias.push(`Receita "${receita.nome}": ingrediente sem nome.`);
      continue;
    }
    if (!unidadeValida(ingrediente.unidade)) {
      pendencias.push(`"${ingrediente.nome}": unidade "${ingrediente.unidade}" não suportada (use g, ml ou un).`);
      continue;
    }
    if (!Number.isFinite(ingrediente.quantidadeTotal) || ingrediente.quantidadeTotal <= 0) {
      pendencias.push(`"${ingrediente.nome}": quantidade original ausente ou inválida.`);
      continue;
    }

    const quantidadePorPorcao = ingrediente.quantidadeTotal / rendimento;
    const liquido = arredondar(quantidadePorPorcao * alvo);

    if (ingrediente.subReceitaId) {
      const sub = opcoes.subReceitas?.get(ingrediente.subReceitaId);
      if (!sub) {
        pendencias.push(`Sub-receita ${ingrediente.subReceitaId} de "${ingrediente.nome}" não encontrada.`);
        continue;
      }
      if (caminho.includes(sub.id)) {
        throw new Error(`Referência circular entre receitas: ${[...caminho, sub.id].join(" → ")}`);
      }
      // A linha expressa porções da sub-receita consumidas no rendimento
      // original. Escalar a sub-receita para as porções necessárias mantém a
      // proporção mesmo quando o rendimento dela muda.
      const porcoesSub = quantidadePorPorcao * alvo;
      const subEscalada = escalarReceita(sub, porcoesSub, {
        subReceitas: opcoes.subReceitas,
        equipamento: null,
        caminho,
      });
      for (const linha of subEscalada.ingredientes) {
        somar({ ...linha, origem: [...linha.origem, receita.nome] });
      }
      pendencias.push(...subEscalada.pendencias);
      continue;
    }

    const base = ingrediente.baseCalculo ?? "liquido";
    const fc = ingrediente.fatorCorrecao ?? 1;
    if (!Number.isFinite(fc) || fc <= 0) {
      pendencias.push(`"${ingrediente.nome}": fator de correção inválido (${ingrediente.fatorCorrecao}).`);
      continue;
    }
    const fcAplicado = base === "liquido" ? fc : 1;
    const bruto = arredondar(liquido * fcAplicado);

    somar({
      chave: `${ingrediente.nome.trim().toLowerCase()}|${ingrediente.unidade}`,
      nome: ingrediente.nome.trim(),
      unidade: ingrediente.unidade,
      liquido,
      bruto,
      fatorCorrecaoAplicado: fcAplicado,
      origem: [receita.nome],
    });
  }

  const equipamento = opcoes.equipamento ?? null;
  let porcoesPorLote: number | null = null;
  let lotes: number | null = null;
  let capacidadeOciosaPorcoes: number | null = null;
  let minutosTotais: number | null = null;

  if (equipamento) {
    if (equipamento.porcoesPorLote === null || !Number.isFinite(equipamento.porcoesPorLote) || equipamento.porcoesPorLote <= 0) {
      pendencias.push(`Equipamento "${equipamento.nome}": capacidade por ciclo não informada.`);
    } else {
      porcoesPorLote = equipamento.porcoesPorLote;
      lotes = Math.ceil(alvo / porcoesPorLote);
      capacidadeOciosaPorcoes = arredondar(lotes * porcoesPorLote - alvo);
      if (equipamento.minutosPorLote && Number.isFinite(equipamento.minutosPorLote)) {
        minutosTotais = arredondar(lotes * equipamento.minutosPorLote);
      }
    }
  }

  return {
    receita: receita.nome,
    rendimentoOriginal: rendimento,
    porcoesAlvo: alvo,
    fatorEscala: arredondar(fator, 6),
    ingredientes: [...consolidado.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    pendencias,
    equipamento: { porcoesPorLote, lotes, capacidadeOciosaPorcoes, minutosTotais },
  };
}

/** Converte porções e gramatura em peso pronto necessário (g). */
export function pesoProntoNecessario(porcoes: number, gramaturaPorPorcaoG: number): number {
  const p = positivos(porcoes, "porções");
  const g = positivos(gramaturaPorPorcaoG, "gramatura por porção");
  return arredondar(p * g);
}

/**
 * Verifica se a ficha está completa o suficiente para gerar compra oficial.
 *
 * A missão proíbe usar ficha incompleta para compra automática. "Completa"
 * aqui significa: rendimento > 0, ao menos um ingrediente com quantidade e
 * unidade válidas, sem pendência de cálculo e sem linha "a gosto" sem medida.
 */
export function fichaAptaParaCompra(resultado: ResultadoEscala): { apta: boolean; motivo: string | null } {
  if (resultado.ingredientes.length === 0) {
    return { apta: false, motivo: "Ficha sem ingredientes mensuráveis." };
  }
  if (resultado.pendencias.length > 0) {
    return { apta: false, motivo: `Ficha com ${resultado.pendencias.length} pendência(s): ${resultado.pendencias[0]}` };
  }
  if (resultado.ingredientes.some((item) => item.bruto <= 0)) {
    return { apta: false, motivo: "Há ingrediente com quantidade zerada." };
  }
  return { apta: true, motivo: null };
}
