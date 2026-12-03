/**
 * Resolução da chave de tenant usada pelas integrações internas (Browser MCP).
 *
 * A chave pode chegar como UUID interno, slug, subdomínio ou código público.
 * A comparação exata é feita pelo chamador (SQL, sem diferenciar maiúsculas);
 * aqui ficam a normalização canônica e a decisão de unicidade, para que
 * "AJHOTEL", "aj-hotel" e "aj_hotel" resolvam para o mesmo cadastro sem
 * aceitar correspondência parcial (achado H05 da auditoria).
 */

export type TenantLinha = {
  id: string;
  slug: string;
  subdomainSlug: string | null;
  tenantCode: string | null;
};

export type MotivoChaveInvalida = "vazio" | "nao_encontrado" | "ambiguo";

export type ResultadoTenant =
  | { ok: true; tenantId: string }
  | { ok: false; motivo: MotivoChaveInvalida };

/** Remove apenas espaços das pontas; o valor bruto segue para a busca exata. */
export function normalizarChaveTenant(chave: string): string {
  return chave.trim();
}

/**
 * Forma canônica da chave: minúsculas, sem espaços nem separadores.
 * É usada só para comparação por igualdade — nunca por prefixo/contém.
 */
export function canonizarChaveTenant(chave: string): string {
  return chave.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function chavesDoTenant(linha: TenantLinha): string[] {
  return [linha.id, linha.slug, linha.subdomainSlug, linha.tenantCode]
    .filter((valor): valor is string => Boolean(valor));
}

/**
 * Resolve a chave com duas etapas:
 * 1. correspondência exata (o chamador consulta id/slug/subdomínio/código);
 * 2. correspondência pela forma canônica entre todos os tenants, aceita
 *    apenas quando há exatamente um candidato — dois candidatos são
 *    ambíguos e falham em vez de escolher um tenant silenciosamente.
 */
export async function resolverTenantPorChave(
  chave: string,
  buscarExato: (chaveNormalizada: string) => Promise<TenantLinha | null>,
  buscarTodos: () => Promise<TenantLinha[]>,
): Promise<ResultadoTenant> {
  const normalizada = normalizarChaveTenant(chave);
  if (!normalizada) return { ok: false, motivo: "vazio" };

  const exato = await buscarExato(normalizada);
  if (exato) return { ok: true, tenantId: exato.id };

  const canonica = canonizarChaveTenant(normalizada);
  if (canonica.length < 3) return { ok: false, motivo: "nao_encontrado" };

  const todos = await buscarTodos();
  const correspondentes = todos.filter((linha) =>
    chavesDoTenant(linha).some((valor) => canonizarChaveTenant(valor) === canonica));
  if (correspondentes.length === 1) return { ok: true, tenantId: correspondentes[0]!.id };
  if (correspondentes.length > 1) return { ok: false, motivo: "ambiguo" };
  return { ok: false, motivo: "nao_encontrado" };
}
