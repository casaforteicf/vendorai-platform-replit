import { estadoInicial, horarioDoGrupo, metasDoDia, type EscalaStaff, type EscalaState } from "./escala-ab";

const MESES: Array<[string, number]> = [
  ["JANEIRO", 1], ["FEVEREIRO", 2], ["MARCO", 3], ["ABRIL", 4], ["MAIO", 5], ["JUNHO", 6],
  ["JULHO", 7], ["AGOSTO", 8], ["SETEMBRO", 9], ["OUTUBRO", 10], ["NOVEMBRO", 11], ["DEZEMBRO", 12],
];
const MES_NOME = Object.fromEntries(MESES.map(([nome, numero]) => [numero, nome])) as Record<number, string>;

const ADULTO = /^A\s*-\s*(\d+)$/;
const CRIANCA = /^C\s*-\s*(\d+)$/;

function normalizar(valor: unknown): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function mesDoTitulo(titulo: string): number | null {
  const t = normalizar(titulo);
  for (const [nome, numero] of MESES) if (t.includes(nome)) return numero;
  return null;
}

function setorDaAba(nome: string): string | null {
  const n = normalizar(nome);
  if (n.includes("SALAO")) return "Salão";
  if (n.includes("QUIOSQUE")) return "Quiosque";
  if (n.includes("CONFEITARIA")) return "Confeitaria";
  if (n.includes("COZINHA")) return "Cozinha";
  return null;
}

const DATA_CURTA = /^(\d{2})\/(\d{2})$/;

function numeroPlanilha(valor: unknown): number {
  const texto = String(valor ?? "").trim();
  if (!texto) return 0;
  const normalizado = texto.includes(",") ? texto.replace(/\./g, "").replace(",", ".") : texto;
  const numero = Number(normalizado);
  return Number.isFinite(numero) ? numero : 0;
}

function textoCelula(valor: unknown): string {
  return String(valor ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Formato "escala unica": uma aba com Setor/Colaborador/Cargo/Turno/Regime,
 * horarios individuais e uma coluna por dia (T trabalho, F folga, D descanso
 * 12x36), mais as abas "Cobertura diaria" e "Extras por turno".
 *
 * E o formato da planilha gerencial de dezembro do AJ. Diferente do formato
 * antigo (abas por setor com blocos ALMOCO/JANTAR), aqui o turno e o setor ja
 * vem na linha do colaborador — nao ha nada a inferir.
 */
function lerEscalaUnica(
  wb: { SheetNames: string[]; Sheets: Record<string, unknown> },
  XLSX: { utils: { sheet_to_json: (ws: unknown, opts: Record<string, unknown>) => unknown } },
  inicio: string,
  atual: EscalaState,
): { estado: EscalaState; resumo: ResumoPlanilha } | null {
  const linhasDe = (nome: string): unknown[][] => {
    const ws = wb.Sheets[nome];
    if (!ws) return [];
    return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) as unknown[][];
  };
  const normalizarLinha = (linha: unknown[] | undefined) => (linha ?? []).map((v) => normalizar(v));

  let abaEscala: string | null = null;
  let linhaCabecalho = -1;
  let colunasDias: number[] = [];
  let cabecalho: string[] = [];

  for (const nome of wb.SheetNames) {
    const rows = linhasDe(nome);
    const idx = rows.findIndex((linha) => {
      const cells = normalizarLinha(linha);
      const dias = cells.filter((c) => DATA_CURTA.test(c)).length;
      return cells.includes("COLABORADOR") && dias >= 5;
    });
    if (idx >= 0) {
      abaEscala = nome;
      linhaCabecalho = idx;
      cabecalho = normalizarLinha(rows[idx]);
      colunasDias = (rows[idx] ?? [])
        .map((valor, indice) => (DATA_CURTA.test(textoCelula(valor)) ? indice : -1))
        .filter((indice) => indice >= 0);
      break;
    }
  }
  if (!abaEscala || linhaCabecalho < 0) return null;

  const coluna = (nome: string) => cabecalho.indexOf(normalizar(nome));
  const cSetor = coluna("SETOR");
  const cNome = coluna("COLABORADOR");
  const cCargo = coluna("CARGO");
  const cTurno = coluna("TURNO");
  const cRegime = coluna("REGIME");
  const cEntrada = coluna("ENTRADA");
  const cIntervaloInicio = coluna("INICIO INTERVALO");
  const cIntervaloFim = coluna("FIM INTERVALO");
  const cSaida = coluna("SAIDA");
  if (cNome < 0) return null;

  const rowsEscala = linhasDe(abaEscala);
  const anteriorPorNome = new Map(atual.staff.map((s) => [normalizar(s.name), s]));
  const staff: EscalaStaff[] = [];
  const setores: Record<string, number> = {};

  for (let i = linhaCabecalho + 1; i < rowsEscala.length; i += 1) {
    const linha = rowsEscala[i] ?? [];
    const nome = textoCelula(linha[cNome]);
    if (!nome) break; // fim do bloco de colaboradores
    const setor = textoCelula(linha[cSetor]) || "Cozinha";
    const turno = (textoCelula(linha[cTurno]) || "M").toUpperCase();
    const anterior = anteriorPorNome.get(normalizar(nome));
    const horario = horarioDoGrupo(setor, turno);
    const schedule = colunasDias.map((indice) => (normalizar(linha[indice]) === "T" ? "T" : "F"));
    while (schedule.length < 35) schedule.push("F");

    staff.push({
      name: nome,
      role: textoCelula(linha[cCargo]) || anterior?.role || "Auxiliar",
      sector: setor,
      shift: turno,
      regime: textoCelula(linha[cRegime]) || anterior?.regime || "5x2 integral",
      start: textoCelula(linha[cEntrada]) || horario.start,
      breakStart: cIntervaloInicio >= 0 ? textoCelula(linha[cIntervaloInicio]) : horario.breakStart,
      breakEnd: cIntervaloFim >= 0 ? textoCelula(linha[cIntervaloFim]) : horario.breakEnd,
      end: textoCelula(linha[cSaida]) || horario.end,
      sunday: anterior?.sunday ?? 1,
      schedule: schedule.slice(0, 35),
    });
    setores[setor] = (setores[setor] ?? 0) + 1;
  }
  if (staff.length === 0) return null;

  // Cobertura diaria: pax da noite, pax da manha e metas por turno.
  const abaCobertura = wb.SheetNames.find((nome) => normalizar(nome).includes("COBERTURA"));
  const cobertura = abaCobertura ? linhasDe(abaCobertura) : [];
  const cabecalhoCobertura = normalizarLinha(cobertura[0]);
  const cData = cabecalhoCobertura.indexOf("DATA");
  const cPax = cabecalhoCobertura.indexOf("PAX NOITE");
  const cManha = cabecalhoCobertura.indexOf("PAX MANHA ESTIMADO");
  const colunasMeta = ["COZINHA M", "COZINHA N", "SALAO M", "SALAO N", "SALAO P", "CONFEITARIA M", "CONFEITARIA N", "QUIOSQUE"]
    .map((nome) => cabecalhoCobertura.indexOf(nome));

  const base = estadoInicial(inicio);
  const porRotulo = new Map(cobertura.slice(1).map((linha) => [
    textoCelula(linha[cData]),
    {
      pax: numeroPlanilha(linha[cPax]),
      morning: numeroPlanilha(linha[cManha]),
      targets: colunasMeta.map((indice) => (indice >= 0 ? numeroPlanilha(linha[indice]) : 0)),
    },
  ]));

  // Metas por turno: a cobertura traz os ATIVOS, nao a meta. A meta (que inclui
  // os extras necessarios) esta na aba "Extras por turno", uma linha por
  // data x grupo. Sem isso o deficit de equipe seria sempre zero.
  const GRUPOS_TURNO = ["COZINHA M", "COZINHA N", "SALAO M", "SALAO N", "SALAO P", "CONFEITARIA M", "CONFEITARIA N", "QUIOSQUE"];
  const abaExtras = wb.SheetNames.find((nome) => normalizar(nome).includes("EXTRAS"));
  const extras = abaExtras ? linhasDe(abaExtras) : [];
  const cabecalhoExtras = normalizarLinha(extras[0]);
  const cDataExtra = cabecalhoExtras.indexOf("DATA");
  const cGrupoExtra = cabecalhoExtras.findIndex((nome) => nome.startsWith("SETOR E TURNO"));
  const cMetaExtra = cabecalhoExtras.indexOf("META");
  const cCusto = cabecalhoExtras.findIndex((nome) => nome.startsWith("CUSTO UNITARIO"));
  const metasPorDia = new Map<string, number[]>();
  for (const linha of extras.slice(1)) {
    const data = textoCelula(linha[cDataExtra]);
    const grupo = GRUPOS_TURNO.indexOf(normalizar(linha[cGrupoExtra]));
    if (!data || grupo < 0 || cMetaExtra < 0) continue;
    const metas = metasPorDia.get(data) ?? Array(GRUPOS_TURNO.length).fill(0);
    metas[grupo] = numeroPlanilha(linha[cMetaExtra]);
    metasPorDia.set(data, metas);
  }
  const custo = cCusto >= 0 ? numeroPlanilha(extras[1]?.[cCusto]) : 0;

  let diasComOcupacao = 0;
  const days = base.days.map((dia) => {
    const ocupacao = porRotulo.get(dia.date);
    const meta = metasPorDia.get(dia.date);
    if (!ocupacao && !meta) return dia;
    diasComOcupacao += 1;
    return {
      ...dia,
      pax: ocupacao?.pax ?? 0,
      morning: ocupacao?.morning ?? 0,
      targets: meta ?? ocupacao?.targets ?? dia.targets,
    };
  });

  const prefixoMes = inicio.slice(0, 7);
  const holidays = Object.fromEntries(
    Object.entries(atual.holidays ?? {}).filter(([data]) => data.startsWith(prefixoMes)),
  );

  return {
    estado: {
      ...atual,
      start: inicio,
      cost: custo > 0 ? custo : atual.cost,
      staff,
      days,
      holidays,
      rates: atual.rates,
      criticalPairs: atual.criticalPairs,
      extraPeople: atual.extraPeople ?? [],
    },
    resumo: {
      colaboradores: staff.length,
      setores,
      abas: [abaEscala, ...(abaCobertura ? [abaCobertura] : []), ...(abaExtras ? [abaExtras] : [])],
      abasIgnoradas: wb.SheetNames.filter((nome) => ![(abaEscala as string), abaCobertura, abaExtras].includes(nome)),
      diasComOcupacao,
    },
  };
}

export type ResumoPlanilha = {
  colaboradores: number;
  setores: Record<string, number>;
  abas: string[];
  abasIgnoradas: string[];
  diasComOcupacao: number;
};

type Secao = { tipo: "ALMOCO" | "JANTAR"; linha: number };

/**
 * Lê a planilha mensal de A&B (abas por setor, blocos ALMOÇO/JANTAR, folgas "F"
 * e ocupação A/C) e devolve o estado da escala para o período `inicio`.
 * Abas cujo título indica outro mês são ignoradas.
 */
export async function lerPlanilhaEscala(
  arquivo: ArrayBuffer,
  inicio: string,
  atual: EscalaState,
): Promise<{ estado: EscalaState; resumo: ResumoPlanilha }> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(new Uint8Array(arquivo), { type: "array" });
  const mes = Number(inicio.slice(5, 7));

  // Formato novo (aba unica) tem prioridade: nao ha setor a inferir do nome da aba.
  const unica = lerEscalaUnica(
    wb as unknown as { SheetNames: string[]; Sheets: Record<string, unknown> },
    XLSX as unknown as { utils: { sheet_to_json: (ws: unknown, opts: Record<string, unknown>) => unknown } },
    inicio,
    atual,
  );
  if (unica) return unica;

  const staff: EscalaStaff[] = [];
  const setores: Record<string, number> = {};
  const abas: string[] = [];
  const abasIgnoradas: string[] = [];
  let almoco: number[] | null = null;
  let jantar: number[] | null = null;

  for (const nome of wb.SheetNames) {
    const ws = wb.Sheets[nome];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: "" }) as unknown[][];
    const titulo = String(rows[0]?.[0] ?? "");
    const mesAba = mesDoTitulo(titulo);
    if (mesAba !== null && mesAba !== mes) {
      abasIgnoradas.push(`${nome.trim()} (mês ${MES_NOME[mesAba]})`);
      continue;
    }
    const setor = setorDaAba(nome);
    if (!setor) {
      abasIgnoradas.push(`${nome.trim()} (setor não reconhecido)`);
      continue;
    }

    const secoes: Secao[] = [];
    rows.forEach((linha, i) => {
      const a = normalizar(linha[0]);
      if (a === "ALMOCO") secoes.push({ tipo: "ALMOCO", linha: i });
      else if (a === "JANTAR") secoes.push({ tipo: "JANTAR", linha: i });
    });
    if (secoes.length === 0) {
      abasIgnoradas.push(`${nome.trim()} (sem ALMOÇO/JANTAR)`);
      continue;
    }

    const adicionadosAntes = staff.length;
    secoes.forEach((secao, indice) => {
      const fim = secoes[indice + 1]?.linha ?? rows.length;
      let adultos: number[] | null = null;
      let criancas: number[] | null = null;

      for (let i = secao.linha; i < fim; i += 1) {
        const valores = Array.from({ length: 30 }, (_, d) => normalizar(rows[i]?.[d + 1]));
        const nAdultos = valores.filter((v) => ADULTO.test(v)).length;
        const nCriancas = valores.filter((v) => CRIANCA.test(v)).length;
        if (!adultos && nAdultos >= 20) {
          adultos = valores.map((v) => Number(ADULTO.exec(v)?.[1] ?? 0));
        } else if (!criancas && nCriancas >= 20) {
          criancas = valores.map((v) => Number(CRIANCA.exec(v)?.[1] ?? 0));
        }
      }

      if (secao.tipo === "ALMOCO" && !almoco && adultos) {
        almoco = adultos.map((a, d) => a + (criancas?.[d] ?? 0));
      }
      if (secao.tipo === "JANTAR" && !jantar && adultos) {
        jantar = adultos.map((a, d) => a + (criancas?.[d] ?? 0));
      }

      for (let i = secao.linha; i < fim; i += 1) {
        const linha = rows[i] ?? [];
        const bruto = String(linha[0] ?? "").replace(/\s+/g, " ").trim();
        const chave = normalizar(bruto);
        if (!bruto || chave === "ALMOCO" || chave === "JANTAR") continue;
        if (chave.startsWith("OCUPACAO") || chave.startsWith("ATENCAO") || chave.startsWith("ESCALA")) continue;

        const folgas = new Set<number>();
        for (let d = 1; d <= 30; d += 1) {
          if (normalizar(linha[d]) === "F") folgas.add(d);
        }
        // Linhas de cabeçalho (dias/semana) não têm nome na coluna A; as de
        // ocupação já foram excluídas acima. Só entram nomes de pessoas.
        const turno = setor === "Quiosque" ? "M" : secao.tipo === "ALMOCO" ? "M" : "N";
        const trabalho = 30 - folgas.size;
        staff.push({
          name: bruto,
          role: "Auxiliar",
          sector: setor,
          shift: turno,
          regime: trabalho <= 18 ? "5x2 parcial" : "5x2 integral",
          ...horarioDoGrupo(setor, turno),
          sunday: 1,
          schedule: [...Array.from({ length: 30 }, (_, d) => (folgas.has(d + 1) ? "F" : "T")), ...Array(5).fill("F")],
        });
      }
    });

    if (staff.length > adicionadosAntes) {
      abas.push(nome.trim());
      setores[setor] = (setores[setor] ?? 0) + (staff.length - adicionadosAntes);
    }
  }

  const base = estadoInicial(inicio);
  const days = base.days.map((dia, d) => {
    if (d >= 30 || !almoco || !jantar) return dia;
    const manha = almoco[d] ?? 0;
    const noite = jantar[d] ?? 0;
    return { ...dia, pax: noite, morning: manha, targets: metasDoDia(manha, noite, atual.matrix, atual.minimums) };
  });

  return {
    estado: { ...atual, start: inicio, days, staff, holidays: {} },
    resumo: {
      colaboradores: staff.length,
      setores,
      abas,
      abasIgnoradas,
      diasComOcupacao: almoco && jantar ? 30 : 0,
    },
  };
}
