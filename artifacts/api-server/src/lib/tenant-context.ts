import type { PoolClient } from "pg";
import { db, pool } from "@workspace/db";
import { sql } from "drizzle-orm";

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
