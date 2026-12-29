import { expect, test } from 'bun:test';
import {
  attachRequestReadScope,
  bumpRequestReadVersion,
  requestReadSharing,
} from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';
import {
  ClientConfigKey,
  MEMBERSHIP_RULES_ACTIVE,
} from '@product/app-config-shared/client-config-keys';
import { clientConfig } from '@product/app-config-shared/client-config-query';
import { parsePermissionPolicy } from '@product/permissions-shared/parse-permission-policy';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import {
  hasCachedAccess,
  readAccess,
  readAccessConfig,
  readBillingGracePeriodMs,
  rememberSignedInAccountSubscriptions,
} from '@product/permissions-shared/read-access';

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
    query: async (q: Sql<unknown>) => {
      if (q.sql.includes('client_config')) {
        configReads += 1;
        return ROWS;
      }
      return [];
    },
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
    query: async () => rowsWithPolicy,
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

test('single-statement reads need the applicable membership rules before authorization completes', async () => {
  const signedIn = { actorId: 'alice', accountId: 'alice', isAnon: false };
  const guest = { actorId: 'guest', accountId: null, isAnon: true };
  let ruleReads = 0;
  const db = attachRequestReadScope({
    query: async (q: Sql<unknown>) => {
      if (q.sql.includes('client_config')) {
        return [
          { id: MEMBERSHIP_RULES_ACTIVE, value: 'true', deleted_at: null },
        ];
      }
      if (q.sql.includes('permissions_rules')) ruleReads += 1;
      return [];
    },
  });
  rememberSignedInAccountSubscriptions(db, signedIn, Promise.resolve([]));
  const config = readAccessConfig(db);
  expect(hasCachedAccess(db, signedIn)).toBe(false);
  await config;
  expect(hasCachedAccess(db, signedIn)).toBe(false);
  await readAccess(db, signedIn, 1000);
  expect(hasCachedAccess(db, signedIn)).toBe(true);
  expect(hasCachedAccess(db, guest)).toBe(false);
  await readAccess(db, guest, 1000);
  expect(hasCachedAccess(db, guest)).toBe(true);
  await readAccess(db, signedIn, 1001);
  expect(ruleReads).toBe(2);
  bumpRequestReadVersion(db, 'access');
  await readAccessConfig(db);
  expect(hasCachedAccess(db, guest)).toBe(false);
});

test('failed configuration reads leave the request free to retry access checks', async () => {
  const guest = { actorId: 'guest', accountId: null, isAnon: true };
  let reads = 0;
  const db = attachRequestReadScope({
    query: async () => {
      reads += 1;
      if (reads === 1) throw new Error('Config read failed');
      return ROWS;
    },
  });
  await expect(readAccessConfig(db)).rejects.toThrow('Config read failed');
  expect(hasCachedAccess(db, guest)).toBe(false);
  await readAccess(db, guest, 1000);
  expect(hasCachedAccess(db, guest)).toBe(true);
  expect(reads).toBe(2);
});

test('hasCachedAccess tracks request-scoped config and signed-in subscription reads', async () => {
  const anon = { actorId: 'guest', accountId: null, isAnon: true };
  const signedIn = { actorId: 'alice', accountId: 'alice', isAnon: false };
  const unscopedDb = { query: async () => ROWS };
  expect(hasCachedAccess(unscopedDb, anon)).toBe(false);

  const sharedOnlyDb = { query: async () => ROWS };
  const scoped = countingDb();
  expect(hasCachedAccess(scoped.db, anon)).toBe(false);
  expect(hasCachedAccess(scoped.db, signedIn)).toBe(false);

  await readAccessConfig(scoped.db);
  expect(hasCachedAccess(scoped.db, anon)).toBe(true);
  expect(hasCachedAccess(scoped.db, signedIn)).toBe(false);

  rememberSignedInAccountSubscriptions(
    scoped.db,
    signedIn,
    Promise.resolve([])
  );
  expect(hasCachedAccess(scoped.db, signedIn)).toBe(true);
  expect(
    hasCachedAccess(scoped.db, {
      actorId: 'bob',
      accountId: 'bob',
      isAnon: false,
    })
  ).toBe(false);

  bumpRequestReadVersion(scoped.db, 'access');
  expect(hasCachedAccess(scoped.db, anon)).toBe(false);
  expect(hasCachedAccess(scoped.db, signedIn)).toBe(false);

  await readAccessConfig(scoped.db);
  expect(hasCachedAccess(scoped.db, signedIn)).toBe(false);

  await requestReadSharing.shareRows(
    scoped.db,
    'access',
    'client_config:all',
    async () => ROWS
  );
  expect(hasCachedAccess(scoped.db, anon)).toBe(true);
  expect(hasCachedAccess(sharedOnlyDb, signedIn)).toBe(false);
});
