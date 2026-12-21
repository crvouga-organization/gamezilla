import { expect, test } from 'bun:test';
import { publishDeploymentPolicy } from '@libs/permissions-server-ts/publish-deployment-policy';
import { parsePermissionPolicy } from '@libs/permissions-shared-ts/parse-permission-policy';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import { buildPermissionPolicy } from '@libs/permissions-shared-ts/permission-policy';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

const clock: Clock = {
  now: () => Date.UTC(2026, 11, 21, 12),
};

function createFakeDb() {
  const writes: Sql<unknown>[] = [];
  const db: SqlClient = {
    connect: () => Promise.resolve(),
    disconnect: () => Promise.resolve(),
    query: () => Promise.resolve([]),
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

test('publishDeploymentPolicy applies usageLimits and usageLimitsJson overrides', async () => {
  const { db, writes } = createFakeDb();

  await publishDeploymentPolicy(db, clock, null, {
    adminAccountIds: ['admin-1'],
    usageLimitsJson: JSON.stringify({
      puzzleHints: { guest: 2, free: 9, paid: null },
      onlineGames: { guest: 4, free: 12, paid: null },
    }),
    usageLimits: {
      onlineGames: { guest: 6, free: 18, paid: null },
    },
  });

  const policyWrite = writes.find((statement) =>
    statement.values.includes('permission_policy')
  );
  expect(policyWrite).toBeDefined();
  const rawPolicy = policyWrite?.values.find(
    (value) => typeof value === 'string' && value.includes(ACTION.puzzleHintUse)
  );
  const actual = parsePermissionPolicy(rawPolicy);
  const expected = buildPermissionPolicy({
    adminAccountIds: ['admin-1'],
    usageLimits: {
      puzzleHints: { guest: 2, free: 9, paid: null },
      onlineGames: { guest: 6, free: 18, paid: null },
    },
  });

  expect(actual).toEqual(expected);
});

test('publishDeploymentPolicy accepts a plain adminAccountIds array', async () => {
  const { db, writes } = createFakeDb();

  await publishDeploymentPolicy(db, clock, null, ['admin-2']);

  const policyWrite = writes.find((statement) =>
    statement.values.includes('permission_policy')
  );
  const rawPolicy = policyWrite?.values.find(
    (value) => typeof value === 'string' && value.includes(ACTION.puzzleHintUse)
  );
  expect(parsePermissionPolicy(rawPolicy)).toEqual(
    buildPermissionPolicy({ adminAccountIds: ['admin-2'] })
  );
});

test('publishDeploymentPolicy rejects invalid usageLimitsJson', async () => {
  const { db } = createFakeDb();

  await expect(
    publishDeploymentPolicy(db, clock, null, {
      adminAccountIds: [],
      usageLimitsJson: JSON.stringify({
        puzzleHints: { guest: -5, free: 10, paid: null },
      }),
    })
  ).rejects.toThrow();
});
