/**
 * CRM-ACESSO-ETAPAS — liberação de visibilidade do CRM por função e etapa.
 *
 * Regra: todo usuário vê os registros atribuídos a ele. Além disso, quando o
 * admin do tenant libera etapas para a função dele (tabela
 * `crm_function_stage_access`), ele passa a ver e trabalhar todos os leads cujo
 * card operacional está naquelas `(pipeline, etapa)`.
 *
 * A liberação é explícita: não derivamos de
 * `pipeline_stages.responsaveis_funcoes` (aquilo define quem pode ser
 * responsável pela etapa, não quem enxerga a fila).
 *
 * Desenho:
 *  1. `authenticate` chama `primeStageAccess(req)` (assíncrono, com cache curto
 *     por tenant+função). O resultado fica em `req.crmStageAccess`.
 *  2. `buildUserFunctionFilter` continua síncrono: quando há liberação, acrescenta
 *     um `exists (select 1 from work_cards ...)` — a mesma regra vale para
 *     listagem, contagens e buscas.
 *  3. Leituras/mutações por ID usam `canAccessCrmRecord`, que aplica exatamente
 *     a mesma decisão (evita "aparece na lista e dá 403 ao abrir", caso #3729).
 */
import { and, eq, or, sql, type SQL } from "drizzle-orm";
import {
  db,
  crmFunctionStageAccessTable,
  tenantUserFunctionsTable,
  usersTable,
  workCardsTable,
} from "@workspace/db";
import { seesWholeTenantWallet } from "./crm-visibility.js";

export type StageGrant = { pipeline: string; stageKey: string };

export type StageAccessContext = {
  tenantId: string;
  functionId: string | null;
  grants: StageGrant[];
};

declare global {
  namespace Express {
    interface Request {
      crmStageAccess?: StageAccessContext;
    }
  }
}

const GRANTS_TTL_MS = 60_000;

type CacheEntry<T> = { value: T; expiresAt: number };

const grantsCache = new Map<string, CacheEntry<StageGrant[]>>();
const functionIdCache = new Map<string, CacheEntry<string | null>>();
const checkedLeads = new WeakMap<object, Map<string, boolean>>();

function readCache<T>(cache: Map<string, CacheEntry<T>>, key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
}

function writeCache<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T): T {
  cache.set(key, { value, expiresAt: Date.now() + GRANTS_TTL_MS });
  return value;
}

/** Limpa o cache de uma função (ou do tenant inteiro) após configurar etapas. */
export function invalidateStageAccessCache(tenantId: string, functionId?: string | null): void {
  const prefix = `${tenantId}:`;
  for (const key of [...grantsCache.keys()]) {
    if (!key.startsWith(prefix)) continue;
    if (functionId && key !== `${tenantId}:${functionId}`) continue;
    grantsCache.delete(key);
  }
  if (!functionId) {
    for (const key of [...functionIdCache.keys()]) {
      if (key.startsWith(prefix)) functionIdCache.delete(key);
    }
  }
}

async function resolveFunctionIdFor(
  tenantId: string,
  user: { sub?: string | null; customFunctionId?: string | null; userFunction?: string | null },
): Promise<string | null> {
  // O JWT não carrega `customFunctionId` (ver lib/jwt.ts): a função efetiva do
  // usuário precisa vir da tabela `users`, senão funções custom (ex.: Projetista)
  // nunca casariam e a liberação por etapa ficaria inerte.
  let customFunctionId = user.customFunctionId ?? null;
  let userFunction = user.userFunction ?? null;

  if (user.sub) {
    const key = `${tenantId}:user:${user.sub}`;
    const cached = readCache(functionIdCache, key);
    if (cached !== undefined) return cached;

    const [row] = await db
      .select({
        customFunctionId: usersTable.customFunctionId,
        userFunction: usersTable.userFunction,
      })
      .from(usersTable)
      .where(eq(usersTable.id, user.sub))
      .limit(1);

    if (row) {
      customFunctionId = row.customFunctionId ?? null;
      userFunction = (row.userFunction as string | null) ?? userFunction;
    }

    const resolved = customFunctionId ?? await functionIdBySystemKey(tenantId, userFunction);
    return writeCache(functionIdCache, key, resolved);
  }

  return customFunctionId ?? await functionIdBySystemKey(tenantId, userFunction);
}

async function functionIdBySystemKey(
  tenantId: string,
  userFunction: string | null | undefined,
): Promise<string | null> {
  if (!userFunction) return null;

  const key = `${tenantId}:builtin:${userFunction}`;
  const cached = readCache(functionIdCache, key);
  if (cached !== undefined) return cached;

  const [row] = await db
    .select({ id: tenantUserFunctionsTable.id })
    .from(tenantUserFunctionsTable)
    .where(and(
      eq(tenantUserFunctionsTable.tenantId, tenantId),
      sql`${tenantUserFunctionsTable.systemKey} = ${userFunction}`,
    ))
    .limit(1);

  return writeCache(functionIdCache, key, row?.id ?? null);
}

async function stageGrantsForFunction(tenantId: string, functionId: string | null): Promise<StageGrant[]> {
  if (!functionId) return [];

  const key = `${tenantId}:${functionId}`;
  const cached = readCache(grantsCache, key);
  if (cached) return cached;

  const rows = await db
    .select({ pipeline: crmFunctionStageAccessTable.pipeline, stageKey: crmFunctionStageAccessTable.stageKey })
    .from(crmFunctionStageAccessTable)
    .where(and(
      eq(crmFunctionStageAccessTable.tenantId, tenantId),
      eq(crmFunctionStageAccessTable.functionId, functionId),
    ));

  return writeCache(grantsCache, key, rows);
}

/**
 * Resolve (e memoriza na request) o contexto de acesso por etapa do usuário.
 * Nunca lança: qualquer falha mantém o comportamento histórico (só atribuídos).
 */
export async function primeStageAccess(req: Express.Request): Promise<void> {
  const user = req.user;
  if (!user?.tenantId) {
    req.crmStageAccess = { tenantId: "", functionId: null, grants: [] };
    return;
  }
  if (seesWholeTenantWallet(user) || req.crmStageAccess) return;

  try {
    const functionId = await resolveFunctionIdFor(user.tenantId, {
      sub: user.sub,
      customFunctionId: (user as { customFunctionId?: string | null }).customFunctionId ?? null,
      userFunction: user.userFunction ?? null,
    });
    const grants = await stageGrantsForFunction(user.tenantId, functionId);
    req.crmStageAccess = { tenantId: user.tenantId, functionId, grants };
  } catch (error) {
    const logger = (req as unknown as { log?: { warn?: (obj: unknown, msg: string) => void } }).log;
    logger?.warn?.({ err: error }, "crm-stage-access: falha ao resolver liberação por etapa");
    req.crmStageAccess = { tenantId: user.tenantId, functionId: null, grants: [] };
  }
}

/** Etapas liberadas para o usuário autenticado nesta request. */
export function stageAccessGrants(req: Express.Request): StageGrant[] {
  return req.crmStageAccess?.grants ?? [];
}

/**
 * Condição SQL de "lead autorizado por etapa" para a tabela informada.
 * Retorna `null` quando não há liberação (nenhum filtro extra é aplicado).
 */
export function buildStageLeadScopeCondition(
  req: Express.Request,
  table: { tenantId?: unknown; assignedTo?: unknown; id?: unknown; leadId?: unknown },
): SQL | null {
  const grants = stageAccessGrants(req);
  const tenantId = req.crmStageAccess?.tenantId;
  if (!grants.length || !tenantId) return null;

  const leadColumn = (table as { leadId?: unknown }).leadId ?? (table as { id?: unknown }).id;
  if (!leadColumn) return null;

  // Cuidado: as etapas são ALTERNATIVAS (união), nunca uma conjunção — com `and`
  // nenhum card satisfaz duas etapas ao mesmo tempo e a lista volta vazia.
  const stageConditions = or(...grants.map((grant) => and(
    eq(workCardsTable.pipeline, grant.pipeline),
    eq(workCardsTable.etapa, grant.stageKey),
  )));

  return sql`exists (
    select 1 from ${workCardsTable}
    where ${workCardsTable.leadId} = ${leadColumn as never}
      and ${workCardsTable.tenantId} = ${tenantId}
      and ${stageConditions}
  )`;
}

/**
 * `true` apenas quando o lead está numa etapa liberada para a função do usuário.
 * Não considera carteira própria nem admin — use com critério.
 */
export async function leadInAuthorizedStage(
  req: Express.Request,
  leadId: string | null | undefined,
): Promise<boolean> {
  const user = req.user;
  const grants = stageAccessGrants(req);
  if (!user?.tenantId || !leadId || !grants.length) return false;

  let cache = checkedLeads.get(req as object);
  if (!cache) {
    cache = new Map<string, boolean>();
    checkedLeads.set(req as object, cache);
  }
  const cached = cache.get(leadId);
  if (cached !== undefined) return cached;

  const rows = await db
    .select({ id: workCardsTable.id })
    .from(workCardsTable)
    .where(and(
      eq(workCardsTable.tenantId, user.tenantId),
      eq(workCardsTable.leadId, leadId),
      or(...grants.map((grant) => and(
        eq(workCardsTable.pipeline, grant.pipeline),
        eq(workCardsTable.etapa, grant.stageKey),
      ))),
    ))
    .limit(1);

  const allowed = rows.length > 0;
  cache.set(leadId, allowed);
  return allowed;
}

/**
 * Decisão única de acesso a um registro de CRM (lead/negócio/entrega).
 * Usada por leituras e mutações por ID: admin, dono do registro ou lead numa
 * etapa liberada para a função.
 */
export async function canAccessCrmRecord(
  req: Express.Request,
  record: { leadId?: string | null; assignedTo?: string | null },
): Promise<boolean> {
  const user = req.user;
  if (!user) return false;
  if (seesWholeTenantWallet(user)) return true;
  if (record.assignedTo && record.assignedTo === user.sub) return true;
  return leadInAuthorizedStage(req, record.leadId ?? null);
}
