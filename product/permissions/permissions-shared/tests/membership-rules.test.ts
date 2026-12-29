import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import type { MutationArgs } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { accountAccessIdentity } from '@product/permissions-shared/access-facts';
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
  LIMIT,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import {
  permissionRulesQuery,
  readMembershipRules,
} from '@product/permissions-shared/permission-rules-query';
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
  return { db, env, publish, hosting };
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
  const { db, env, publish } = await rulesWorld();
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
        {
          db: { query: (q) => db.query(sql<Record<string, unknown>>`${q}`) },
          env: { ...env, ...identity },
        },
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

test('pausing sales keeps management and existing paid benefits available', async () => {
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
    expect((await hosting(env, 20)).allowed).toBe(true);
  } finally {
    await db.disconnect();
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
