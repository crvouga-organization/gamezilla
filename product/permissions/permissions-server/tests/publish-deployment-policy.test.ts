import { expect, test } from 'bun:test';
import type { Clock } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import { publishDeploymentPolicy } from '@product/permissions-server/publish-deployment-policy';
import { parsePermissionPolicy } from '@product/permissions-shared/parse-permission-policy';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';

const clock: Clock = {
  now: () => Date.UTC(2026, 11, 21, 12),
};

function isRowOf<T extends Record<string, unknown>>(
  value: unknown
): value is T {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function answer<T extends Record<string, unknown>>(
  query: Sql<T>
): Promise<T[]> {
  const rows: readonly unknown[] = query.sql.includes(
    'INSERT INTO sync_engine_topic_seq'
  )
    ? [{ topic: 'system:client_config', n: 1 }]
    : [];
  return rows.filter(isRowOf<T>);
}

function createFakeDb() {
  const writes: Sql<unknown>[] = [];
  const db: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: answer,
    run: (statement) => {
      writes.push(statement);
      return Promise.resolve({ changes: 1, lastInsertRowid: 0 });
    },
    transaction: (callback) => callback(db),
    prepare: () => ({
      query: () => Promise.resolve([]),
      run: () => Promise.resolve({ changes: 1, lastInsertRowid: 0 }),
    }),
  };
  return { db, writes };
}

test('publishing the deployment policy writes the admin list with unlimited play', async () => {
  const { db, writes } = createFakeDb();
  const policy = buildPermissionPolicy({ adminAccountIds: ['admin-2'] });
  await publishDeploymentPolicy(db, clock, null, policy);

  const policyWrite = writes.find((statement) =>
    statement.values.includes('permission_policy')
  );
  const rawPolicy = policyWrite?.values.find(
    (value) => typeof value === 'string' && value.includes(ACTION.puzzleHintUse)
  );
  expect(rawPolicy).toBeDefined();
  expect(parsePermissionPolicy(rawPolicy)).toEqual(policy);
  expect(
    writes.some((statement) => statement.sql.includes('permissions_rules'))
  ).toBe(false);
});
