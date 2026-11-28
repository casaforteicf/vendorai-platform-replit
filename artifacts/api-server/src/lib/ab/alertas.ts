/**
 * Central de alertas do restaurante — regras determinísticas.
 *
 * Função PURA. Cada alerta carrega origem, gravidade, responsável sugerido,
 * recomendação e prazo. A tela grava a situação (aberto/reconhecido/resolvido)
 * e permite atribuir responsável; a REGRA, porém, é código — não texto gerado
 * por modelo de linguagem. Isso mantém o alerta reproduzível: rodar de novo com
 * os mesmos dados produz a mesma lista.
 */

export type Gravidade = "critico" | "alto" | "medio" | "baixo";

export type Alerta = {
  /** Chave estável (regra + entidade) para não duplicar ao recalcular. */
  chave: string;
  origem: string;
  gravidade: Gravidade;
  titulo: string;
  detalhe: string;
  responsavelSugerido: string;
  recomendacao: string;
  prazoDias: number;
  evidencias: Record<string, unknown>;
};

export type EntradaAlertas = {
  hoje: string;
  estoque?: Array<{ insumoNome: string; disponivel: number; minimo: number; unidade: string }>;
  vencimentos?: Array<{ produtoNome: string; validade: string; diasParaVencer: number }>;
  cmv?: { real: number | null; meta: number | null } | null;
  desperdicio?: { custo: number; metaCusto: number | null; kg: number; metaKg: number | null } | null;
  cardapiosSemFicha?: Array<{ data: string; servico: string }>;
  comprasAtrasadas?: Array<{ fornecedor: string | null; dataPrevista: string; diasAtraso: number }>;
  equipamentosSobrecarregados?: Array<{ nome: string; ocupacaoPercentual: number }>;
  equipe?: Array<{ funcao: string; deficit: number }>;
  producaoAcimaDaNecessidade?: Array<{ data: string; servico: string; produzido: number; necessario: number }>;
  receitasCustoElevado?: Array<{ nome: string; custoPorPorcao: number; limite: number }>;
  dadosInconsistentes?: Array<{ descricao: string; origem: string }>;
};

function arredondar(valor: number, casas = 2): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

function chave(partes: Array<string | number>): string {
  return partes.join(":");
}

export function gerarAlertas(entrada: EntradaAlertas): Alerta[] {
  const alertas: Alerta[] = [];

  for (const item of entrada.estoque ?? []) {
    if (item.disponivel <= 0) {
      alertas.push({
        chave: chave(["estoque_zerado", item.insumoNome]),
        origem: "estoque",
        gravidade: "critico",
        titulo: `Sem estoque: ${item.insumoNome}`,
        detalhe: `Saldo disponível ${arredondar(item.disponivel)} ${item.unidade}, mínimo ${arredondar(item.minimo)} ${item.unidade}.`,
        responsavelSugerido: "Almoxarife",
        recomendacao: "Verificar transferência interna antes de comprar; se não houver, abrir solicitação de compra.",
        prazoDias: 0,
        evidencias: { disponivel: item.disponivel, minimo: item.minimo },
      });
    } else if (item.disponivel < item.minimo) {
      alertas.push({
        chave: chave(["estoque_abaixo_minimo", item.insumoNome]),
        origem: "estoque",
        gravidade: "alto",
        titulo: `Estoque abaixo do mínimo: ${item.insumoNome}`,
        detalhe: `Saldo ${arredondar(item.disponivel)} ${item.unidade} contra mínimo ${arredondar(item.minimo)} ${item.unidade}.`,
        responsavelSugerido: "Almoxarife",
        recomendacao: "Programar reposição considerando o prazo de entrega.",
        prazoDias: 2,
        evidencias: { disponivel: item.disponivel, minimo: item.minimo },
      });
    }
  }

  for (const item of entrada.vencimentos ?? []) {
    if (item.diasParaVencer < 0) {
      alertas.push({
        chave: chave(["vencido", item.produtoNome, item.validade]),
        origem: "validade",
        gravidade: "critico",
        titulo: `Produto vencido: ${item.produtoNome}`,
        detalhe: `Validade ${item.validade}. Lote não pode ser usado nem reservado.`,
        responsavelSugerido: "Responsável técnico",
        recomendacao: "Bloquear o lote, registrar descarte e apurar a causa.",
        prazoDias: 0,
        evidencias: { validade: item.validade, diasParaVencer: item.diasParaVencer },
      });
    } else if (item.diasParaVencer <= 3) {
      alertas.push({
        chave: chave(["vencendo", item.produtoNome, item.validade]),
        origem: "validade",
        gravidade: "alto",
        titulo: `Vence em ${item.diasParaVencer} dia(s): ${item.produtoNome}`,
        detalhe: `Validade ${item.validade}. Priorizar no cardápio (FEFO) se ainda estiver elegível.`,
        responsavelSugerido: "Chef de cozinha",
        recomendacao: "Incluir o item no próximo cardápio ou avaliar transferência para posição de maior giro.",
        prazoDias: item.diasParaVencer,
        evidencias: { validade: item.validade, diasParaVencer: item.diasParaVencer },
      });
    }
  }

  if (entrada.cmv && entrada.cmv.real !== null && entrada.cmv.meta !== null) {
    const desvio = entrada.cmv.real - entrada.cmv.meta;
    if (desvio > 0) {
      alertas.push({
        chave: "cmv_acima_meta",
        origem: "cmv",
        gravidade: desvio >= 5 ? "critico" : "alto",
        titulo: "CMV acima da meta",
        detalhe: `CMV realizado ${arredondar(entrada.cmv.real)}% contra meta ${arredondar(entrada.cmv.meta)}% (desvio +${arredondar(desvio)} p.p.).`,
        responsavelSugerido: "Gerente de A&B",
        recomendacao: "Revisar gramaturas, desperdício e preços de compra; comparar com o CMV projetado do período.",
        prazoDias: 3,
        evidencias: { real: entrada.cmv.real, meta: entrada.cmv.meta, desvio },
      });
    }
  }

  if (entrada.desperdicio) {
    const { custo, metaCusto, kg, metaKg } = entrada.desperdicio;
    if (metaCusto !== null && custo > metaCusto) {
      alertas.push({
        chave: "desperdicio_custo_acima_meta",
        origem: "desperdicio",
        gravidade: "alto",
        titulo: "Desperdício acima da meta de custo",
        detalhe: `Custo de perdas R$ ${arredondar(custo)} contra meta R$ ${arredondar(metaCusto)}.`,
        responsavelSugerido: "Chef de cozinha",
        recomendacao: "Identificar as receitas com maior sobra e ajustar a quantidade produzida.",
        prazoDias: 5,
        evidencias: { custo, metaCusto, kg: arredondar(kg, 3) },
      });
    }
    if (metaKg !== null && kg > metaKg) {
      alertas.push({
        chave: "desperdicio_kg_acima_meta",
        origem: "desperdicio",
        gravidade: "medio",
        titulo: "Peso de sobras acima da meta",
        detalhe: `${arredondar(kg, 3)} kg contra meta de ${arredondar(metaKg, 3)} kg.`,
        responsavelSugerido: "Chef de cozinha",
        recomendacao: "Comparar produção planejada e realizada por serviço.",
        prazoDias: 7,
        evidencias: { kg: arredondar(kg, 3), metaKg: arredondar(metaKg, 3) },
      });
    }
  }

  for (const item of entrada.cardapiosSemFicha ?? []) {
    alertas.push({
      chave: chave(["cardapio_sem_ficha", item.data, item.servico]),
      origem: "cardapio",
      gravidade: "alto",
      titulo: "Cardápio sem ficha técnica vinculada",
      detalhe: `${item.data} · ${item.servico}: há prato sem ficha válida.`,
      responsavelSugerido: "Chef de cozinha",
      recomendacao: "Vincular a ficha ou remover o prato do cardápio antes de gerar a produção.",
      prazoDias: 1,
      evidencias: { data: item.data, servico: item.servico },
    });
  }

  for (const item of entrada.comprasAtrasadas ?? []) {
    alertas.push({
      chave: chave(["compra_atrasada", item.fornecedor ?? "sem-fornecedor", item.dataPrevista]),
      origem: "compras",
      gravidade: item.diasAtraso >= 3 ? "critico" : "alto",
      titulo: "Entrega de compra atrasada",
      detalhe: `${item.fornecedor ?? "Fornecedor não informado"} · previsto para ${item.dataPrevista} · ${item.diasAtraso} dia(s) de atraso.`,
      responsavelSugerido: "Comprador",
      recomendacao: "Cobrar o fornecedor e reavaliar a necessidade de compra emergencial.",
      prazoDias: 0,
      evidencias: { dataPrevista: item.dataPrevista, diasAtraso: item.diasAtraso },
    });
  }

  for (const item of entrada.equipamentosSobrecarregados ?? []) {
    if (item.ocupacaoPercentual > 90) {
      alertas.push({
        chave: chave(["equipamento_sobrecarregado", item.nome]),
        origem: "equipamentos",
        gravidade: item.ocupacaoPercentual > 100 ? "critico" : "alto",
        titulo: `Equipamento sobrecarregado: ${item.nome}`,
        detalhe: `Ocupação de ${arredondar(item.ocupacaoPercentual, 1)}% na programação.`,
        responsavelSugerido: "Chef de cozinha",
        recomendacao: "Redistribuir ciclos ou antecipar a produção para o dia anterior.",
        prazoDias: 1,
        evidencias: { ocupacaoPercentual: item.ocupacaoPercentual },
      });
    }
  }

  for (const item of entrada.equipe ?? []) {
    if (item.deficit > 0) {
      alertas.push({
        chave: chave(["equipe_deficit", item.funcao]),
        origem: "equipe",
        gravidade: item.deficit >= 2 ? "alto" : "medio",
        titulo: `Falta de colaboradores: ${item.funcao}`,
        detalhe: `Déficit de ${item.deficit} profissional(is) para a demanda planejada.`,
        responsavelSugerido: "Recursos humanos",
        recomendacao: "Avaliar remanejamento da escala e, se necessário, convocar extra cadastrado.",
        prazoDias: 2,
        evidencias: { deficit: item.deficit },
      });
    }
  }

  for (const item of entrada.producaoAcimaDaNecessidade ?? []) {
    if (item.necessario > 0 && item.produzido > item.necessario * 1.2) {
      alertas.push({
        chave: chave(["producao_excessiva", item.data, item.servico]),
        origem: "producao",
        gravidade: "medio",
        titulo: "Produção acima da necessidade",
        detalhe: `${item.data} · ${item.servico}: produzido ${arredondar(item.produzido)} contra necessário ${arredondar(item.necessario)}.`,
        responsavelSugerido: "Chef de cozinha",
        recomendacao: "Ajustar a quantidade do próximo serviço e verificar aceitação do prato.",
        prazoDias: 2,
        evidencias: { produzido: item.produzido, necessario: item.necessario },
      });
    }
  }

  for (const item of entrada.receitasCustoElevado ?? []) {
    if (item.custoPorPorcao > item.limite) {
      alertas.push({
        chave: chave(["receita_custo_elevado", item.nome]),
        origem: "receitas",
        gravidade: "medio",
        titulo: `Receita com custo elevado: ${item.nome}`,
        detalhe: `Custo por porção R$ ${arredondar(item.custoPorPorcao)} acima do limite R$ ${arredondar(item.limite)}.`,
        responsavelSugerido: "Gerente de A&B",
        recomendacao: "Revisar fornecedor, rendimento e gramatura; avaliar substituição no cardápio.",
        prazoDias: 7,
        evidencias: { custoPorPorcao: item.custoPorPorcao, limite: item.limite },
      });
    }
  }

  for (const item of entrada.dadosInconsistentes ?? []) {
    alertas.push({
      chave: chave(["dados_inconsistentes", item.origem, item.descricao]),
      origem: "dados",
      gravidade: "medio",
      titulo: "Dados incompletos ou inconsistentes",
      detalhe: item.descricao,
      responsavelSugerido: "Gerente de A&B",
      recomendacao: "Corrigir o cadastro na origem; cálculos que dependem dele ficam pendentes.",
      prazoDias: 3,
      evidencias: { origem: item.origem },
    });
  }

  const ordem: Record<Gravidade, number> = { critico: 0, alto: 1, medio: 2, baixo: 3 };
  return alertas.sort((a, b) => ordem[a.gravidade] - ordem[b.gravidade] || a.titulo.localeCompare(b.titulo, "pt-BR"));
}
