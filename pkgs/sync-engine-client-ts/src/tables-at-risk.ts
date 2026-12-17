import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { ident, join } from '@pkgs/sql-root-shared-ts/sql';
import { SYNC_ENGINE_OPTIMISTIC_PEER_ROWS } from '@pkgs/sync-engine-shared-ts/tables';

type Acknowledged = {
  readonly name: string;
  readonly optimistic_writes: number | string | null;
};

export async function readTablesAtRisk(
  db: SqlClient,
  mutationIds: readonly string[],
  startedByApp: (name: string) => boolean
): Promise<ReadonlySet<string> | null> {
  const acknowledged = await db.query(sql<Acknowledged>`
    SELECT name, optimistic_writes FROM sync_engine_mutations
    WHERE id IN (${join([...mutationIds])})
  `);
  if (acknowledged.length !== mutationIds.length) return null;
  let wrote = false;
  for (const mutation of acknowledged) {
    if (Number(mutation.optimistic_writes) === 1) wrote = true;
    else if (!startedByApp(mutation.name)) return null;
  }
  if (!wrote) return new Set();
  const rows = await db.query(sql<{ table_name: string }>`
    SELECT DISTINCT table_name FROM ${ident(SYNC_ENGINE_OPTIMISTIC_PEER_ROWS)}
    WHERE deleted_at IS NULL
  `);
  return rows.length === 0 ? null : new Set(rows.map((row) => row.table_name));
}
