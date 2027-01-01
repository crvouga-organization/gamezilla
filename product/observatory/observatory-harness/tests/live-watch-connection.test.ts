import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { grantOperatorPermissions } from '@product/observatory-actions-harness/operator-access-actions';
import {
  watchEndedShown,
  watchedPlace,
} from '@product/observatory-actions-harness/session-reads';
import {
  closePersonApp,
  openPersonApp,
  watchLive,
} from '@product/observatory-actions-harness/user-observatory-actions';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openHarness } from '@product/test-world-harness/open-harness';
import { OBSERVATORY_SYSTEM } from './open-observatory-harness';

test('the observer releases the connection as soon as the watched session ends', async () => {
  await using s = await openHarness(OBSERVATORY_SYSTEM, {
    mode: 'fast',
    seed: 1,
  });
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(grantOperatorPermissions, 'alice', [
    PERMISSION.observatoryView,
    PERMISSION.observatoryWatch,
  ]);
  await s.apply(openPersonApp, 'bob');
  await s.apply(watchLive, 'alice', 'bob');
  await s.until((world) => watchedPlace(world, 'alice'), {
    pred: Boolean,
    maxMs: 5_000,
  });
  const { env } = await s.read(({ harness }) => harness.spawnClient('alice'));
  expect(env.serverDemand?.needsLiveSocket()).toBe(true);

  await s.apply(closePersonApp, 'bob');
  await s.until((world) => watchEndedShown(world, 'alice'), {
    pred: Boolean,
    maxMs: 30_000,
  });
  expect(env.serverDemand?.needsLiveSocket()).toBe(false);
}, 120_000);
