import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { openAddress } from '@product/app-shell-harness/app-lifecycle';
import {
  currentDeviceMarked,
  devicesShown,
  openDevices,
} from '@product/profile-harness/account-devices';
import { Handles } from '@product/test-ids-shared/handles';
import {
  partition,
  refreshActorQueries,
  restartApp,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
  signOut,
} from '@product/test-world-harness/auth-actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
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

test('a saved device link stops showing the other device when it signs out', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 2112 });
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(signInWithGoogleAsAccount, 'tablet', 'alice');
  const owner = present(
    await s.read(signedInAccountOf, 'alice'),
    'signed-in owner'
  );
  const tablet = await s.read((world) =>
    present(world.actors.get('tablet'), 'second device').deviceId()
  );
  const id = present(tablet, 'tablet ID');
  const path = `/more/account/device/${id}`;
  const ui = await s.read(actorUi, 'alice');
  const wait = { timeoutMs: 15_000 };
  await s.apply(openDevices, 'alice');
  await ui.get(Handles.accountDevice(id)).expect.visible(wait);
  await s.apply(openAddress, 'alice', path);
  await ui.get('account-device-id').expect.text(id, { ...wait, exact: false });

  await s.apply(openAddress, 'alice', '/more/account/devices');
  await s.apply(openAddress, 'tablet', '/more/account');
  await s.apply(signOut, 'tablet');
  await s.apply(refreshActorQueries, 'alice');
  await ui.get(Handles.accountDevice(id)).expect.hidden(wait);
  expect(await s.read(currentDeviceMarked, 'alice')).toBe(true);

  const checkLink = async () => {
    await s.apply(openAddress, 'alice', path);
    const view = await s.read(actorUi, 'alice');
    await view.get('account-device-missing').expect.visible(wait);
    await view.get('account-device-id').expect.hidden();
    expect(await s.read(signedInAccountOf, 'alice')).toBe(owner);
  };
  await checkLink();
  await s.apply(restartApp, 'alice');
  await checkLink();
}, 120_000);
