/**
 * Programação retroativa da produção — A&B.
 *
 * Funções PURAS. A cozinha não pensa "começa às 6h"; pensa "o almoço tem que
 * estar no buffet às 12h". Este módulo converte o horário de serviço em
 * horários de início, andando para trás nas etapas, e aponta conflito de
 * equipamento.
 *
 * Decisões:
 *
 *  - **Tempo é tratado como relógio de parede do hotel.** O cálculo usa
 *    minutos sobre uma data ISO sem fuso (`YYYY-MM-DDTHH:mm`), para não
 *    deslocar a programação pelo fuso do servidor.
 *  - **Higienização ocupa o equipamento.** O tempo de limpeza entra na janela
 *    do equipamento, não na duração da atividade: dois ciclos não podem usar
 *    o mesmo forno enquanto ele limpa.
 *  - **Etapa que começa na véspera aparece na véspera.** Marinada/fermentação
 *    longa é o caso normal, não exceção; `diasAnteriores` lista essas datas
 *    para a agenda do dia anterior também exibir a tarefa.
 *  - **Conflito é erro explícito.** Duas etapas do mesmo equipamento
 *    sobrepostas não são "ajustadas" silenciosamente.
 */

export type EtapaProducao = {
  id: string;
  nome: string;
  /** Duração da atividade (sem higienização). */
  duracaoMin: number;
  /** Etapas que precisam TERMINAR antes desta começar. */
  dependeDe?: string[];
  equipamentoId?: string | null;
  /** Tempo de limpeza/troca que ocupa o equipamento depois da atividade. */
  higienizacaoMin?: number;
  /** Se verdadeiro, a etapa pode rodar em paralelo com outras do mesmo lote. */
  paralelizavel?: boolean;
};

export type EtapaProgramada = {
  id: string;
  nome: string;
  inicio: string;
  fim: string;
  /** Fim + higienização (janela real do equipamento). */
  fimComHigienizacao: string;
  equipamentoId: string | null;
  diasAntesDoServico: number;
};

export type ConflitoEquipamento = {
  equipamentoId: string;
  etapaA: string;
  etapaB: string;
  inicio: string;
  fim: string;
};

export type Cronograma = {
  inicioServico: string;
  etapas: EtapaProgramada[];
  /** Primeiro início calculado — pode cair na véspera. */
  inicioNecessario: string | null;
  diasAnteriores: string[];
  conflitos: ConflitoEquipamento[];
  pendencias: string[];
};

const MINUTO = 60_000;

function parseHorario(iso: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(iso)) {
    throw new Error(`Horário inválido: "${iso}" (use YYYY-MM-DDTHH:mm)`);
  }
  const data = new Date(`${iso}:00Z`);
  if (Number.isNaN(data.getTime())) throw new Error(`Horário inválido: "${iso}"`);
  return data;
}

function formatar(data: Date): string {
  return data.toISOString().slice(0, 16);
}

function addMinutos(data: Date, minutos: number): Date {
  return new Date(data.getTime() + minutos * MINUTO);
}

function diffMinutos(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / MINUTO);
}

/**
 * Planeja a produção de trás para frente, a partir do horário de serviço.
 *
 * A última etapa (sem dependentes) termina exatamente no início do serviço.
 */
export function planejarRetroativamente(entrada: {
  inicioServico: string;
  etapas: EtapaProducao[];
}): Cronograma {
  const servico = parseHorario(entrada.inicioServico);
  const pendencias: string[] = [];
  const porId = new Map<string, EtapaProducao>();

  for (const etapa of entrada.etapas) {
    if (porId.has(etapa.id)) throw new Error(`Etapa duplicada: ${etapa.id}`);
    if (!etapa.nome?.trim()) throw new Error("Etapa sem nome");
    if (!Number.isFinite(etapa.duracaoMin) || etapa.duracaoMin < 0) {
      throw new Error(`Etapa "${etapa.nome}": duração inválida`);
    }
    porId.set(etapa.id, etapa);
  }

  // Dependentes: quem precisa terminar antes de quem.
  const dependentes = new Map<string, string[]>();
  for (const etapa of entrada.etapas) {
    for (const dependencia of etapa.dependeDe ?? []) {
      if (!porId.has(dependencia)) {
        pendencias.push(`Etapa "${etapa.nome}" depende de "${dependencia}", que não existe.`);
        continue;
      }
      const lista = dependentes.get(dependencia) ?? [];
      lista.push(etapa.id);
      dependentes.set(dependencia, lista);
    }
  }

  // Ordenação topológica invertida (quem termina por último é calculado antes).
  const estado = new Map<string, "pendente" | "visitando" | "pronto">();
  const ordem: EtapaProducao[] = [];
  const visitar = (id: string) => {
    const atual = estado.get(id);
    if (atual === "pronto") return;
    if (atual === "visitando") throw new Error(`Dependência circular na produção: ${id}`);
    estado.set(id, "visitando");
    for (const dependente of dependentes.get(id) ?? []) visitar(dependente);
    estado.set(id, "pronto");
    ordem.push(porId.get(id)!);
  };
  for (const etapa of entrada.etapas) visitar(etapa.id);

  const programadas: EtapaProgramada[] = [];

  for (const etapa of ordem) {
    // Termina quando o primeiro dependente começa; sem dependente, no serviço.
    const iniciosDependentes = (dependentes.get(etapa.id) ?? [])
      .map((id) => {
        const programada = programadas.find((item) => item.id === id);
        return programada ? parseHorario(programada.inicio) : null;
      })
      .filter((valor): valor is Date => valor !== null);

    const limite = iniciosDependentes.length > 0
      ? new Date(Math.min(...iniciosDependentes.map((valor) => valor.getTime())))
      : servico;

    const inicio = addMinutos(limite, -etapa.duracaoMin);
    const fim = limite;
    const fimComHigienizacao = addMinutos(fim, etapa.higienizacaoMin ?? 0);

    if (etapa.equipamentoId && (etapa.higienizacaoMin ?? 0) > 0) {
      // A limpeza não pode invadir o próximo ciclo do mesmo equipamento.
      const conflito = programadas.find((item) =>
        item.equipamentoId === etapa.equipamentoId &&
        parseHorario(item.inicio) < fimComHigienizacao &&
        parseHorario(item.fimComHigienizacao) > inicio,
      );
      if (conflito) {
        pendencias.push(`Equipamento ${etapa.equipamentoId} sobreposto entre "${conflito.nome}" e "${etapa.nome}".`);
      }
    }

    programadas.push({
      id: etapa.id,
      nome: etapa.nome,
      inicio: formatar(inicio),
      fim: formatar(fim),
      fimComHigienizacao: formatar(fimComHigienizacao),
      equipamentoId: etapa.equipamentoId ?? null,
      diasAntesDoServico: Math.floor(diffMinutos(servico, inicio) / (24 * 60)),
    });
  }

  programadas.sort((a, b) => a.inicio.localeCompare(b.inicio));

  const inicioNecessario = programadas.length > 0
    ? programadas.reduce((menor, item) => (item.inicio < menor ? item.inicio : menor), programadas[0]!.inicio)
    : null;

  const diasAnteriores = [...new Set(programadas
    .filter((item) => item.inicio.slice(0, 10) < entrada.inicioServico.slice(0, 10))
    .map((item) => item.inicio.slice(0, 10)))].sort();

  return {
    inicioServico: entrada.inicioServico,
    etapas: programadas,
    inicioNecessario,
    diasAnteriores,
    conflitos: detectarConflitos(programadas),
    pendencias,
  };
}

/** Conflitos entre janelas do mesmo equipamento (inclui higienização). */
export function detectarConflitos(etapas: EtapaProgramada[]): ConflitoEquipamento[] {
  const conflitos: ConflitoEquipamento[] = [];
  const porEquipamento = new Map<string, EtapaProgramada[]>();
  for (const etapa of etapas) {
    if (!etapa.equipamentoId) continue;
    const lista = porEquipamento.get(etapa.equipamentoId) ?? [];
    lista.push(etapa);
    porEquipamento.set(etapa.equipamentoId, lista);
  }
  for (const [equipamentoId, lista] of porEquipamento) {
    const ordenadas = [...lista].sort((a, b) => a.inicio.localeCompare(b.inicio));
    for (let i = 1; i < ordenadas.length; i += 1) {
      const anterior = ordenadas[i - 1]!;
      const atual = ordenadas[i]!;
      if (parseHorario(atual.inicio) < parseHorario(anterior.fimComHigienizacao)) {
        conflitos.push({
          equipamentoId,
          etapaA: anterior.id,
          etapaB: atual.id,
          inicio: atual.inicio,
          fim: anterior.fimComHigienizacao < atual.fim ? anterior.fimComHigienizacao : atual.fim,
        });
      }
    }
  }
  return conflitos;
}

/**
 * Janela de disponibilidade do equipamento considerando uma programação já
 * existente. Usado pela tela de produção para sugerir horário livre.
 */
export function capacidadeOciosa(entrada: {
  equipamentoId: string;
  janelaInicio: string;
  janelaFim: string;
  ocupacoes: Array<{ inicio: string; fim: string }>;
}): Array<{ inicio: string; fim: string; minutos: number }> {
  const inicio = parseHorario(entrada.janelaInicio);
  const fim = parseHorario(entrada.janelaFim);
  if (fim <= inicio) return [];
  const ocupadas = entrada.ocupacoes
    .map((item) => ({ inicio: parseHorario(item.inicio), fim: parseHorario(item.fim) }))
    .filter((item) => item.fim > inicio && item.inicio < fim)
    .sort((a, b) => a.inicio.getTime() - b.inicio.getTime());

  const livres: Array<{ inicio: string; fim: string; minutos: number }> = [];
  let cursor = inicio;
  for (const item of ocupadas) {
    if (item.inicio > cursor) {
      livres.push({ inicio: formatar(cursor), fim: formatar(item.inicio), minutos: diffMinutos(item.inicio, cursor) });
    }
    if (item.fim > cursor) cursor = item.fim;
  }
  if (cursor < fim) {
    livres.push({ inicio: formatar(cursor), fim: formatar(fim), minutos: diffMinutos(fim, cursor) });
  }
  return livres;
}
