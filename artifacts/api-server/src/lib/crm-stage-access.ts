/**
 * CRM-ACESSO-ETAPAS — liberação de visibilidade do CRM por função e etapa.
 *
 * Regra (união das fontes):
 *   1. registros atribuídos ao próprio usuário (regra histórica);
 *   2. etapas liberadas explicitamente para a função em
 *      `crm_function_stage_access` (tela Usuários → Funções);
 *   3. etapas em que a função é **responsável** (`pipeline_stages.responsaveis_funcoes`):
 *      quem executa a etapa enxerga a fila dela — é o que o admin configura no
 *      editor de etapas e passa a valer para todos os usuários daquela função.
 *
 * Desenho:
 *  1. `authenticate` chama `primeStageAccess(req)` (assíncrono, cache curto por
 *     usuário). O resultado fica em `req.crmStageAccess`.
 *  2. `buildUserFunctionFilter` continua síncrono: quando há liberação, acrescenta
 *     um `exists (select 1 from work_cards …)` — a mesma regra vale para
 *     listagem, contagens e buscas.
 *  3. Leituras/mutações por ID usam `canAccessCrmRecord`, que aplica exatamente
 *     a mesma decisão (evita "aparece na lista e dá 403 ao abrir", caso #3729).
 */
import { and, eq, or, sql, type SQL } from "drizzle-orm";
import {
  db,
  crmFunctionStageAccessTable,
  pipelineStagesTable,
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

const ACCESS_TTL_MS = 60_000;

type CacheEntry<T> = { value: T; expiresAt: number };

type ResolvedAccess = { functionId: string | null; grants: StageGrant[] };

const accessCache = new Map<string, CacheEntry<ResolvedAccess>>();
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
  cache.set(key, { value, expiresAt: Date.now() + ACCESS_TTL_MS });
  return value;
}

/**
 * Limpa o cache de liberações do tenant. Chamado quando o admin altera as
 * funções responsáveis de uma etapa ou as etapas liberadas de uma função, para
 * que a mudança valha imediatamente para todos os usuários.
 */
export function invalidateStageAccessCache(tenantId: string, _functionId?: string | null): void {
  const prefix = `${tenantId}:`;
  for (const key of [...accessCache.keys()]) {
    if (key.startsWith(prefix)) accessCache.delete(key);
  }
}

function grantKey(grant: StageGrant): string {
  return `${grant.pipeline}::${grant.stageKey}`;
}

function mergeGrants(...lists: StageGrant[][]): StageGrant[] {
  const seen = new Map<string, StageGrant>();
  for (const list of lists) {
    for (const grant of list) seen.set(grantKey(grant), grant);
  }
  return [...seen.values()].sort(
    (a, b) => a.pipeline.localeCompare(b.pipeline) || a.stageKey.localeCompare(b.stageKey),
  );
}

async function functionIdBySystemKey(
  tenantId: string,
  userFunction: string | null | undefined,
): Promise<string | null> {
  if (!userFunction) return null;
  const [row] = await db
    .select({ id: tenantUserFunctionsTable.id })
    .from(tenantUserFunctionsTable)
    .where(and(
      eq(tenantUserFunctionsTable.tenantId, tenantId),
      sql`${tenantUserFunctionsTable.systemKey} = ${userFunction}`,
    ))
    .limit(1);
  return row?.id ?? null;
}

async function explicitGrants(tenantId: string, functionId: string | null): Promise<StageGrant[]> {
  if (!functionId) return [];
  return db
    .select({ pipeline: crmFunctionStageAccessTable.pipeline, stageKey: crmFunctionStageAccessTable.stageKey })
    .from(crmFunctionStageAccessTable)
    .where(and(
      eq(crmFunctionStageAccessTable.tenantId, tenantId),
      eq(crmFunctionStageAccessTable.functionId, functionId),
    ));
}

/**
 * Etapas em que a função do usuário é responsável. Etapa SEM funções
 * configuradas não libera nada (não usar "vazio = todos" aqui).
 */
async function stageDerivedGrants(tenantId: string, refs: string[]): Promise<StageGrant[]> {
  if (refs.length === 0) return [];
  return db
    .select({ pipeline: pipelineStagesTable.pipeline, stageKey: pipelineStagesTable.key })
    .from(pipelineStagesTable)
    .where(and(
      eq(pipelineStagesTable.tenantId, tenantId),
      // `array[...]` (e não `${refs}::text[]`) porque o driver envia um array JS
      // como parâmetro escalar; o cast falhava com "malformed array literal".
      sql`${pipelineStagesTable.responsaveisFuncoes} && array[${sql.join(refs.map((ref) => sql`${ref}`), sql`, `)}]::text[]`,
    ));
}

async function resolveAccessFor(
  tenantId: string,
  user: { sub?: string | null; userFunction?: string | null },
): Promise<ResolvedAccess> {
  let userFunction = user.userFunction ?? null;
  let customFunctionId: string | null = null;

  if (user.sub) {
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
  }

  const functionId = customFunctionId ?? await functionIdBySystemKey(tenantId, userFunction);

  const refs: string[] = [];
  if (userFunction) refs.push(`builtin:${userFunction}`);
  if (functionId) refs.push(`custom:${functionId}`);

  const [explicit, derived] = await Promise.all([
    explicitGrants(tenantId, functionId),
    stageDerivedGrants(tenantId, refs),
  ]);

  return { functionId, grants: mergeGrants(explicit, derived) };
}

/**
 * Resolve (e memoriza na request) as etapas liberadas para o usuário.
 * Nunca lança: qualquer falha mantém o comportamento histórico (só atribuídos).
 */
export async function primeStageAccess(req: Express.Request): Promise<void> {
  const user = req.user;
  if (!user?.tenantId) {
    req.crmStageAccess = { tenantId: "", functionId: null, grants: [] };
    return;
  }
  if (seesWholeTenantWallet(user) || req.crmStageAccess) return;

  const cacheKey = `${user.tenantId}:user:${user.sub ?? "anon"}`;
  const cached = readCache(accessCache, cacheKey);
  if (cached) {
    req.crmStageAccess = { tenantId: user.tenantId, functionId: cached.functionId, grants: cached.grants };
    return;
  }

  try {
    const resolved = await resolveAccessFor(user.tenantId, {
      sub: user.sub,
      userFunction: user.userFunction ?? null,
    });
    writeCache(accessCache, cacheKey, resolved);
    req.crmStageAccess = { tenantId: user.tenantId, functionId: resolved.functionId, grants: resolved.grants };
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
 * Condição SQL direta em `work_cards` (o card já carrega pipeline/etapa).
 * Usada para liberar a fila operacional de quem executa a etapa, sem afrouxar
 * a regra de carteira dos demais registros.
 */
export function buildWorkCardStageScopeCondition(req: Express.Request): SQL | null {
  const grants = stageAccessGrants(req);
  if (!grants.length) return null;
  return or(...grants.map((grant) => and(
    eq(workCardsTable.pipeline, grant.pipeline),
    eq(workCardsTable.etapa, grant.stageKey),
  ))) ?? null;
}

/** `true` quando o card está numa etapa liberada para a função do usuário. */
export function workCardInAuthorizedStage(
  req: Express.Request,
  card: { pipeline?: string | null; etapa?: string | null },
): boolean {
  const grants = stageAccessGrants(req);
  if (!grants.length || !card.pipeline || !card.etapa) return false;
  return grants.some((grant) => grant.pipeline === card.pipeline && grant.stageKey === card.etapa);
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
