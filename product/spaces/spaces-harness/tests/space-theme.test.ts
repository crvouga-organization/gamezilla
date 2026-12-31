import { expect, test } from 'bun:test';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { retypeSql, type Sql } from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { isComputedResult } from '@platform/sync-engine-shared/result-query';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { ruleOwnerKey } from '@product/permissions-shared/access-rules';
import type { AppearanceTheme } from '@product/permissions-shared/appearance-themes';
import { CASE_NOW_MS, DMN_INPUT } from '@product/permissions-shared/people';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  mutationEnvFor,
  openConformanceDb,
  seedAccess,
} from '@product/permissions-shared/world';
import { SPACE_TABLES } from '@product/space-server-harness/space-tables';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import { serverSpaceByLink } from '@product/spaces-server/prefetch-space-memberships';
import { spaceThemeRunner } from '@product/spaces-server/space-theme-runner';
import { joinSpaceMutation } from '@product/spaces-shared/join-space-mutation';
import { mySpaces } from '@product/spaces-shared/my-spaces-query';
import { spaceByLink } from '@product/spaces-shared/space-queries';
import { setSpaceThemeMutation } from '@product/spaces-shared/space-settings-mutations';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';

const spaceId = 'friday';
const phone = { clientId: 'phone', token: 'current' };
const alice = mutationEnvFor('subscriber', CASE_NOW_MS);
const bob = {
  ...alice,
  actorId: 'bob',
  accountId: 'bob',
  deviceId: 'bob-phone',
};
const visitor = {
  ...mutationEnvFor('guest', CASE_NOW_MS),
  deviceId: 'visitor-phone',
};
const rooms: RoomServicePort = {
  async read(topic) {
    expect(topic).toBe(`space:${spaceId}`);
    return SpaceDeviceControlAttr.controls({
      [alice.actorId]: phone,
      [bob.actorId]: phone,
    });
  },
  send: async () => ({ ok: true, state: {} }),
  hasAuthority: async () => true,
  setAvailability: async () => {},
  disconnect: async () => {},
  sendAndDisconnect: async () => ({ ok: true, state: {} }),
  eraseIdentity: async () => {},
};

function context(db: SqlClient, actor: MutationEnv, roomService = rooms) {
  const env = { ...actor, rooms: roomService };
  return { tx: wrapMutationDb(db, env).tx, env };
}

async function world() {
  const db = await openConformanceDb(SPACE_TABLES);
  await seedAccess(db, {
    input: { [DMN_INPUT.who]: 'subscriber' },
    nowMs: CASE_NOW_MS,
  });
  await startSpaceMutation.run(context(db, alice), { spaceId });
  await joinSpaceMutation.run(context(db, bob), { spaceId });
  const apply = (
    actor: MutationEnv,
    theme: AppearanceTheme,
    spaceControl = phone
  ) =>
    setSpaceThemeMutation.run(context(db, actor), {
      spaceId,
      theme,
      spaceControl,
    });
  const seenBy = async (env: MutationEnv) => {
    const result = await spaceThemeRunner.run(
      {
        db: {
          query: (q: Sql<unknown>) =>
            db.query(retypeSql<Record<string, unknown>>(q)),
        },
        env,
      },
      { spaceId }
    );
    return isComputedResult(result) ? result.value : result;
  };
  return { db, apply, seenBy };
}

test('only participants get a hint to check the effective theme, never the saved choice', async () => {
  const { db, apply } = await world();
  async function hint(env: MutationEnv) {
    const ctx = {
      db: {
        query: (q: Sql<unknown>) =>
          db.query(retypeSql<Record<string, unknown>>(q)),
      },
      env,
    };
    const linked = await spaceByLink.run(ctx, { spaceId });
    const server = await serverSpaceByLink.run(ctx, { spaceId });
    const listed = await mySpaces.run(ctx, {});
    const rows = [linked, server];
    if (env.actorId === visitor.actorId) expect(listed['spaces']).toEqual([]);
    else rows.push(listed);
    const host = linked['spaces']?.[0]?.['theme_host_id'];
    for (const result of rows) {
      expect(result['spaces']).toHaveLength(1);
      const row = result['spaces']?.[0];
      expect(row).not.toHaveProperty('theme');
      expect(row?.['theme_host_id']).toBe(host);
    }
    return host;
  }

  expect(await hint(alice)).toBeNull();
  await apply(alice, 'aurora');
  expect(await hint(alice)).toBe(alice.accountId);
  expect(await hint(bob)).toBe(alice.accountId);
  expect(await hint(visitor)).toBeNull();
  await apply(alice, 'default');
  expect(await hint(bob)).toBeNull();
  await apply(alice, 'aurora');
  await db.run(sql`UPDATE spaces_users SET joined = ${false}
    WHERE space_id = ${spaceId} AND user_id = ${bob.actorId}`);
  expect(await hint(bob)).toBeNull();
  expect(await hint(alice)).toBe(alice.accountId);
});

test('the host publishes just the effective theme to participants, including guests', async () => {
  const { db, apply, seenBy } = await world();
  expect(await seenBy(bob)).toEqual({ theme: 'default' });
  await apply(alice, 'twilight');
  expect(await seenBy(alice)).toEqual({ theme: 'twilight' });
  expect(await seenBy(bob)).toEqual({ theme: 'twilight' });
  expect(await seenBy(visitor)).toEqual({ theme: 'default' });
  await joinSpaceMutation.run(context(db, visitor), { spaceId });
  expect(await seenBy(visitor)).toEqual({ theme: 'twilight' });
  await db.run(
    sql`UPDATE spaces_users SET joined = ${false} WHERE user_id = ${bob.actorId}`
  );
  expect(await seenBy(bob)).toEqual({ theme: 'default' });
});

test('direct and stale writes cannot change or clear a space without control', async () => {
  const { db, apply, seenBy } = await world();
  await apply(alice, 'aurora');
  for (const theme of ['default', 'twilight'] as const) {
    await expect(apply(bob, theme)).rejects.toThrow('cannot change');
    await expect(
      apply(alice, theme, { ...phone, token: 'old' })
    ).rejects.toThrow('cannot change');
    await expect(
      apply(alice, theme, { ...phone, clientId: 'tablet' })
    ).rejects.toThrow('cannot change');
    await expect(
      setSpaceThemeMutation.run(context(db, alice), { spaceId, theme })
    ).rejects.toThrow('cannot change');
  }
  expect(await seenBy(bob)).toEqual({ theme: 'aurora' });
  await db.run(
    sql`UPDATE spaces SET stopped_at = ${alice.now().toISOString()}`
  );
  await expect(apply(alice, 'twilight')).rejects.toThrow('cannot change');
  expect(await seenBy(alice)).toEqual({ theme: 'default' });
});

test('an uninitialized room provides no authority to change a space theme', async () => {
  const { db, seenBy } = await world();
  const freshRoom = { ...rooms, read: async () => ({}) };
  await expect(
    setSpaceThemeMutation.run(context(db, alice, freshRoom), {
      spaceId,
      theme: 'aurora',
    })
  ).rejects.toThrow('cannot change');
  expect(await seenBy(bob)).toEqual({ theme: 'default' });
});

test('the host can reset after expiry, but queued exclusive themes are checked again', async () => {
  const { db, apply, seenBy } = await world();
  await apply(alice, 'twilight');
  await db.run(
    sql`UPDATE billing_subscriptions SET cancel_at_period_end = ${true}`
  );
  expect(await seenBy(bob)).toEqual({ theme: 'twilight' });
  await db.run(sql`UPDATE billing_subscriptions SET status = 'ended'`);
  const later = () => new Date(CASE_NOW_MS + 90 * 86_400_000);
  expect(await seenBy({ ...bob, now: later })).toEqual({ theme: 'default' });
  const queued = { ...alice, serverNow: later };
  await expect(apply(queued, 'aurora')).rejects.toThrow('cannot change');
  expect(await seenBy(bob)).toEqual({ theme: 'twilight' });
  await apply(queued, 'default');
  expect(await seenBy(bob)).toEqual({ theme: 'default' });
});

test('a new host with theme access must choose their own theme', async () => {
  const { db, apply, seenBy } = await world();
  await apply(alice, 'aurora');
  await db.run(
    sql`UPDATE billing_subscriptions SET account_id = ${bob.actorId}`
  );
  await expect(apply(bob, 'twilight')).rejects.toThrow('cannot change');
  expect(await seenBy(bob)).toEqual({ theme: 'default' });
  await db.run(
    sql`UPDATE spaces SET host_id = ${bob.deviceId}, host_member_id = ${bob.actorId}, host_account_id = ${bob.accountId}`
  );
  expect(await seenBy(bob)).toEqual({ theme: 'default' });
  await expect(apply(alice, 'default')).rejects.toThrow('cannot change');
  await apply(bob, 'twilight');
  expect(await seenBy(alice)).toEqual({ theme: 'twilight' });
});

test('only known presets cross the write and read boundaries', async () => {
  const { db, apply, seenBy } = await world();
  const invalid = await setSpaceThemeMutation.args['~standard'].validate({
    spaceId,
    theme: 'custom',
  });
  expect(invalid.issues).toBeDefined();
  await apply(alice, 'twilight');
  await db.run(sql`UPDATE spaces SET theme = ${'custom'}`);
  expect(await seenBy(bob)).toEqual({ theme: 'default' });
});

test('a private theme grant works without a purchase until the exact expiry and protects the saved choice', async () => {
  const { db, apply, seenBy } = await world();
  const now = alice.now().toISOString();
  const expiresAtMs = CASE_NOW_MS + 60_000;
  await db.run(sql`DELETE FROM billing_subscriptions`);
  await expect(apply(alice, 'aurora')).rejects.toThrow('cannot change');
  await db.run(sql`INSERT INTO client_config (id, value, created_at, updated_at)
    VALUES ('access_rules_active', 'true', ${now}, ${now})`);
  await db.run(sql`INSERT INTO permissions_rules (id, owner_id, revision, settings, created_at, updated_at)
    VALUES (${ruleOwnerKey(alice.actorId)}, ${alice.actorId}, 1,
      ${JSON.stringify({ [PERMISSION.spacesApplyTheme]: { value: true, expiresAtMs } })}, ${now}, ${now})`);
  await apply(alice, 'aurora');
  const at = (ms: number) => seenBy({ ...bob, now: () => new Date(ms) });
  expect(await at(expiresAtMs - 1)).toEqual({ theme: 'aurora' });
  expect(await at(expiresAtMs)).toEqual({ theme: 'default' });
  await expect(
    apply({ ...alice, serverNow: () => new Date(expiresAtMs) }, 'twilight')
  ).rejects.toThrow('cannot change');
  await db.run(sql`UPDATE permissions_rules SET deleted_at = ${now}`);
  expect(await seenBy(bob)).toEqual({ theme: 'default' });
});
