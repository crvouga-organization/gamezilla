import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { resolveSubject } from '@platform/policy-shared/resolve';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import { CLIENT_CONFIG_TABLES } from '@product/app-config-shared/tables';
import {
  capabilityKey,
  catalogKeys,
  grantKeyOf,
} from '@product/permissions-shared/capabilities';
import { quotaLimitForActor } from '@product/permissions-shared/decide-for-actor';
import {
  evaluateQuota,
  readQuotaLedgerRows,
  readQuotaUsage,
} from '@product/permissions-shared/evaluate-quota';
import { sqlWindowStartIso } from '@product/permissions-shared/ledger-time';
import {
  begunGamesSql,
  decideMatchedGameAllowance,
  otherPersonHasMatchedGameLeft,
  requireMatchedGameLimitsInMutation,
} from '@product/permissions-shared/matched-game-allowance';
import { requireChargedInMutation } from '@product/permissions-shared/mutation-permission';
import { ACTION, ROLE } from '@product/permissions-shared/permission-catalog';
import {
  buildPermissionPolicy,
  DEFAULT_PERMISSION_POLICY,
  quotaLimitForRole,
} from '@product/permissions-shared/permission-policy';
import {
  readAccess,
  readActiveAccountSubscriptions,
} from '@product/permissions-shared/read-access';
import { PERMISSIONS_TABLES } from '@product/permissions-shared/tables';

const DAY_MS = 86_400_000;
const NOW_MS = Date.parse('2026-09-19T12:00:00.000Z');
const DAY_START_MS = Math.floor(NOW_MS / DAY_MS) * DAY_MS;
const DAY_START_ISO = sqlWindowStartIso(DAY_START_MS);
const YESTERDAY_ISO = new Date(DAY_START_MS - 1_000).toISOString();
const TODAY_ISO = new Date(NOW_MS).toISOString();

const billingSubscriptionsFixture = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    provider: 'text',
    provider_subscription_id: 'text',
    price_key: 'text',
    currency: 'text',
    unit_amount_minor: 'integer',
    price_version: 'text',
    provider_price_id: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    credit_cents: 'integer',
    canceled_at: 'timestamp',
    disputed_at: 'timestamp',
    confirmed_at: 'timestamp',
  },
});

const authUsersFixture = defineTable({
  domain: 'auth',
  name: 'auth_users',
  columns: {
    is_anon: 'boolean',
  },
});

const FREE_MATCHED_GAMES_PER_DAY = 4;
const LIMITED = buildPermissionPolicy({
  usageLimits: {
    matchedGames: { guest: 2, account: FREE_MATCHED_GAMES_PER_DAY },
    ratedPuzzles: { guest: 20, account: null },
  },
});

async function openDb(policy?: typeof LIMITED): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([
      ...PERMISSIONS_TABLES,
      ...CLIENT_CONFIG_TABLES,
      billingSubscriptionsFixture,
      authUsersFixture,
    ])
  );
  if (policy) {
    await db.run(
      sql`INSERT INTO client_config (id, value) VALUES (${ClientConfigKey.permissionPolicy}, ${JSON.stringify(policy)})`
    );
  }
  return db;
}

test('begunGamesSql filters by day only when asked', () => {
  const gamesQuery = begunGamesSql('alice', DAY_START_ISO);
  expect(gamesQuery.sql).toContain('created_at >=');
  expect(gamesQuery.values).toContain(DAY_START_ISO);
  expect(begunGamesSql('alice').sql).not.toContain('created_at >=');
});

test('evaluateQuota pushes window-start filter into SQL and accepts Postgres timestamp text', async () => {
  const db = await openDb(LIMITED);
  try {
    const statements: string[] = [];
    const counted: SqlClient = {
      ...db,
      query: (q) => {
        statements.push(q.sql);
        return db.query(q);
      },
    };
    await db.run(sql`
      INSERT INTO permissions_quota_ledger (
        id, owner_id, quota, amount, idempotency_key, consumed_at, policy_version, created_at, updated_at
      )
      VALUES
        ('old', 'anon-1', ${ACTION.puzzleRatedSolve}, 5, 'k-old', ${YESTERDAY_ISO}, 'v1', ${YESTERDAY_ISO}, ${YESTERDAY_ISO}),
        ('pg-today', 'anon-1', ${ACTION.puzzleRatedSolve}, 1, 'k-today', '2026-09-19 09:00:00.2+00', 'v1', ${TODAY_ISO}, ${TODAY_ISO})
    `);

    const decision = await evaluateQuota(counted, {
      identity: { actorId: 'anon-1', accountId: null, isAnon: true },
      quota: ACTION.puzzleRatedSolve,
      nowMs: NOW_MS,
      clientAtMs: NOW_MS,
      amount: 1,
    });
    expect(decision).toMatchObject({ allowed: true, limit: 20, remaining: 18 });
    const ledgerSql = statements.find((s) =>
      s.includes('FROM permissions_quota_ledger')
    );
    expect(ledgerSql).toContain('consumed_at >=');
    expect(ledgerSql).not.toContain('idempotency_key');
  } finally {
    await db.disconnect();
  }
});

test('matchmaking ignores prior-day starts and never consults the quota ledger', async () => {
  const db = await openDb(LIMITED);
  try {
    await db.run(sql`
      INSERT INTO auth_users (id, is_anon, created_at, updated_at)
      VALUES ('alice', ${false}, ${YESTERDAY_ISO}, ${YESTERDAY_ISO})
    `);
    const statements: string[] = [];
    const counted: SqlClient = {
      ...db,
      query: (q) => {
        statements.push(q.sql);
        return db.query(q);
      },
    };
    const { tx } = wrapMutationDb(counted, {
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(NOW_MS),
      createId: () => 'id-1',
    });
    const yesterdayStarts = Array.from({ length: 20 }, () => YESTERDAY_ISO);
    const allowed = await otherPersonHasMatchedGameLeft(tx, {
      id: 'alice',
      startsSince: async () => yesterdayStarts,
      nowMs: NOW_MS,
    });
    expect(allowed).toBe(true);
    expect(
      await otherPersonHasMatchedGameLeft(tx, {
        id: 'alice',
        startsSince: async () =>
          Array.from({ length: FREE_MATCHED_GAMES_PER_DAY }, () => TODAY_ISO),
        nowMs: NOW_MS,
      })
    ).toBe(false);
    expect(
      statements.some((s) => s.includes('FROM permissions_quota_ledger'))
    ).toBe(false);
  } finally {
    await db.disconnect();
  }
});

test('readAccess respects explicit confirmedAtMs and preserves subscription cache columns', async () => {
  const db = await openDb();
  try {
    await db.run(sql`
      INSERT INTO client_config (id, value, created_at, updated_at, deleted_at)
      VALUES
        ('billing_enabled', 'true', ${YESTERDAY_ISO}, ${YESTERDAY_ISO}, NULL),
        ('billing_grace_period_ms', '3600000', ${YESTERDAY_ISO}, ${YESTERDAY_ISO}, NULL)
    `);
    await db.run(sql`
      INSERT INTO billing_subscriptions (
        id, account_id, provider, provider_subscription_id, price_key,
        currency, unit_amount_minor, price_version, provider_price_id,
        status, current_period_end, cancel_at_period_end, credit_cents,
        canceled_at, disputed_at, confirmed_at, created_at, updated_at, deleted_at
      )
      VALUES (
        'sub-1', 'alice', 'stripe', 'psub-1', 'monthly',
        'USD', 499, 'v2', 'price_123',
        'active', '2030-01-01T00:00:00.000Z', ${false}, 0,
        NULL, NULL, ${TODAY_ISO}, ${TODAY_ISO}, ${TODAY_ISO}, NULL
      )
    `);

    const identity = { actorId: 'alice', accountId: 'alice', isAnon: false };
    const fresh = await readAccess(db, identity, NOW_MS, NOW_MS);
    expect(fresh.facts['entitlement']).toBe('active');

    const staleConfirmedAtMs = NOW_MS - 7_200_000;
    const expiredGrace = await readAccess(
      db,
      identity,
      NOW_MS,
      staleConfirmedAtMs
    );
    expect(expiredGrace.facts['entitlement']).not.toBe('active');

    const scoped = attachRequestReadScope(db);
    const cached = await readActiveAccountSubscriptions(scoped, 'alice');
    expect(cached).toHaveLength(1);
    expect(cached[0]).toMatchObject({
      currency: 'USD',
      unit_amount_minor: 499,
      price_version: 'v2',
      provider_price_id: 'price_123',
      disputed_at: null,
    });
  } finally {
    await db.disconnect();
  }
});

test('capabilities catalog helpers map grants and reject unknown or non-grant keys', () => {
  expect(catalogKeys()).toContain(ACTION.bugReportSubmit);
  expect(capabilityKey('submit a bug report')).toBe(ACTION.bugReportSubmit);
  expect(() => capabilityKey('unknown capability')).toThrow(
    'not a declared capability'
  );
  expect(grantKeyOf('subscribe')).toBe('billing:subscribe');
  expect(() => grantKeyOf('submit a bug report')).toThrow(
    'not decided by a grant'
  );
  expect(() => grantKeyOf('host another open space')).toThrow(
    'not decided by a grant'
  );
});

test('quotaLimitForRole reads configured and unlimited role quotas', () => {
  expect(quotaLimitForRole(ROLE.guest, ACTION.bugReportSubmit)).toBe(20);
  expect(quotaLimitForRole(ROLE.account, ACTION.bugReportSubmit)).toBe(100);
  expect(quotaLimitForRole(ROLE.admin, ACTION.bugReportSubmit)).toBeNull();
  expect(quotaLimitForRole(ROLE.baseline, ACTION.bugReportSubmit)).toBeNull();
});

test('quotaLimitForActor reads live policy quotas and falls back to default policy', async () => {
  const db = await openDb();
  try {
    const guest = { actorId: 'anon-1', accountId: null, isAnon: true };
    const free = { actorId: 'alice', accountId: 'alice', isAnon: false };
    const query = {
      quota: ACTION.bugReportSubmit,
      nowMs: NOW_MS,
      clientAtMs: NOW_MS,
    };
    expect(await quotaLimitForActor(db, { ...query, identity: guest })).toBe(
      20
    );
    expect(await quotaLimitForActor(db, { ...query, identity: free })).toBe(
      100
    );

    const guestRole = DEFAULT_PERMISSION_POLICY.roles[ROLE.guest];
    if (guestRole === undefined) throw new Error('missing guest role');
    const { [ACTION.bugReportSubmit]: _omitted, ...remainingQuotas } =
      guestRole.quotas ?? {};
    const customPolicy = {
      ...DEFAULT_PERMISSION_POLICY,
      version: 'v-custom',
      roles: {
        ...DEFAULT_PERMISSION_POLICY.roles,
        [ROLE.guest]: { ...guestRole, quotas: remainingQuotas },
      },
    };
    await db.run(sql`
      INSERT INTO client_config (id, value, created_at, updated_at, deleted_at)
      VALUES (
        ${ClientConfigKey.permissionPolicy},
        ${JSON.stringify(customPolicy)},
        ${YESTERDAY_ISO},
        ${YESTERDAY_ISO},
        NULL
      )
    `);
    expect(await quotaLimitForActor(db, { ...query, identity: guest })).toBe(
      20
    );
  } finally {
    await db.disconnect();
  }
});

test('decideMatchedGameAllowance handles invalid counts and unlimited play', () => {
  const freeSubject = resolveSubject(DEFAULT_PERMISSION_POLICY, {
    auth: 'verified',
    entitlement: 'none',
  });
  const invalidAmount = decideMatchedGameAllowance(LIMITED, freeSubject, {
    startedAt: [TODAY_ISO],
    nowMs: NOW_MS,
    amount: -1,
  });
  expect(invalidAmount.allowed).toBe(false);

  const unlimited = decideMatchedGameAllowance(
    DEFAULT_PERMISSION_POLICY,
    freeSubject,
    {
      startedAt: [TODAY_ISO],
      nowMs: NOW_MS,
    }
  );
  expect(unlimited.allowed).toBe(true);
});

test('historical ledger entries cannot extend a matched-game allowance', async () => {
  const db = await openDb(LIMITED);
  try {
    await db.run(sql`
      INSERT INTO permissions_quota_ledger (
        id, owner_id, quota, idempotency_key, amount, consumed_at,
        policy_version, created_at, updated_at, deleted_at
      ) VALUES (
        'rew-1', 'alice', 'game.matched.reward', 'rew-key-1', 3, ${TODAY_ISO},
        'v1', ${TODAY_ISO}, ${TODAY_ISO}, NULL
      )
    `);
    const env = {
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(NOW_MS),
      createId: () => 'id-1',
    };
    const { tx } = wrapMutationDb(db, env);
    const atLimit = Array.from(
      { length: FREE_MATCHED_GAMES_PER_DAY },
      () => TODAY_ISO
    );
    const check = (starts: string[]) =>
      otherPersonHasMatchedGameLeft(tx, {
        id: 'alice',
        startsSince: async () => starts,
        nowMs: NOW_MS,
      });
    expect(await check(atLimit.slice(1))).toBe(true);
    expect(await check(atLimit)).toBe(false);
    await expect(
      requireMatchedGameLimitsInMutation({ tx, env }, async () => ({
        unfinished: 0,
        startedAt: atLimit,
      }))
    ).rejects.toThrow('Quota');
  } finally {
    await db.disconnect();
  }
});

test('an empty key prefix cannot prove that a guest was charged', async () => {
  const db = await openDb(LIMITED);
  try {
    const anonEnv = {
      actorId: 'anon-empty-prefix',
      deviceId: 'dev-2',
      accountId: null,
      isAnon: true,
      now: () => new Date(NOW_MS),
      createId: () => 'id-2',
    };
    const anonTx = wrapMutationDb(db, anonEnv).tx;
    await expect(
      requireChargedInMutation(
        { tx: anonTx, env: anonEnv },
        { quota: ACTION.puzzleRatedSolve, keyPrefix: '' }
      )
    ).rejects.toThrow('was not charged');
  } finally {
    await db.disconnect();
  }
});

test('requireMatchedGameLimitsInMutation refuses too many games, unfinished or begun today', async () => {
  const db = await openDb(LIMITED);
  try {
    const env = {
      actorId: 'alice',
      deviceId: 'dev-1',
      accountId: 'alice',
      isAnon: false,
      now: () => new Date(NOW_MS),
      createId: () => 'id-3',
    };
    const { tx } = wrapMutationDb(db, env);
    await expect(
      requireMatchedGameLimitsInMutation({ tx, env }, async () => ({
        unfinished: 0,
        startedAt: [],
      }))
    ).resolves.toBeUndefined();
    await expect(
      requireMatchedGameLimitsInMutation({ tx, env }, async () => ({
        unfinished: 999,
        startedAt: [],
      }))
    ).rejects.toThrow('Limit reached');
    const full = Array.from(
      { length: FREE_MATCHED_GAMES_PER_DAY },
      () => TODAY_ISO
    );
    await expect(
      requireMatchedGameLimitsInMutation({ tx, env }, async (sinceMs) => {
        expect(new Date(sinceMs).toISOString()).toBe(
          DAY_START_ISO.replace(' ', 'T')
        );
        return { unfinished: 0, startedAt: full };
      })
    ).rejects.toThrow('denied');
  } finally {
    await db.disconnect();
  }
});

test('a prefetched day cannot hide prior charges from offline or longer-window checks', async () => {
  const db = await openDb(LIMITED);
  try {
    const scoped = attachRequestReadScope(db);
    const actor = { ownerId: 'anon-1', quota: ACTION.puzzleRatedSolve };
    await db.run(sql`
      INSERT INTO permissions_quota_ledger
        (id, owner_id, quota, amount, idempotency_key, consumed_at, policy_version, created_at, updated_at)
      VALUES ('old', 'anon-1', ${actor.quota}, 20, 'k-old', ${YESTERDAY_ISO}, 'v1', ${YESTERDAY_ISO}, ${YESTERDAY_ISO})`);
    expect(
      await readQuotaLedgerRows(scoped, {
        ...actor,
        windowStartIso: DAY_START_ISO,
      })
    ).toEqual([]);
    expect(await readQuotaUsage(scoped, actor)).toHaveLength(1);
    expect(await readQuotaLedgerRows(scoped, actor)).toMatchObject([
      { idempotency_key: 'k-old' },
    ]);
    const decision = await evaluateQuota(scoped, {
      identity: { actorId: actor.ownerId, accountId: null, isAnon: true },
      quota: actor.quota,
      nowMs: NOW_MS,
      clientAtMs: DAY_START_MS - 1000,
      chargedAtMs: DAY_START_MS - 1000,
      amount: 1,
    });
    expect(decision.allowed).toBe(false);
    expect(
      await readQuotaLedgerRows(scoped, {
        ...actor,
        windowStartIso: DAY_START_ISO,
      })
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});
