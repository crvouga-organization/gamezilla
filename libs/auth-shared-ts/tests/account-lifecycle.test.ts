import { expect, test } from 'bun:test';
import { AccountDeviceMembership } from '@libs/auth-shared-ts/account-device-membership';
import { accountMutationEnv } from '@libs/auth-shared-ts/account-mutation-env';
import {
  AUTH_PRIVACY,
  deletedIdentity,
} from '@libs/auth-shared-ts/account-privacy';
import {
  AnonUserService,
  isGuestUser,
} from '@libs/auth-shared-ts/anon-user-service';
import { DeviceWriteRepository } from '@libs/auth-shared-ts/ensure-device-write';
import {
  BILLING_CUSTOMER_LINK_PREFIX,
  billingCustomerLinkProvider,
} from '@libs/auth-shared-ts/external-account-providers';
import { ExternalAccountRepository } from '@libs/auth-shared-ts/external-account-repository';
import { ownAccountDevices } from '@libs/auth-shared-ts/own-account-devices-query';
import { ownDevices } from '@libs/auth-shared-ts/own-devices-query';
import {
  ownExternalAccounts,
  readCachedOwnExternalAccounts,
} from '@libs/auth-shared-ts/own-external-accounts-query';
import { ownUser } from '@libs/auth-shared-ts/own-user-query';
import { AUTH_TABLES } from '@libs/auth-shared-ts/tables';
import { registerTables } from '@pkgs/db-schema-root-shared-ts/register-tables';
import { reconcileSqliteSchema } from '@pkgs/db-schema-sqlite-shared-ts/reconcile-sqlite-schema';
import { OUTBOX_TABLES } from '@pkgs/outbox-shared-ts/tables';
import {
  attachRequestReadScope,
  bumpRequestReadVersion,
  requestReadSharing,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import { createHarnessAdapters } from '@pkgs/uuid-shared-ts/harness-adapters';

function noRooms(): never {
  throw new Error('Account lifecycle does not contact rooms');
}
const rooms: Parameters<typeof AUTH_PRIVACY.snapshot>[1] = {
  read: noRooms,
  hasAuthority: noRooms,
  setAvailability: noRooms,
  send: noRooms,
  disconnect: noRooms,
  sendAndDisconnect: noRooms,
  eraseIdentity: noRooms,
};
const start = Date.parse('2026-01-01T00:00:00Z');

function queryFixture(db: SqlClientImplBunSqlite, env: QueryCtx['env']) {
  let reads = 0;
  const query: QueryCtx['db'] = {
    query: (q) => {
      reads++;
      return db.query(sql<QueryRow>`${q}`);
    },
  };
  const events = () =>
    db.query(
      sql<{
        payload: string;
      }>`SELECT payload FROM outbox_events WHERE type=${deletedIdentity.type}`
    );
  return { reader: { db: query, env }, reads: () => reads, events };
}

async function fixture() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...AUTH_TABLES, ...OUTBOX_TABLES])
  );
  const ports = createHarnessAdapters({ seed: 7, startMs: start });
  const env = { ...accountMutationEnv('alice', ports), deviceId: 'tablet' };
  const time = { now: ports.clock.now, createId: ports.createId };
  const links = new ExternalAccountRepository(db);
  const devices = new DeviceWriteRepository(db);
  const membership = new AccountDeviceMembership(db, time);
  const move = (
    deviceId: string,
    fromAccountId: string | null,
    toUserId: string,
    toIsAccount = true
  ) => membership.move({ deviceId, fromAccountId, toUserId, toIsAccount });
  for (const [userId, deviceId] of [
    ['alice', 'tablet'],
    ['bob', 'phone'],
  ] as const) {
    await links.insertUser({ ...time, userId });
    await links.insertExternalAccountOrGet({
      ...time,
      userId,
      provider: 'idp',
      externalId: 'profile-' + userId,
      metadata: { email: userId + '@example.test' },
    });
    await devices.ensureRow({
      ...time,
      deviceId,
      snapshot: { platform: 'web', device_name: deviceId, user_agent: 'local' },
    });
    await db.run(
      sql`UPDATE auth_devices SET user_id=${userId},account_id=${userId} WHERE id=${deviceId}`
    );
    await move(deviceId, null, userId);
  }
  return {
    ...queryFixture(db, env),
    db,
    links,
    devices,
    membership,
    time,
    move,
    ctx: { tx: db, env },
    ports,
    clock: ports.clock,
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}

test('an account lists its own linked customers and nothing else', async () => {
  await using f = await fixture();
  for (const [userId, externalId] of [
    ['alice', 'customer'],
    ['bob', 'someone-else'],
  ] as const)
    await f.links.insertExternalAccountIfAbsent({
      ...f.time,
      userId,
      provider: billingCustomerLinkProvider('sample'),
      externalId,
    });
  const linked = (userId: string) =>
    f.links.listExternalAccountsByPrefix(userId, BILLING_CUSTOMER_LINK_PREFIX);
  expect(await linked('alice')).toEqual([
    { provider: 'billing:sample', externalId: 'customer' },
  ]);
  expect(await linked('carol')).toEqual([]);
});

test('export is owner scoped, withdrawal queues only the primary identity and erasure preserves other accounts', async () => {
  await using f = await fixture();
  await f.links.insertExternalAccountIfAbsent({
    ...f.time,
    userId: 'alice',
    provider: billingCustomerLinkProvider('sample'),
    externalId: 'customer',
  });
  expect(await AUTH_PRIVACY.snapshot(f.ctx, rooms)).toMatchObject({
    identities: expect.arrayContaining([
      expect.objectContaining({ provider: 'idp' }),
      expect.objectContaining({ provider: 'billing:sample' }),
    ]),
    devices: [{ device_name: 'tablet' }],
  });
  await AUTH_PRIVACY.withdraw(f.ctx);
  expect(await f.events()).toEqual([
    { payload: JSON.stringify({ externalId: 'profile-alice' }) },
  ]);
  expect(await AUTH_PRIVACY.snapshot(f.ctx, rooms)).toEqual({
    identities: [],
    devices: [],
  });
  expect(await f.links.readAccountEmail('alice')).toBeNull();
  await AUTH_PRIVACY.erase(f.ctx, rooms);
  await AUTH_PRIVACY.erase(f.ctx, rooms);
  expect(await f.links.readExternalAccountId('alice', 'idp')).toBeNull();
  expect(
    await f.links.readExternalAccountId('alice', 'billing:sample')
  ).toBeNull();
  expect(await f.links.readAccountEmail('bob')).toBe('bob@example.test');
  expect(
    await f.db.query(
      sql<
        Record<string, unknown>
      >`SELECT user_id,device_name,user_agent,platform FROM auth_devices ORDER BY id`
    )
  ).toEqual([
    {
      user_id: 'bob',
      device_name: 'phone',
      user_agent: 'local',
      platform: 'web',
    },
    { user_id: null, device_name: null, user_agent: null, platform: null },
  ]);
});

test('erasure before withdrawal leaves live records untouched', async () => {
  await using f = await fixture();
  const before = await AUTH_PRIVACY.snapshot(f.ctx, rooms);
  await AUTH_PRIVACY.erase(f.ctx, rooms);
  expect(await AUTH_PRIVACY.snapshot(f.ctx, rooms)).toEqual(before);
  expect(await f.links.readAccountEmail('alice')).toBe('alice@example.test');
});

test('repeated withdrawal preserves the original deletion date and sends one request', async () => {
  await using f = await fixture();
  await AUTH_PRIVACY.withdraw(f.ctx);
  f.clock.advance(5000);
  await AUTH_PRIVACY.withdraw(f.ctx);
  expect(await f.events()).toHaveLength(1);
  const rows = await f.db.query(sql<{ deleted_at: string }>`
 SELECT deleted_at FROM auth_users WHERE id=${'alice'}
 UNION ALL SELECT deleted_at FROM auth_devices WHERE user_id=${'alice'}
 UNION ALL SELECT deleted_at FROM auth_external_accounts WHERE user_id=${'alice'}
 UNION ALL SELECT deleted_at FROM auth_account_devices WHERE user_id=${'alice'}`);
  expect(rows.map((row) => row.deleted_at)).toEqual(
    Array(4).fill(new Date(start).toISOString())
  );
});

test('rolling back withdrawal leaves both local records and outgoing deletion work unchanged', async () => {
  await using f = await fixture();
  const before = await AUTH_PRIVACY.snapshot(f.ctx, rooms);
  await expect(
    f.db.transaction(async (tx) => {
      await AUTH_PRIVACY.withdraw({ ...f.ctx, tx });
      throw new Error('later contribution failed');
    })
  ).rejects.toThrow('later contribution failed');
  expect(await AUTH_PRIVACY.snapshot(f.ctx, rooms)).toEqual(before);
  expect(await f.events()).toEqual([]);
});

test('link conflicts cannot steal ownership, replace metadata or silently rebind an existing provider', async () => {
  await using f = await fixture();
  const rival = {
    ...f.time,
    userId: 'other',
    provider: 'idp',
    externalId: 'profile-alice',
    metadata: { email: 'other@example.test' },
  };
  expect(await f.links.insertExternalAccountOrGet(rival)).toBe('alice');
  await f.links.upsertExternalAccount(rival);
  expect(await f.links.readAccountEmail('alice')).toBe('alice@example.test');
  expect(await f.links.readAccountEmail('other')).toBeNull();
  await f.links.upsertExternalAccount({
    ...rival,
    userId: 'alice',
    metadata: { email: '  new@example.test ' },
  });
  expect(await f.links.readAccountEmail('alice')).toBe('new@example.test');
  await f.links.insertExternalAccountIfAbsent({
    ...rival,
    userId: 'alice',
    externalId: 'changed',
  });
  expect(await f.links.readExternalAccountId('alice', 'idp')).toBe(
    'profile-alice'
  );
  await f.links.replaceExternalAccountId({
    ...rival,
    userId: 'alice',
    externalId: 'changed',
  });
  expect(
    await f.links.findUserIdByProviderExternalId('idp', 'profile-alice')
  ).toBeNull();
  expect(await f.links.findUserIdByProviderExternalId('idp', 'changed')).toBe(
    'alice'
  );
});

test('device membership history supports transfer, return and repeated departure without duplicate links', async () => {
  await using f = await fixture();
  expect(await f.move('tablet', 'alice', 'bob')).toEqual(['alice']);
  expect(await f.move('tablet', 'alice', 'bob')).toEqual([]);
  expect(await f.move('tablet', 'bob', 'alice')).toEqual(['bob']);
  expect(await f.move('spare', 'alice', 'guest', false)).toEqual(['alice']);
  expect(await f.membership.endAll('bob')).toEqual(['phone']);
  expect(await f.membership.endAll('bob')).toEqual([]);
  expect(await f.membership.endAll('alice')).toEqual(['tablet']);
});

test('batched and standalone account reads agree across a shared device and exclude unrelated devices', async () => {
  await using f = await fixture();
  await f.move('tablet', 'bob', 'alice');
  const read = () =>
    Promise.all([
      ownUser.run(f.reader, {}),
      ownAccountDevices.run(f.reader, {}),
    ]);
  const standalone = await read();
  expect(standalone[0]['auth_users']).toMatchObject([{ id: 'alice' }]);
  expect(
    standalone[1]['auth_account_devices']?.map((row) => row['device_id'])
  ).toEqual(['tablet', 'tablet']);
  attachRequestReadScope(f.reader.db);
  requestReadSharing.setBatchQueryNames(
    f.reader.db,
    new Set(['ownUser', 'ownAccountDevices'])
  );
  expect(await read()).toEqual(standalone);
  expect(f.reads()).toBe(3);
});

test('a partial device update retains prior details and the time first seen', async () => {
  await using f = await fixture();
  f.clock.advance(1000);
  await f.devices.ensureRow({
    ...f.time,
    deviceId: 'tablet',
    snapshot: { device_name: 'renamed', platform: null },
  });
  const data = await ownDevices.run(f.reader, {});
  expect(data['auth_devices']).toMatchObject([
    {
      id: 'tablet',
      device_name: 'renamed',
      platform: 'web',
      first_seen_at: new Date(start).toISOString(),
      last_seen_at: new Date(start + 1000).toISOString(),
    },
  ]);
});

test('external account reads filter other active owners, redact deletion records and invalidate on change', async () => {
  await using f = await fixture();
  await f.move('tablet', 'bob', 'alice');
  const read = async () =>
    (await ownExternalAccounts.run(f.reader, {}))['auth_external_accounts'];
  expect(await read()).toMatchObject([
    { user_id: 'alice', external_id: 'profile-alice' },
  ]);
  attachRequestReadScope(f.reader.db);
  expect(readCachedOwnExternalAccounts(f.reader.db, 'alice')).toBeUndefined();
  await AUTH_PRIVACY.withdraw({
    tx: f.db,
    env: { ...f.ctx.env, actorId: 'bob', accountId: 'bob' },
  });
  expect(await read()).toMatchObject([
    { user_id: 'bob', external_id: null, metadata: null },
    { user_id: 'alice', external_id: 'profile-alice' },
  ]);
  expect(readCachedOwnExternalAccounts(f.reader.db, 'bob')).toBeUndefined();
  bumpRequestReadVersion(f.reader.db, 'auth_external_accounts');
  expect(readCachedOwnExternalAccounts(f.reader.db, 'alice')).toBeUndefined();
});

test('a delayed provider update cannot restore withdrawn identity data', async () => {
  await using f = await fixture();
  await AUTH_PRIVACY.withdraw(f.ctx);
  const stale = {
    userId: 'alice',
    provider: 'idp',
    externalId: 'profile-alice',
    metadata: { email: 'late@example.test' },
    ...f.time,
  };
  await f.links.upsertExternalAccount(stale);
  const rows = await f.db.query(
    sql<{
      metadata: string;
    }>`SELECT metadata FROM auth_external_accounts WHERE user_id=${'alice'}`
  );
  expect(rows).toEqual([
    { metadata: JSON.stringify({ email: 'alice@example.test' }) },
  ]);
  await AUTH_PRIVACY.erase(f.ctx, rooms);
  await f.links.replaceExternalAccountId({
    ...stale,
    externalId: 'late-update',
  });
  expect(await f.links.readExternalAccountId('alice', 'idp')).toBeNull();
});

test('guest device reuse, voluntary replacement and withdrawal preserve distinct account histories', async () => {
  await using f = await fixture();
  const guest = new AnonUserService(f.db, f.ports);
  const deviceId = f.ports.createId();
  const first = f.ports.createId();
  expect(await guest.findAnonStateByDeviceId(deviceId)).toBeNull();
  expect(await guest.markDeviceUserSynthetic(deviceId, f.time.now)).toBeNull();
  expect(await isGuestUser(f.db, first)).toBeNull();
  expect(await guest.ensureForDevice({ deviceId, userId: first })).toEqual({
    userId: first,
    changed: true,
    leftAccountIds: [],
    isAnon: true,
  });
  expect(await guest.ensureForDevice({ deviceId })).toMatchObject({
    userId: first,
    changed: false,
  });
  expect(await guest.findUserIdByDeviceId(deviceId)).toBe(first);
  expect(await isGuestUser(f.db, first)).toBe(true);
  expect(await guest.markDeviceUserSynthetic(deviceId, f.time.now)).toBe(first);
  expect(await guest.markDeviceUserSynthetic(deviceId, f.time.now)).toBe(first);
  expect(await guest.findAnonStateByDeviceId(deviceId)).toEqual({
    exists: true,
    userId: first,
    isAnon: true,
    synthetic: true,
  });
  const next = await guest.ensureForDevice({
    deviceId,
    userId: first,
    forceNew: true,
  });
  expect(next.userId).not.toBe(first);
  expect(await guest.readUserAnonState(next.userId)).toEqual({
    exists: true,
    isAnon: true,
    synthetic: false,
  });
  await guest.clearUserAnonFlag(next.userId, f.time.now);
  expect(await isGuestUser(f.db, next.userId)).toBe(false);
  expect(await guest.markDeviceUserSynthetic(deviceId, f.time.now)).toBeNull();
  await AUTH_PRIVACY.withdraw({
    tx: f.db,
    env: accountMutationEnv(next.userId, f.ports),
  });
  expect(await guest.findUserIdByDeviceId(deviceId)).toBeNull();
  expect(await guest.readUserAnonState(next.userId)).toEqual({
    exists: false,
    isAnon: false,
    synthetic: false,
  });
  const after = await guest.ensureForDevice({ deviceId });
  expect(after.userId).not.toBe(next.userId);
  expect(await guest.findUserIdByDeviceId(deviceId)).toBe(after.userId);
});

test('a rejected account read evicts only its own request and preserves a newer result', async () => {
  await using f = await fixture();
  const delayed = Promise.withResolvers<QueryRow[]>();
  let calls = 0;
  const db: QueryCtx['db'] = {
    query: (q) => {
      calls += 1;
      if (calls === 1) return Promise.reject(new Error('initial read failed'));
      if (calls === 2) return delayed.promise;
      return f.reader.db.query(q);
    },
  };
  attachRequestReadScope(db);
  const read = () => ownExternalAccounts.run({ db, env: f.reader.env }, {});
  await expect(read()).rejects.toThrow('initial read failed');
  expect(readCachedOwnExternalAccounts(db, 'alice')).toBeUndefined();
  const previous = read();
  const latest = await read();
  delayed.reject(new Error('older request failed'));
  await expect(previous).rejects.toThrow('older request failed');
  const cached = await readCachedOwnExternalAccounts(db, 'alice');
  expect(cached).toEqual(latest['auth_external_accounts']);
  expect(cached).toMatchObject([
    { user_id: 'alice', external_id: 'profile-alice' },
  ]);
  expect(readCachedOwnExternalAccounts(db, 'bob')).toBeUndefined();
});
