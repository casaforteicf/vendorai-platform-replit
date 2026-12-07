/**
 * Redistribuição de percentual dentro do grupo do buffet — A&B.
 *
 * Função PURA. O problema que ela resolve: o grupo fecha 100% porque as fatias
 * somam 100%. Se a sobra manda reduzir o risoto de 60% para 56,79%, alguém tem
 * de receber os 3,21% restantes — senão o grupo passa a somar 96,79% e o total
 * do dia encolhe sem ninguém ter decidido isso.
 *
 * Regras:
 *  - o que o operador aprovou MANDA: os valores solicitados não são mexidos,
 *    exceto se a soma deles já passar de 100% (aí são escalados para baixo);
 *  - os demais pratos do grupo absorvem a diferença **proporcionalmente** ao que
 *    já tinham, que é como a cozinha pensa (quem tem mais fatia cede mais);
 *  - grupo sem irmão (um prato só) não tem como absorver: o percentual dele é
 *    sempre 100% e a quantidade se ajusta pela gramatura — devolve aviso, não
 *    inventa número;
 *  - arredondamento de 2 casas com o resíduo no maior irmão, para o grupo
 *    fechar exatamente 100,00%.
 */

export type AjustePercentual = { id: string; porcentagem: number };

export type ResultadoRedistribuicao = {
  /** Percentuais finais dos itens solicitados (pode ter sido escalado). */
  solicitados: AjustePercentual[];
  /** Percentuais finais dos irmãos que absorveram a diferença. */
  irmaos: AjustePercentual[];
  percentualTotal: number;
  avisos: string[];
};

function arredondar(valor: number, casas = 2): number {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
}

function clamp(valor: number, minimo: number, maximo: number): number {
  return Math.min(Math.max(valor, minimo), maximo);
}

export function redistribuirGrupo(entrada: {
  solicitados: AjustePercentual[];
  /** Irmãos do MESMO grupo, com o percentual atual. */
  irmaos: AjustePercentual[];
  tolerancia?: number;
}): ResultadoRedistribuicao {
  const tolerancia = entrada.tolerancia ?? 0.01;
  const avisos: string[] = [];

  const solicitados = entrada.solicitados.map((item) => ({
    id: item.id,
    porcentagem: arredondar(clamp(Number(item.porcentagem), 0, 100)),
  }));

  let somaSolicitada = arredondar(solicitados.reduce((soma, item) => soma + item.porcentagem, 0));

  // O operador aprovou mais que o grupo inteiro: não dá para manter. Escala.
  if (somaSolicitada > 100 + tolerancia) {
    const fator = 100 / somaSolicitada;
    for (const item of solicitados) item.porcentagem = arredondar(item.porcentagem * fator);
    somaSolicitada = arredondar(solicitados.reduce((soma, item) => soma + item.porcentagem, 0));
    avisos.push(`Os percentuais aprovados somavam mais de 100% e foram reduzidos proporcionalmente.`);
  }

  const restante = arredondar(100 - somaSolicitada);
  const irmaosBase = entrada.irmaos.map((item) => ({
    id: item.id,
    porcentagem: Math.max(0, Number(item.porcentagem) || 0),
  }));

  if (irmaosBase.length === 0) {
    if (Math.abs(restante) > tolerancia) {
      avisos.push(
        `Grupo com um único prato: o percentual é sempre 100%. O ajuste de quantidade depende da gramatura do grupo — a soma ficou em ${arredondar(somaSolicitada)}%.`,
      );
    }
    return { solicitados, irmaos: [], percentualTotal: somaSolicitada, avisos };
  }

  const base = irmaosBase.reduce((soma, item) => soma + item.porcentagem, 0);
  const irmaos = irmaosBase.map((item) => ({
    id: item.id,
    // Sem base (todos zerados), divide igualmente — é o único critério neutro.
    porcentagem: base > 0
      ? arredondar((item.porcentagem / base) * restante)
      : arredondar(restante / irmaosBase.length),
  }));

  // Fecha exatamente 100,00%: o resíduo do arredondamento vai para o maior.
  const totalAtual = arredondar(
    solicitados.reduce((soma, item) => soma + item.porcentagem, 0) +
    irmaos.reduce((soma, item) => soma + item.porcentagem, 0),
  );
  const residuo = arredondar(100 - totalAtual);
  if (Math.abs(residuo) > 0 && irmaos.length > 0) {
    let maior = irmaos[0]!;
    for (const item of irmaos) if (item.porcentagem > maior.porcentagem) maior = item;
    maior.porcentagem = arredondar(Math.max(0, maior.porcentagem + residuo));
    if (Math.abs(residuo) >= 0.01) {
      avisos.push(`Resíduo de arredondamento de ${residuo} p.p. ajustado em um dos pratos do grupo.`);
    }
  }

  const percentualTotal = arredondar(
    solicitados.reduce((soma, item) => soma + item.porcentagem, 0) +
    irmaos.reduce((soma, item) => soma + item.porcentagem, 0),
  );
  if (Math.abs(percentualTotal - 100) > tolerancia) {
    avisos.push(`O grupo ficou em ${percentualTotal}% após o ajuste.`);
  }

  return { solicitados, irmaos, percentualTotal, avisos };
}
