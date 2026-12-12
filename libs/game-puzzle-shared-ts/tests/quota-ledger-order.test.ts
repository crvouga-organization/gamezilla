import { expect, test } from 'bun:test';
import {
  PERMISSION_QUOTA_LEDGER_LIMIT,
  permissionQuotaLedgerQuery,
} from '@libs/permissions-shared-ts/permission-quota-ledger-query';
import { PERMISSIONS_TABLES } from '@libs/permissions-shared-ts/tables';
import { createMockingbirdPostgresTestClient } from '@pkgs/db-schema-postgres-server-ts/mockingbird-postgres-test-client';
import { reconcilePostgresSchema } from '@pkgs/db-schema-postgres-shared-ts/reconcile-postgres-schema';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import { runQuery } from '@pkgs/sync-engine-server-ts/run-query';
import { applyHardLimit } from '@pkgs/sync-engine-shared-ts/apply-hard-limit';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';

const OWNER = 'user_1';
const CONSUMED_AT = '2024-06-01T00:00:00.000Z';
const TABLES = registerTables(PERMISSIONS_TABLES);
const env = {
  actorId: OWNER,
  deviceId: 'device_1',
  accountId: OWNER,
  isAnon: false,
  now: () => new Date(CONSUMED_AT),
};

async function seedLedger(db: SqlClient): Promise<void> {
  const dated = Array.from(
    { length: PERMISSION_QUOTA_LEDGER_LIMIT },
    (_, index) =>
      [`dated-${String(index).padStart(4, '0')}`, CONSUMED_AT] as const
  );
  const rows = [
    ...dated,
    ['missing-at-a', null] as const,
    ['missing-at-b', null] as const,
  ];
  const batchSize = 1000;
  const batchCount = Math.ceil(rows.length / batchSize);
  for (let index = 0; index < batchCount; index++) {
    const start = index * batchSize;
    const batch = rows
      .slice(start, start + batchSize)
      .map(([id, consumedAt]) => [id, OWNER, 'quota', id, 1, consumedAt, 'v1']);
    await db.run(sql`
      INSERT INTO permissions_quota_ledger (
        id, owner_id, quota, idempotency_key, amount, consumed_at, policy_version
      ) VALUES ${bulk(batch.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6]]))}
    `);
  }
}

test('the capped quota ledger keeps the same prefix on Postgres and SQLite when a timestamp is missing', async () => {
  const { sqlClient: postgres } = await createMockingbirdPostgresTestClient(
    'quota_ledger_consumed_at_order'
  );
  const sqlite = SqlClientImplBunSqlite.openMemory();
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seedLedger(sqlite);
    await seedLedger(postgres);

    const localRows = await permissionQuotaLedgerQuery.run(
      { db: { query: (query) => sqlite.query(sql<QueryRow>`${query}`) }, env },
      {}
    );
    const localPrefix = applyHardLimit(
      localRows,
      PERMISSION_QUOTA_LEDGER_LIMIT
    );
    const localIds = (localPrefix['permissions_quota_ledger'] ?? []).map(
      (row) => row['id']
    );
    expect(localIds).toHaveLength(PERMISSION_QUOTA_LEDGER_LIMIT);

    const result = await runQuery(
      {
        db: postgres,
        registry: {
          [permissionQuotaLedgerQuery.name]: permissionQuotaLedgerQuery,
        },
        auth: env,
        nextCheckpoint: () => '1',
      },
      { name: permissionQuotaLedgerQuery.name, params: {} }
    );
    if (!(result.status === 'ok' && 'tables' in result)) {
      throw new Error('quota ledger query did not return entity tables');
    }
    const remoteIds = (result.tables['permissions_quota_ledger'] ?? []).map(
      (row) => row['id']
    );
    expect(remoteIds[0]).toBe('dated-0000');
    expect(remoteIds).not.toContain('missing-at-a');
    expect(remoteIds).not.toContain('missing-at-b');
    expect(remoteIds).toEqual(localIds);
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
