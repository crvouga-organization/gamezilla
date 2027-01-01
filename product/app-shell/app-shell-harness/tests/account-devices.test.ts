import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import {
  currentDeviceMarked,
  devicesShown,
  openDevices,
} from '@product/profile-harness/account-devices';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { openHarness } from './open-app-harness';

test('an open Devices list shows a new sign-in and catches up after a connection loss', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  const devices = (count: number) =>
    s.until((world) => devicesShown(world, 'alice'), {
      pred: (shown) => shown === count,
      maxMs: 15_000,
    });
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(openDevices, 'alice');
  await devices(1);

  await s.apply(signInWithGoogleAsAccount, 'laptop', 'alice');
  await devices(2);

  await s.apply(partition, 'alice');
  await s.apply(signInWithGoogleAsAccount, 'tablet', 'alice');
  expect(await s.read(devicesShown, 'alice')).toBe(2);
  await s.apply(restoreActorConnection, 'alice');
  await devices(3);
  expect(await s.read(currentDeviceMarked, 'alice')).toBe(true);
}, 60_000);
