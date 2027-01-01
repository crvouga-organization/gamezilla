import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import {
  confirmDeletion,
  proveAccount,
} from '@product/account-privacy-harness/privacy-actions';
import { privacyStatus } from '@product/account-privacy-harness/privacy-reads';
import { Handles } from '@product/test-ids-shared/handles';
import {
  leaveApp,
  partition,
  restoreActorConnection,
  returnToApp,
  spawnActor,
} from '@product/test-world-harness/actions';
import { returnToTabs } from '@product/test-world-harness/auth-actions';
import {
  deviceMemberIdOf,
  signedInAccountOf,
} from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openAccount } from '@product/test-world-harness/shell-actions';
import { signedOutNoticeShown } from '@product/test-world-harness/shell-notices';
import { openHarness } from './open-profile-harness';

async function device(s: OpenHarness, id: string) {
  return present(await s.read(({ actors }) => actors.get(id)), 'device');
}

async function demandOf(s: OpenHarness, id: string) {
  const { env } = await s.read(({ harness }) => harness.spawnClient(id));
  return present(env.serverDemand, 'device connection demand');
}

async function expectGuest(s: OpenHarness, id: string, account: string) {
  const observer = await device(s, id);
  await s.until((world) => signedOutNoticeShown(world, id), {
    pred: (notice) => notice !== null,
    maxMs: 150_000,
    stepMs: 1_000,
  });
  expect(await observer.sessionToken()).toBeNull();
  const guest = await s.read(deviceMemberIdOf, id);
  expect(guest).not.toBeNull();
  expect(guest).not.toBe(account);
  expect(await s.read(signedInAccountOf, id)).toBeNull();
}

test('only a foreground, online session with another device keeps listening on Home', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(spawnActor, 'alice');
  await s.apply(openAccount, 'alice');
  const demand = await demandOf(s, 'alice');
  expect(demand.needsLiveSocket()).toBe(false);
  await s.apply(proveAccount, 'alice');
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(returnToTabs, 'alice');
  expect(demand.needsLiveSocket()).toBe(false);
  await s.apply(proveAccount, 'phone', 'alice');
  await s.apply(returnToTabs, 'phone');
  const other = await demandOf(s, 'phone');
  expect(other.needsLiveSocket()).toBe(true);
  await s.apply(leaveApp, 'phone');
  expect(other.needsLiveSocket()).toBe(false);
  await s.apply(returnToApp, 'phone');
  expect(other.needsLiveSocket()).toBe(true);
  await s.apply(partition, 'phone');
  expect(other.needsLiveSocket()).toBe(false);
  await s.apply(restoreActorConnection, 'phone');
  expect(other.needsLiveSocket()).toBe(true);
}, 120_000);

test('an open Account receives the next device sign-in without reopening or refreshing', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(proveAccount, 'alice');
  await s.apply(returnToTabs, 'alice');
  const demand = await demandOf(s, 'alice');
  expect(demand.needsLiveSocket()).toBe(false);
  await s.apply(openAccount, 'alice');
  const alice = await device(s, 'alice');
  const path = await alice.currentPath();
  const account = present(await s.read(signedInAccountOf, 'alice'), 'account');
  const local = present(alice.localSql(), 'account database');
  const devices = async () => {
    const rows = await local.query(sql<{ device_id: string }>`
      SELECT device_id FROM auth_account_devices
      WHERE user_id = ${account} AND deleted_at IS NULL
      ORDER BY device_id
    `);
    return rows.map((row) => row.device_id);
  };
  await s.read(({ session }) => session.waitForIdle());
  expect(await devices()).toEqual([
    present(await alice.deviceId(), 'first device'),
  ]);
  await s.apply(proveAccount, 'phone', 'alice');
  const phone = await device(s, 'phone');
  expect(await s.read(signedInAccountOf, 'phone')).toBe(account);
  const phoneId = present(await phone.deviceId(), 'second device');
  await s.until(devices, {
    pred: (ids) => ids.length === 2 && ids.includes(phoneId),
    maxMs: 30_000,
  });
  expect(await alice.currentPath()).toBe(path);
  await s.apply(returnToTabs, 'alice');
  expect(demand.needsLiveSocket()).toBe(true);
}, 120_000);

test.each(['online', 'offline'])(
  'a second device on Home at deletion (%s) loses the account without navigating or reloading',
  async (connection) => {
    await using s = await openHarness({ mode: 'fast', seed: 1 });
    await s.apply(proveAccount, 'alice');
    await s.apply(proveAccount, 'phone', 'alice');
    await s.apply(returnToTabs, 'phone');
    const account = present(await s.read(signedInAccountOf, 'alice'), 'Alice');
    expect(await s.read(signedInAccountOf, 'phone')).toBe(account);
    const phone = await device(s, 'phone');
    const home = await phone.currentPath();
    const demand = await demandOf(s, 'phone');
    expect(demand.needsLiveSocket()).toBe(true);
    if (connection === 'offline') await s.apply(partition, 'phone');
    await s.apply(partition, 'alice:events');
    await s.apply(confirmDeletion, 'alice');
    expect((await s.read(privacyStatus, account)).deletion).toBe('Deleting');
    if (connection === 'offline') {
      expect(await phone.sessionToken()).not.toBeNull();
      expect(await s.read(deviceMemberIdOf, 'phone')).toBe(account);
      await s.apply(restoreActorConnection, 'phone');
    }
    await expectGuest(s, 'phone', account);
    expect(await phone.currentPath()).toBe(home);
    expect(demand.needsLiveSocket()).toBe(false);
  },
  120_000
);

test('an open Account keeps a valid session through a disconnection and catches deletion while offline', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(proveAccount, 'alice');
  const phone = await device(s, 'alice');
  const account = present(await s.read(signedInAccountOf, 'alice'), 'Alice');
  const methods = phone.ui.get(Handles.accountSignInMethods);
  await methods.expect.visible();
  await s.apply(partition, 'alice');
  await s.apply(restoreActorConnection, 'alice');
  expect(await s.read(signedInAccountOf, 'alice')).toBe(account);
  expect(await methods.isVisible()).toBe(true);
  await s.apply(partition, 'alice');
  await s.apply(proveAccount, 'laptop', 'alice');
  expect(await s.read(signedInAccountOf, 'laptop')).toBe(account);
  await s.apply(partition, 'laptop:events');
  await s.apply(confirmDeletion, 'laptop');
  expect((await s.read(privacyStatus, account)).deletion).toBe('Deleting');
  expect(await phone.sessionToken()).not.toBeNull();
  expect(await s.read(deviceMemberIdOf, 'alice')).toBe(account);
  expect(await methods.isVisible()).toBe(true);
  await s.apply(restoreActorConnection, 'alice');
  await expectGuest(s, 'alice', account);
  expect(await methods.isVisible()).toBe(false);
  expect(await phone.ui.get(Handles.accountSignIn).isVisible()).toBe(true);
}, 120_000);
