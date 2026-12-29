import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import type { MutationArgs } from '@platform/sync-engine-shared/mutations-types';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { accountAccessIdentity } from '@product/permissions-shared/access-facts';
import { PERMISSIONS_PRIVACY } from '@product/permissions-shared/account-privacy';
import {
  decideForActor,
  decideLimitForActor,
} from '@product/permissions-shared/decide-for-actor';
import {
  membershipRulesSchema,
  publishMembershipRules,
} from '@product/permissions-shared/manage-membership-rules';
import { effectiveMembershipPolicy } from '@product/permissions-shared/membership-rules';
import {
  CASE_NOW_MS,
  identityFor,
  type Person,
} from '@product/permissions-shared/people';
import {
  ACTION,
  LIMIT,
  PERMISSION,
  ROLE,
} from '@product/permissions-shared/permission-catalog';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import {
  permissionRulesQuery,
  readMembershipRules,
} from '@product/permissions-shared/permission-rules-query';
import {
  PERMISSIONS_TOPIC_MAP,
  permissionQuotaLedgerQuery,
} from '@product/permissions-shared/queries';
import { snapshotWorld } from './mutation-snapshot-fixture';

const nowMs = CASE_NOW_MS;
const actor = identityFor('free account').actorId;
const policy = buildPermissionPolicy({ adminAccountIds: [actor] });
const alice = accountAccessIdentity('alice');
const bob = accountAccessIdentity('bob');

async function rulesWorld(person: Person = 'free account') {
  const { db, env } = await snapshotWorld({
    person,
    payments: true,
    atMs: nowMs,
    policy,
  });
  const publish = (
    accountId: string | null,
    expectedRevision: number,
    change: MutationArgs<typeof publishMembershipRules>['change']
  ) => {
    const { tx } = wrapMutationDb(db, env);
    return publishMembershipRules.run(
      { tx, env },
      { accountId, expectedRevision, change, reason: 'Trial settings' }
    );
  };
  const hosting = (
    identity: ReturnType<typeof identityFor>,
    used: number,
    atMs = nowMs
  ) =>
    decideLimitForActor(db, {
      identity,
      limit: LIMIT.hostedSpaces,
      used,
      nowMs: atMs,
      clientAtMs: nowMs,
    });
  const sync: QueryCtx = {
    db: { query: (q) => db.query(sql<Record<string, unknown>>`${q}`) },
    env,
  };
  return { db, env, publish, hosting, sync };
}

test('private grants replace public caps only for the intended account until expiry, including queued writes', async () => {
  const { db, publish, hosting } = await rulesWorld();
  try {
    const expiresAtMs = nowMs + 10;
    await publish(null, 0, { rules: { [LIMIT.hostedSpaces]: { value: 2 } } });
    await publish('alice', 0, {
      rules: {
        [LIMIT.hostedSpaces]: { value: 5, expiresAtMs },
        [PERMISSION.spacesApplyTheme]: { value: true, expiresAtMs },
      },
    });
    expect((await hosting(alice, 4)).allowed).toBe(true);
    expect((await hosting(alice, 5)).allowed).toBe(false);
    expect((await hosting(bob, 2)).allowed).toBe(false);
    expect((await hosting(alice, 2, expiresAtMs)).allowed).toBe(false);
    const check = {
      identity: alice,
      nowMs,
      clientAtMs: nowMs,
      key: PERMISSION.spacesApplyTheme,
      scope: { spacePresence: 'host', spaceInControl: true },
    } as const;
    expect((await decideForActor(db, check)).allowed).toBe(true);
    expect(
      (
        await decideForActor(db, {
          ...check,
          scope: { spacePresence: 'guest' },
        })
      ).allowed
    ).toBe(false);
    expect(
      (
        await decideForActor(db, {
          ...check,
          scope: { spacePresence: 'host', spaceInControl: false },
        })
      ).allowed
    ).toBe(false);
    expect(
      (await decideForActor(db, { ...check, nowMs: expiresAtMs })).allowed
    ).toBe(false);
    expect(
      (
        await decideForActor(db, {
          ...check,
          key: PERMISSION.profileShowMembershipBadge,
        })
      ).allowed
    ).toBe(false);
  } finally {
    await db.disconnect();
  }
});

test('sync only exposes global rules and the current account’s own settings', async () => {
  const { db, sync, publish } = await rulesWorld();
  try {
    const expiresAtMs = nowMs + 10;
    await publish(null, 0, { rules: { [LIMIT.hostedSpaces]: { value: 2 } } });
    await publish('alice', 0, {
      rules: { [PERMISSION.profileApplyTheme]: { value: true, expiresAtMs } },
    });
    const rows = await readMembershipRules(db, 'alice');
    expect(effectiveMembershipPolicy(policy, rows, 'alice', nowMs).next).toBe(
      expiresAtMs
    );
    expect(
      effectiveMembershipPolicy(policy, rows, 'bob', nowMs).next
    ).toBeNull();
    for (const identity of [bob, identityFor('guest'), alice]) {
      const result = await permissionRulesQuery.run(
        { ...sync, env: { ...sync.env, ...identity } },
        {}
      );
      const visible = result['permissions_rules'] ?? [];
      expect(visible.map((row) => row['owner_id'])).toEqual(
        identity === alice ? ['alice', null] : [null]
      );
      expect(visible[0]).not.toHaveProperty('reason');
    }
  } finally {
    await db.disconnect();
  }
});

test('stale writes are rejected and rollback preserves revision history', async () => {
  const { db, publish, hosting } = await rulesWorld();
  try {
    await publish(null, 0, { rules: { [LIMIT.hostedSpaces]: { value: 4 } } });
    await expect(publish(null, 0, { rules: {} })).rejects.toThrow('changed');
    await publish(null, 1, { rules: { [LIMIT.hostedSpaces]: { value: 1 } } });
    expect((await hosting(alice, 1)).allowed).toBe(false);
    await expect(publish(null, 1, { rules: {} })).rejects.toThrow('changed');
    await expect(publish(null, 2, { restoreRevision: 99 })).rejects.toThrow(
      'Unknown'
    );
    await publish(null, 2, { restoreRevision: 1 });
    expect((await hosting(alice, 3)).allowed).toBe(true);
    expect((await hosting(alice, 4)).allowed).toBe(false);
    await publish(null, 3, { restoreRevision: 0 });
    expect((await hosting(alice, 4)).allowed).toBe(true);
    expect(
      await db.query(
        sql<{
          revision: number;
        }>`SELECT revision FROM permissions_rule_changes ORDER BY revision`
      )
    ).toEqual([1, 2, 3, 4].map((revision) => ({ revision })));
  } finally {
    await db.disconnect();
  }
});

test('pausing sales preserves management and cosmetics while hosting limits still apply', async () => {
  const { db, publish, hosting, env } = await rulesWorld('Plus member');
  try {
    await publish(null, 0, {
      rules: {
        [PERMISSION.billingSubscribe]: { value: false },
        [PERMISSION.profileApplyTheme]: { value: false },
        [LIMIT.hostedSpaces]: { value: 0 },
      },
    });
    const check = { identity: env, nowMs, clientAtMs: nowMs };
    expect(
      (await decideForActor(db, { ...check, key: PERMISSION.billingSubscribe }))
        .allowed
    ).toBe(false);
    expect(
      (await decideForActor(db, { ...check, key: PERMISSION.billingManage }))
        .allowed
    ).toBe(true);
    expect(
      (
        await decideForActor(db, {
          ...check,
          key: PERMISSION.profileApplyTheme,
        })
      ).allowed
    ).toBe(true);
    expect(await hosting(env, 0)).toMatchObject({ allowed: false, limit: 0 });
  } finally {
    await db.disconnect();
  }
});

test('gameplay rules apply equally with and without membership, including private exceptions and expiry', () => {
  const daily = [
    ACTION.puzzlePlayStart,
    ACTION.puzzleRatedSolve,
    ACTION.puzzleHintUse,
    ACTION.matchedGameStart,
    ACTION.onlineGameStart,
  ];
  const keys = [...daily, LIMIT.hostedSpaces];
  const expiresAtMs = nowMs + 1000;
  const rows = [
    {
      id: 'global',
      revision: 1,
      settings: Object.fromEntries(keys.map((key) => [key, { value: 0 }])),
    },
    {
      id: 'account/alice',
      owner_id: 'alice',
      revision: 1,
      settings: Object.fromEntries(
        keys.map((key) => [key, { value: 3, expiresAtMs }])
      ),
    },
  ];
  for (const [id, at, expected] of [
    ['bob', nowMs, 0],
    ['alice', nowMs, 3],
    ['alice', expiresAtMs, 0],
  ] as const) {
    const { roles } = effectiveMembershipPolicy(policy, rows, id, at).policy;
    for (const account of [ROLE.planFree, ROLE.planPaid]) {
      expect(roles[account]?.limits?.[LIMIT.hostedSpaces]).toBe(expected);
      for (const key of daily)
        expect(roles[account]?.quotas?.[key]?.limit).toBe(expected);
    }
  }
});

test('only an administrator can publish and safety permissions are outside the settings schema', async () => {
  const { db, publish } = await rulesWorld('guest');
  try {
    await expect(publish(null, 0, { rules: {} })).rejects.toThrow();
    expect(await readMembershipRules(db, null)).toEqual([]);
    for (const invalid of [
      { [PERMISSION.adminAccess]: { value: true } },
      { [LIMIT.hostedSpaces]: { value: -1 } },
      { [PERMISSION.profileApplyTheme]: { value: 'true' } },
    ]) {
      expect(membershipRulesSchema.safeParse(invalid).success).toBe(false);
    }
  } finally {
    await db.disconnect();
  }
});

test('local replay and synthetic administrators cannot publish membership rules', async () => {
  const { db, env } = await rulesWorld();
  try {
    const args = {
      accountId: null,
      expectedRevision: 0,
      change: { rules: { [LIMIT.hostedSpaces]: { value: 3 } } },
      reason: 'Test hosting changes',
    };
    const { serverNow: _serverClock, ...local } = env;
    const { tx } = wrapMutationDb(db, local);
    await publishMembershipRules.run({ tx, env: local }, args);
    expect(await readMembershipRules(db, null)).toEqual([]);
    const synthetic = { ...env, synthetic: true };
    await expect(
      publishMembershipRules.run(
        { tx: wrapMutationDb(db, synthetic).tx, env: synthetic },
        args
      )
    ).rejects.toThrow('Administrator account required');
    expect(await readMembershipRules(db, null)).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('withdrawal removes personal rules and erasure scrubs the audit trail without removing other accounts’ rules', async () => {
  const { db, env, publish, sync } = await rulesWorld();
  try {
    await publish(actor, 0, { rules: { [LIMIT.hostedSpaces]: { value: 3 } } });
    await publish('bob', 0, { rules: { [LIMIT.hostedSpaces]: { value: 5 } } });
    const { tx } = wrapMutationDb(db, env);
    const ctx = { tx, env };
    await db.run(sql`
      INSERT INTO permissions_quota_ledger (id, owner_id, quota, amount, idempotency_key)
      VALUES ('hint', ${actor}, ${ACTION.puzzleHintUse}, 1, 'hint-key')
    `);
    expect(await PERMISSIONS_PRIVACY.snapshot(ctx)).toEqual([
      { quota: ACTION.puzzleHintUse, amount: 1, consumed_at: null },
    ]);
    await PERMISSIONS_PRIVACY.withdraw(ctx);
    expect(await readMembershipRules(db, actor)).toEqual([]);
    const rules = await permissionRulesQuery.run(sync, {});
    expect(rules['permissions_rules']).toMatchObject([
      { owner_id: actor, deleted_at: expect.any(String) },
    ]);
    const ledger = await permissionQuotaLedgerQuery.run(sync, {});
    expect(ledger['permissions_quota_ledger']).toMatchObject([
      { id: 'hint', deleted_at: expect.any(String) },
    ]);
    expect(
      PERMISSIONS_TOPIC_MAP.permissions_quota_ledger.topics({}, env)
    ).toEqual([`user:${actor}`]);
    await PERMISSIONS_PRIVACY.erase(ctx);
    expect(await PERMISSIONS_PRIVACY.snapshot(ctx)).toEqual([]);
    expect(
      await db.query(sql<Record<string, unknown>>`
      SELECT owner_id, rule_id, settings, changed_by, reason
      FROM permissions_rule_changes WHERE deleted_at IS NOT NULL
    `)
    ).toEqual([
      {
        owner_id: null,
        rule_id: null,
        settings: null,
        changed_by: null,
        reason: null,
      },
    ]);
    expect(
      await db.query(sql<Record<string, unknown>>`
      SELECT owner_id, changed_by, reason FROM permissions_rule_changes WHERE deleted_at IS NULL
    `)
    ).toEqual([{ owner_id: 'bob', changed_by: null, reason: null }]);
    expect(await readMembershipRules(db, 'bob')).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});

test('a daily override expires back to the shared limit and ignores malformed stored revisions', async () => {
  const key = ACTION.puzzleHintUse;
  const rows = await readMembershipRules(
    {
      query: async () => [
        {
          id: 'invalid',
          revision: 0,
          owner_id: 'alice',
          settings: { [key]: { value: 99 } },
        },
        { id: 'global', revision: 1, settings: { [key]: { value: 2 } } },
        {
          id: 'private',
          revision: 2,
          owner_id: 'alice',
          settings: { [key]: { value: 5, expiresAtMs: nowMs + 10 } },
        },
      ],
    },
    'alice'
  );
  expect(rows.map((row) => row.id)).toEqual(['global', 'private']);
  const quota = (at: number) =>
    effectiveMembershipPolicy(policy, rows, 'alice', at).policy.roles[
      ROLE.planFree
    ]?.quotas?.[key];
  expect(quota(nowMs)).toEqual({
    limit: 5,
    window: 'day',
    resetBoundary: 'utcMidnight',
  });
  expect(quota(nowMs + 10)?.limit).toBe(2);
  const invalid = [{ id: 'global', revision: 1, settings: '{' }];
  expect(
    effectiveMembershipPolicy(policy, invalid, 'alice', nowMs).policy
  ).toBe(policy);
});
