import { getTableColumns, sql } from "drizzle-orm";
import { abCardapiosTable } from "@workspace/db";
import type { AbTx } from "./escopo.js";

export type AgendaPersistida = {
  evento: string; hora: string; base: number; menu: unknown; alternativas: unknown[]; origemImportacao?: boolean;
};

// Durante a implantação gradual a tabela pode ainda não ter a coluna.
// A projeção da linha evita que o PostgreSQL tente resolver uma coluna ausente.
export const documentoAgenda = sql<AgendaPersistida | null>
  `nullif(to_jsonb(${abCardapiosTable}.*) -> 'agenda_dia', 'null'::jsonb)`;
export const camposCardapio = {
  ...getTableColumns(abCardapiosTable),
  // A migração da série pode chegar depois da API. A leitura deve continuar disponível.
  matrizSerieId: sql<string | null>`to_jsonb(${abCardapiosTable}.*) ->> 'matriz_serie_id'`.as("matriz_serie_id"),
  agendaDia: documentoAgenda.as("agenda_dia"),
};

export async function agendaDisponivel(tx: AbTx) {
  const r = await tx.execute(sql`
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'ab_cardapios'
        and column_name = 'agenda_dia' and data_type = 'jsonb'
    ) as disponivel
  `);
  return r.rows[0]?.disponivel === true;
}
