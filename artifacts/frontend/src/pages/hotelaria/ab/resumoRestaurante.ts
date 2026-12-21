type Ocupacao = { adultos: number | null; criancas: number | null };

export function totalHospedes(ocupacao?: Ocupacao | null) {
  if (ocupacao?.adultos == null || ocupacao.criancas == null) return null;
  return ocupacao.adultos + ocupacao.criancas;
}

export function resumoAtendimentos(servicos: ReadonlyArray<{ atendimentosPrevistos: number | null }>) {
  let soma = 0;
  let informados = 0;
  for (const servico of servicos) {
    if (servico.atendimentosPrevistos == null) continue;
    soma += servico.atendimentosPrevistos;
    informados++;
  }
  return { total: informados ? soma : null, parcial: informados > 0 && informados < servicos.length };
}
