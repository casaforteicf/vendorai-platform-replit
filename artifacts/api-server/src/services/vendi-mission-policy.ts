export const places = "prospector.search_companies";
export const maps = "prospector.maps_scrape";
export const isSearch = (id: string) => id === places || id === maps;
type Row = Record<string, unknown>;
type Step = { toolId: string; input: Row; reason: string };
export function norm(v: unknown) {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, stable(v)]),
    );
  return value;
}
export function identity(id: string, input: Row) {
  if (!isSearch(id)) return JSON.stringify([id, stable(input)]);
  const region = norm(input.localidade)
    .replace(/^(estado (do|de) )?/, "")
    .replace(/ brasil$/, "")
    .replace(/\brio grande do sul$/, "rs");
  const term = norm(input.atividade).replace(
    /\bagencias? (de )?viage(m|ns)\b/g,
    "agencia de viagem",
  );
  return JSON.stringify(["search", term, region, input.pageToken ?? ""]);
}
export function normalizePlan(steps: Step[], objective: string) {
  const seen = new Set<string>();
  return steps
    .filter((s) => {
      if (!isSearch(s.toolId)) {
        seen.clear();
        return true;
      }
      const key = identity(s.toolId, s.input);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10)
    .map((s, i) => ({
      ...s,
      objective: s.reason || objective,
      reason: s.reason || objective,
      dependsOn: isSearch(s.toolId) || !i ? [] : [i - 1],
      expected: isSearch(s.toolId)
        ? "Empresas identificáveis com fonte e contato"
        : s.reason || objective,
      completion: isSearch(s.toolId)
        ? "Verificar localização, contato e duplicidades"
        : "Verificar evidência da ferramenta",
      maxAttempts: isSearch(s.toolId) ? 2 : 1,
      alternative: isSearch(s.toolId)
        ? "Consultar resultados anteriores e fontes autorizadas"
        : "Replanejar sem ampliar permissões",
    }));
}
export function classify(message: string) {
  if (/BILLING/.test(message)) return "billing";
  if (/429|QUOTA|RESOURCE_EXHAUSTED|RATE_LIMIT/i.test(message)) return "quota";
  if (/401|API_KEY_INVALID|UNAUTHENTICATED/.test(message))
    return "authentication";
  if (
    /SERVICE_DISABLED|NOT_CONFIGURED|não configurad|MISSING_CONFIG/i.test(
      message,
    )
  )
    return "configuration";
  if (/403|PERMISSION_DENIED|BLOCKED/.test(message)) return "authorization";
  if (
    /timeout|timed out|fetch failed|ECONNRESET|\b(408|5\d\d)\b/i.test(message)
  )
    return "temporary";
  if (/WORKER|BROWSER_FLEET/.test(message)) return "worker";
  return "unknown";
}
const str = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const digits = (x: unknown) =>
  str(x)
    .replace(/\D/g, "")
    .replace(/^55(?=\d{10,11}$)/, "");
function domain(x: unknown) {
  try {
    return new URL(str(x)).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
export function sameCompany(a: Row, b: Row) {
  if (a.cnpj && b.cnpj)
    return digits(a.cnpj) === digits(b.cnpj) && digits(a.cnpj).length === 14;
  if (a.providerId && b.providerId && a.source === b.source)
    return a.providerId === b.providerId;
  if (a.city && b.city && norm(a.city) !== norm(b.city)) return false;
  if (a.state && b.state && norm(a.state) !== norm(b.state)) return false;
  if (norm(a.name) !== norm(b.name) || !norm(a.name)) return false;
  if (a.address && b.address) return norm(a.address) === norm(b.address);
  return (
    (digits(a.phone).length >= 10 && digits(a.phone) === digits(b.phone)) ||
    (!!domain(a.site) &&
      domain(a.site) === domain(b.site) &&
      !!a.city &&
      norm(a.city) === norm(b.city))
  );
}
export function companies(outputs: Row[]) {
  const list: Row[] = [];
  for (const out of outputs) {
    const source = str(out.toolId);
    if (
      (!isSearch(source) &&
        !(source === "crm.leads.list" && out.fallbackKey)) ||
      out.ok !== true
    )
      continue;
    const data = out.data as Row | undefined;
    if (!Array.isArray(data?.results)) continue;
    for (const row of data.results) {
      if (
        !row ||
        !str(row.nomeEmpresa ?? row.nome) ||
        row.businessStatus === "CLOSED_PERMANENTLY"
      )
        continue;
      const item: Row = {
        name: str(row.nomeEmpresa ?? row.nome),
        legalName: str(row.razaoSocial),
        phone: str(row.telefone),
        address: str(row.endereco),
        site: str(row.siteOficial ?? row.site),
        email: str(row.email),
        city: str(row.city),
        state: str(row.state),
        cnpj: str(row.cnpj),
        category: str(row.category),
        providerId: str(row.placeId ?? row.url),
        source,
        obtainedAt: out.obtainedAt,
        query: str(data.query),
        validation: str(row.businessStatus) || "Não verificada",
        confidence: row.telefone && row.endereco ? "Média" : "Baixa",
      };
      const match = list.find((x) => sameCompany(item, x));
      if (!match) list.push(item);
      else
        for (const k of [
          "phone",
          "site",
          "email",
          "city",
          "state",
          "address",
          "cnpj",
          "category",
        ])
          match[k] ||= item[k];
    }
  }
  return list;
}

export function fromEvents(
  events: {
    type: string;
    status: string;
    toolId: string | null;
    output: Row | null;
    createdAt: Date;
  }[],
) {
  return companies(
    events
      .filter((e) => e.type === "tool_result" && e.status === "executed")
      .map((e) => ({ ...e.output, toolId: e.toolId, obtainedAt: e.createdAt })),
  );
}

export function matchesRegion(address: unknown, locality: unknown) {
  const region = norm(locality)
    .replace(/rio grande do sul/g, "rs")
    .replace(/ brasil$/, "");
  const location = norm(address).replace(/rio grande do sul/g, "rs");
  return !!region && (" " + location + " ").includes(" " + region + " ");
}

// Só consultas sem escrita são elegíveis. A API compara novamente a versão ao assumir.
export function staleSearch(
  mission: { status: string; updatedAt: Date; plan: Row[] },
  now = Date.now(),
) {
  return (
    mission.status === "running" &&
    mission.plan.length > 0 &&
    mission.plan.every((s) => isSearch(String(s.toolId))) &&
    now - mission.updatedAt.getTime() >= 30 * 60_000
  );
}
