import { expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import { uniformTestLimit } from '@product/permissions-shared/world';
import { reconcileHostedLimit } from '@product/spaces-shared/reconcile-hosted-limit';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

const ACTOR = 'user_1';
const NOW = '2020-01-01T00:00:00.000Z';
const DATED = '2024-06-01T00:00:00.000Z';
const clientConfig = defineTable({
  domain: 'client_config',
  name: 'client_config',
  columns: { value: 'json' },
});
const TABLES = registerTables([
  ...SPACES_TABLES,
  ...OUTBOX_TABLES,
  clientConfig,
]);

function env(): MutationEnv {
  let next = 0;
  return {
    actorId: ACTOR,
    deviceId: 'device_1',
    accountId: null,
    isAnon: true,
    now: () => new Date(NOW),
    createId: () => `evt-${String((next += 1))}`,
  };
}

async function seed(db: SqlClient): Promise<void> {
  const policy = buildPermissionPolicy({
    usageLimits: {
      hostedSpaces: uniformTestLimit(1),
    },
  });
  await db.run(
    sql`INSERT INTO client_config (id, value) VALUES ('permission_policy', ${JSON.stringify(policy)})`
  );
  await db.run(sql`
    INSERT INTO spaces (id, host_member_id, created_at)
    VALUES (${'undated'}, ${ACTOR}, ${null}), (${'dated'}, ${ACTOR}, ${DATED})
  `);
}

async function outcome(db: SqlClient): Promise<string> {
  try {
    return await reconcileHostedLimit(db, env(), {
      spaceId: 'starting',
      memberId: ACTOR,
      now: NOW,
    });
  } catch (error) {
    if (error instanceof MutationError) return error.code;
    throw error;
  }
}

async function stoppedIds(db: SqlClient): Promise<readonly string[]> {
  const rows = await db.query<{ id: string }>(sql`
    SELECT id
    FROM spaces
    WHERE stopped_at IS NOT NULL
    ORDER BY id ASC
  `);
  return rows.map((row) => row.id);
}

test('a missing hosted created_at is not the earliest live space on either engine', async () => {
  const { sqlClient: postgres } = await createEmulatesPostgresTestClient(
    'hosted_limit_created_at_order'
  );
  const sqlite = SqlClientImplBunSqlite.openMemory();
  try {
    await sqlite.connect();
    await reconcileSqliteSchema(sqlite, TABLES);
    await reconcilePostgresSchema(postgres, TABLES, postgres.dbScope);
    await seed(sqlite);
    await seed(postgres);
    expect(await outcome(sqlite)).toBe('collapsed');
    expect(await outcome(postgres)).toBe('collapsed');
    expect(await stoppedIds(sqlite)).toEqual(['dated', 'undated']);
    expect(await stoppedIds(postgres)).toEqual(['dated', 'undated']);
  } finally {
    await sqlite.disconnect();
    await postgres.disconnect();
  }
});
