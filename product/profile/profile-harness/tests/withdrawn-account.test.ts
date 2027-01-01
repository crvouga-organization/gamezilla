import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  confirmDeletion,
  proveAccount,
} from '@product/account-privacy-harness/privacy-actions';
import { privacyStatus } from '@product/account-privacy-harness/privacy-reads';
import { Handles } from '@product/test-ids-shared/handles';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { returnToTabs } from '@product/test-world-harness/auth-actions';
import {
  deviceMemberIdOf,
  signedInAccountOf,
} from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { signedOutNoticeShown } from '@product/test-world-harness/shell-notices';
import { openHarness } from './open-profile-harness';

async function device(s: OpenHarness, id: string) {
  return present(await s.read(({ actors }) => actors.get(id)), 'signed-in device');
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

test('a second device on Home loses a deleted account without navigating or reloading', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(proveAccount, 'alice');
  await s.apply(proveAccount, 'phone', 'alice');
  await s.apply(returnToTabs, 'phone');
  const account = present(await s.read(signedInAccountOf, 'alice'), 'Alice');
  expect(await s.read(signedInAccountOf, 'phone')).toBe(account);
  const phone = await device(s, 'phone');
  const home = await phone.currentPath();
  // Only the observing device can receive the revocation in this process.
  await s.apply(partition, 'alice:events');
  await s.apply(confirmDeletion, 'alice');
  expect((await s.read(privacyStatus, account)).deletion).toBe('Deleting');
  await expectGuest(s, 'phone', account);
  expect(await phone.currentPath()).toBe(home);
}, 120_000);

test('an open Account keeps a valid session through a disconnection and catches deletion while offline', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(proveAccount, 'alice');
  const phone = await device(s, 'alice');
  const account = present(await s.read(signedInAccountOf, 'alice'), 'Alice');
  const methods = phone.ui.get(Handles.accountSignInMethods);
  await methods.expect.visible();
  await s.apply(partition, 'alice');
  await s.apply(restoreActorConnection, 'alice');
  await s.advanceTime(1_000);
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
