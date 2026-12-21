import { expect, test } from 'bun:test';
import { ClientConfigKey } from '@libs/app-config-shared-ts/client-config-keys';
import { clientConfig } from '@libs/app-config-shared-ts/client-config-query';
import { parsePermissionPolicy } from '@libs/permissions-shared-ts/parse-permission-policy';
import { DEFAULT_PERMISSION_POLICY } from '@libs/permissions-shared-ts/permission-policy';
import {
  readAccess,
  readBillingGracePeriodMs,
} from '@libs/permissions-shared-ts/read-access';
import {
  attachRequestReadScope,
  requestReadSharing,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';

const ROWS = [
  { id: ClientConfigKey.billingEnabled, value: 'true', deleted_at: null },
  {
    id: ClientConfigKey.billingGracePeriodMs,
    value: '42000',
    deleted_at: null,
  },
  { id: 'other_flag', value: 'x', deleted_at: null },
];

function countingDb() {
  let configReads = 0;
  const db = attachRequestReadScope({
    query: (q: Sql<unknown>) =>
      new Promise<typeof ROWS>((resolve) => {
        if (q.sql.includes('client_config')) {
          configReads += 1;
          resolve(ROWS);
          return;
        }
        resolve([]);
      }),
  });
  return { db, getConfigReads: () => configReads };
}

test('clientConfig and readAccess share one client_config query in either batch order', async () => {
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'dev-1',
    isAnon: false,
    now: () => new Date(1_700_000_000_000),
  };

  for (const order of ['config-first', 'access-first'] as const) {
    const tracker = countingDb();
    requestReadSharing.setBatchQueryNames(
      tracker.db,
      new Set(['clientConfig', 'billingSummary'])
    );
    const runConfig = () => clientConfig.run({ db: tracker.db, env }, {});
    const runAccess = () => readAccess(tracker.db, env, 1_700_000_000_000);
    const [cfg] =
      order === 'config-first'
        ? await Promise.all([runConfig(), runAccess()])
        : await Promise.all([runAccess(), runConfig()]).then(
            ([a, c]) => [c, a] as const
          );
    const graceMs = await readBillingGracePeriodMs(tracker.db);
    expect(tracker.getConfigReads()).toBe(1);
    expect(cfg['client_config']).toHaveLength(ROWS.length);
    expect(graceMs).toBe(42_000);
  }
});

test('readAccess and parsePermissionPolicy memoize the parsed permission policy across repeated checks in a batch', async () => {
  const serialized = JSON.stringify(DEFAULT_PERMISSION_POLICY);
  const firstParsed = parsePermissionPolicy(serialized);
  const secondParsed = parsePermissionPolicy(serialized);
  expect(secondParsed).toBe(firstParsed);

  const objectRaw: unknown = JSON.parse(serialized);
  expect(parsePermissionPolicy(objectRaw)).toBe(
    parsePermissionPolicy(objectRaw)
  );

  const rowsWithPolicy = [
    ...ROWS,
    {
      id: ClientConfigKey.permissionPolicy,
      value: objectRaw,
      deleted_at: null,
    },
  ];
  const db = attachRequestReadScope({
    query: () => Promise.resolve(rowsWithPolicy),
  });
  const env = {
    actorId: 'alice',
    accountId: null,
    deviceId: 'dev-1',
    isAnon: true,
    now: () => new Date(1_700_000_000_000),
  };
  const [snap1, snap2] = await Promise.all([
    readAccess(db, env, 1_700_000_000_000),
    readAccess(db, env, 1_700_000_000_000),
  ]);
  expect(snap1.policy).toBe(snap2.policy);
});
