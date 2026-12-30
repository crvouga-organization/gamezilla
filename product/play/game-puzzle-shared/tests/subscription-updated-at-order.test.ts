import { expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql, { bulk } from '@platform/sql-shared/sql';
import { billingSubscriptions } from '@product/billing-shared/tables';
import { readAccess } from '@product/permissions-shared/read-access';

const ACCOUNT = 'acct_1';
const NOW_MS = Date.parse('2020-01-01T00:00:00.000Z');
const UPDATED_AT = '2024-06-01T00:00:00.000Z';
const CAPPED = 50;
const clientConfig = defineTable({
  domain: 'client_config',
  name: 'client_config',
  columns: { value: 'json' },
});
const TABLES = registerTables([billingSubscriptions, clientConfig]);

async function seed(db: SqlClient): Promise<void> {
  const ended = Array.from({ length: CAPPED }, (_, index) => [
    `ended-${String(index).padStart(2, '0')}`,
    ACCOUNT,
    'test',
    `sub-${String(index).padStart(2, '0')}`,
    'ended',
    UPDATED_AT,
  ]);
  const rows = [
    ...ended,
    ['undated-active', ACCOUNT, 'test', 'sub-active', 'active', null],
  ];
  await db.run(sql`
    INSERT INTO billing_subscriptions (
      id, account_id, provider, provider_subscription_id, status, updated_at
    ) VALUES ${bulk(rows.map((row) => [row[0], row[1], row[2], row[3], row[4], row[5]]))}
  `);
}

async function entitlement(db: SqlClient): Promise<string> {
  const access = await readAccess(
    db,
    { actorId: ACCOUNT, accountId: ACCOUNT, isAnon: false },
    NOW_MS
  );
  const value = access.facts['entitlement'];
  if (typeof value !== 'string') throw new Error('entitlement fact missing');
  return value;
}

test('a missing subscription updated_at stays outside the capped governing set on either engine', async () => {
  const { sqlClient: postgres } = await createEmulatesPostgresTestClient(
    'subscription_updated_at_order'
  );
  const sqlite = SqlClientImplBunSqlite.openMemory();
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seed(sqlite);
    await seed(postgres);
    expect(await entitlement(sqlite)).toBe('none');
    expect(await entitlement(postgres)).toBe('none');
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
