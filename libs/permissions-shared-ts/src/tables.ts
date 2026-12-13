import {
  defineTable,
  type TableDef,
} from '@pkgs/db-schema-root-shared-ts/define-table';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { ident } from '@pkgs/sql-root-shared-ts/sql';
import { mapSqlPerTable } from '@pkgs/sql-root-shared-ts/sql-batches';

export const permissionQuotaLedger = defineTable({
  domain: 'permissions',
  name: 'permissions_quota_ledger',
  columns: {
    owner_id: 'text',
    quota: 'text',
    idempotency_key: 'text',
    amount: 'integer',
    consumed_at: 'timestamp',
    policy_version: 'text',
  },
  uniqueIndexes: [['owner_id', 'idempotency_key']],
  indexes: [['owner_id', 'quota', 'consumed_at']],
});

export const PERMISSIONS_TABLES = [permissionQuotaLedger] as const;

export async function storedRows(
  db: SqlClient,
  tables: readonly TableDef[]
): Promise<string> {
  const out: Record<string, unknown> = {};
  const entries = await mapSqlPerTable(tables, async ({ name }) => {
    const rows = await db.query(
      sql<Record<string, unknown>>`SELECT * FROM ${ident(name)} ORDER BY id`
    );
    return [name, rows] as const;
  });
  for (const [name, rows] of entries) out[name] = rows;
  return JSON.stringify(out);
}
