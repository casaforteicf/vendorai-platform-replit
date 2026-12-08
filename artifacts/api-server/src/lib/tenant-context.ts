import { AsyncLocalStorage } from "node:async_hooks";
import type { NextFunction, Request, Response } from "express";
import type { PoolClient } from "pg";
import { db, pool } from "@workspace/db";
import { sql } from "drizzle-orm";

/**
 * Contexto de banco por requisição autenticada.
 *
 * Tabelas com RLS exigem `app.tenant_id` na conexão. O middleware reserva uma
 * conexão, fixa o tenant e o `scopedQuery` a reutiliza durante a requisição.
 * A fila interna serializa consultas: um PoolClient não aceita queries
 * concorrentes, e vários serviços usam Promise.all.
 */
type TenantDbContext = { client: PoolClient; queue: Promise<unknown> };
const storage = new AsyncLocalStorage<TenantDbContext>();

export async function tenantContextMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const tenantId = String(req.params["tenantId"] ?? req.user?.tenantId ?? "").trim();
  if (!tenantId) {
    next();
    return;
  }
  let client: PoolClient;
  try {
    client = await pool.connect();
    await client.query(
      "SELECT set_config('app.tenant_id', $1, false), set_config('app.is_super_admin', 'false', false)",
      [tenantId],
    );
  } catch (error) {
    next(error);
    return;
  }
  let released = false;
  const state: TenantDbContext = { client, queue: Promise.resolve() };
  const release = () => {
    if (released) return;
    released = true;
    // Espera a fila da requisição terminar antes de limpar o GUC e devolver
    // a conexão ao pool. Sem isso, a próxima requisição poderia herdar o
    // tenant desta em uma conexão reutilizada.
    void state.queue
      .catch(() => undefined)
      .then(() => client.query("RESET app.tenant_id"))
      .catch(() => undefined)
      .finally(() => client.release());
  };
  res.once("finish", release);
  res.once("close", release);
  storage.run(state, () => next());
}

export function scopedQuery(sqlText: string, params?: unknown[]) {
  const state = storage.getStore();
  if (!state) return pool.query(sqlText, params as never[]);
  // Um PoolClient não aceita consultas concorrentes. Serializamos a fila da
  // requisição para que Promise.all em serviços continue seguro sob RLS.
  const run = state.queue.then(() => state.client.query(sqlText, params as never[]));
  state.queue = run.catch(() => undefined);
  return run;
}

/**
 * Executa um bloco em transação com o tenant fixado para a RLS.
 *
 * Filtrar `tenant_id = $1` no SQL não basta quando a tabela tem RLS: a policy
 * exige `app_security.current_tenant_id()`, que só existe se o contexto for
 * definido na conexão. Sem isso a consulta volta vazia **sem erro** — pior que
 * um 500, porque parece "não há dados".
 *
 * Regra do lote de RLS (HOT-AUD-04): toda leitura/escrita em tabela com RLS
 * passa por aqui (ou por um helper equivalente que fixe o contexto).
 */
export async function withTenantClient<T>(
  tenantId: string,
  fn: (client: PoolClient) => Promise<T>,
  options: { isSuperAdmin?: boolean } = {},
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT app_security.set_tenant_context($1, $2)", [
      tenantId,
      options.isSuperAdmin === true,
    ]);
    const resultado = await fn(client);
    await client.query("COMMIT");
    return resultado;
  } catch (erro) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw erro;
  } finally {
    client.release();
  }
}

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Versão para Drizzle: abre transação e fixa o contexto do tenant no mesmo
 * client. Usar quando a consulta é feita com `tx.select/insert/update`.
 */
export async function withTenantTx<T>(
  tenantId: string,
  fn: (tx: DbTx) => Promise<T>,
  options: { isSuperAdmin?: boolean } = {},
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    await tx.execute(sql`select set_config('app.is_super_admin', ${options.isSuperAdmin ? "true" : "false"}, true)`);
    return fn(tx);
  });
}
