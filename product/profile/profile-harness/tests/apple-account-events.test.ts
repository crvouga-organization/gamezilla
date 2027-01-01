import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  leaveApp,
  partition,
  restoreActorConnection,
  returnToApp,
} from '@product/test-world-harness/actions';
import {
  returnToTabs,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { appleDeletesAccount } from '@product/test-world-harness/provider-events-actions';
import { openAccount } from '@product/test-world-harness/shell-actions';
import {
  connectSignInMethod,
  signInMethodsShown,
} from '@product/test-world-harness/sign-in-method-actions';
import { openHarness } from './open-profile-harness';

test('a visible Account follows provider changes and releases its connection when hidden or offline', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(signInWithGoogle, 'alice');
  const account = present(
    await s.read(signedInAccountOf, 'alice'),
    'original account'
  );
  const { env } = await s.read(({ harness }) => harness.spawnClient('alice'));
  const demand = present(env.serverDemand, 'device connection demand');
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(connectSignInMethod, 'alice', 'apple', { account: 'icloud' });
  await s.until((h) => signInMethodsShown(h, 'alice'), {
    pred: (shown) => shown?.join(',') === 'apple,google',
    maxMs: 20_000,
  });
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(leaveApp, 'alice');
  expect(demand.needsLiveSocket()).toBe(false);
  await s.apply(returnToApp, 'alice');
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(partition, 'alice');
  expect(demand.needsLiveSocket()).toBe(false);
  await s.apply(restoreActorConnection, 'alice');
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(returnToTabs, 'alice');
  expect(demand.needsLiveSocket()).toBe(false);
  await s.apply(openAccount, 'alice');
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(appleDeletesAccount, 'alice', 'icloud');
  await s.until((h) => signInMethodsShown(h, 'alice'), {
    pred: (shown) => shown?.join(',') === 'google',
    maxMs: 20_000,
  });
  expect(await s.read(signedInAccountOf, 'alice')).toBe(account);
  expect(demand.needsLiveSocket()).toBe(true);
  await s.apply(returnToTabs, 'alice');
  expect(demand.needsLiveSocket()).toBe(false);
}, 120_000);
