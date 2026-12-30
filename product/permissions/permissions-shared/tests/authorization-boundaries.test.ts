import { expect, test } from 'bun:test';
import { retypeSql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import { requireMatchedGameAllowanceInMutation } from '@product/permissions-shared/matched-game-allowance';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import { decidePrivacyExportOwner } from '@product/permissions-shared/privacy-permission';
import {
  decideInQuery,
  queryRequires,
} from '@product/permissions-shared/query-permission';
import {
  matchRoomAdmits,
  spaceRoomAdmits,
} from '@product/permissions-shared/space-roles';
import {
  refusal,
  replaceSnapshotPolicy,
  snapshotPolicy,
  snapshotWorld,
} from './mutation-snapshot-fixture';

test('export ownership requires the authenticated owner and an existing grant', () => {
  for (const allowed of [true, false]) {
    const grant = { allowed, policyVersion: 'fixture' };
    for (const empty of ['', ' ', '\t'])
      expect(decidePrivacyExportOwner(grant, empty, empty).allowed).toBe(false);
    expect(decidePrivacyExportOwner(grant, 'owner', 'owner')).toEqual(grant);
    expect(decidePrivacyExportOwner(grant, 'other', 'owner')).toEqual({
      ...grant,
      allowed: false,
      reason: 'restricted',
    });
  }
});

test('private mutations enforce server proof age, policy restrictions and declarations', async () => {
  const now = CASE_NOW_MS;
  const { db, env } = await snapshotWorld({
    person: 'account without a subscription',
    payments: true,
    atMs: now,
    policy: snapshotPolicy([PERMISSION.profileEdit]),
  });
  const check = (name: string, age: number) =>
    refusal(() =>
      authorizeAppMutation({
        name,
        args: {},
        tx: db,
        env: { ...env, authenticatedAtMs: now - age },
        serverNow: () => new Date(now),
      })
    );
  try {
    for (const name of ['undeclaredOperation', 'toString', 'constructor'])
      expect(await check(name, 0)).toMatchObject({
        code: 'undeclared_action',
      });
    expect(await check('patchAvatar', 0)).toMatchObject({ code: 'restricted' });
    for (const name of [
      'requestPersonalDataExport',
      'confirmAccountDeletion',
    ]) {
      expect(await check(name, 599_999)).toBeNull();
      for (const age of [-1, 600_000, 600_001, Number.NaN]) {
        expect(await check(name, age)).toMatchObject({
          code: 'requires_recent_proof',
        });
      }
    }
  } finally {
    await db.disconnect();
  }
});

test('query authorization observes a policy change while preserving the caller scope', async () => {
  const key = PERMISSION.profileEdit;
  const { db, env } = await snapshotWorld({
    person: 'account without a subscription',
    payments: true,
    atMs: CASE_NOW_MS,
    policy: snapshotPolicy([]),
  });
  try {
    const ctx: QueryCtx = {
      db: {
        query: (query) => db.query(retypeSql<Record<string, unknown>>(query)),
      },
      env,
    };
    const canEdit = queryRequires(key);
    const canStart = async (creator: string) =>
      (
        await decideInQuery(ctx, PERMISSION.gameSessionStart, {
          gameSessionCreatorId: creator,
          spacePresence: 'host',
        })
      ).allowed;
    expect(await canStart(env.actorId)).toBe(true);
    expect(await canStart('another-creator')).toBe(false);
    expect(await canEdit(ctx)).toBe(true);
    await replaceSnapshotPolicy(db, snapshotPolicy([key]));
    expect(await canEdit(ctx)).toBe(false);
    expect(await canStart(env.actorId)).toBe(true);
    expect(await canStart('another-creator')).toBe(false);
    expect(
      await decideInQuery(ctx, key, { spacePresence: 'host' })
    ).toMatchObject({ allowed: false, reason: 'restricted' });
  } finally {
    await db.disconnect();
  }
});

test('space and match admission require the grant for the requested room', () => {
  for (const [grants, space, match] of [
    [[], false, false],
    [[PERMISSION.spacesJoin], true, false],
    [[PERMISSION.spacesParticipate], true, false],
    [[PERMISSION.gameMultiplayerWatch], false, true],
    [[PERMISSION.gameMultiplayerWatch, PERMISSION.spacesJoin], true, true],
    [[PERMISSION.profileEdit], false, false],
  ] as const) {
    expect(spaceRoomAdmits(grants)).toBe(space);
    expect(matchRoomAdmits(grants)).toBe(match);
  }
});

test('matched-game quota resets at the server day boundary even when the guest clock is ahead', async () => {
  const { db, env } = await snapshotWorld({
    person: 'guest',
    payments: true,
    atMs: CASE_NOW_MS,
    policy: buildPermissionPolicy({
      usageLimits: { matchedGames: { guest: 10, account: null } },
    }),
  });
  const day = 86_400_000;
  const midnight = Math.floor(CASE_NOW_MS / day) * day;
  const full = Array.from({ length: 10 }, () =>
    new Date(midnight).toISOString()
  );
  const ctx = { tx: db, env: { ...env, now: () => new Date(midnight + day) } };
  try {
    expect(
      await refusal(() =>
        requireMatchedGameAllowanceInMutation(ctx, async () => full)
      )
    ).toMatchObject({ code: 'quota_exhausted' });
    expect(
      await refusal(() =>
        requireMatchedGameAllowanceInMutation(ctx, async () => full.slice(1))
      )
    ).toBeNull();
    expect(
      await refusal(() =>
        requireMatchedGameAllowanceInMutation(ctx, async () => [
          ...full.slice(1),
          new Date(midnight - 1).toISOString(),
        ])
      )
    ).toBeNull();
  } finally {
    await db.disconnect();
  }
});
