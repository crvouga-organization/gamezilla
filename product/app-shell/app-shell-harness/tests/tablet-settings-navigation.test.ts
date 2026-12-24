import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { readSoundsOn } from '@product/test-world-harness/sounds-preference';
import {
  openAbout,
  turnSoundsOff,
} from '@product/app-shell-harness/app-settings';
import {
  changeAvailableSpace,
  layoutControls,
  layoutControlsReachable,
  layoutPlaceAndPreferences,
  saveLayoutPreferences,
} from '@product/app-shell-harness/device-layout';
import { openHarness } from './open-app-harness';

// regression: settings-navigation-assumes-compact-back
// regression: tablet-settings-default-timeout
test('tablet settings keep preferences without a compact back button', async () => {
  await using s = await openHarness();
  await s.apply(changeAvailableSpace, 'alice', 1180, 820);
  await s.apply(saveLayoutPreferences, 'alice');
  const before = await s.read(layoutPlaceAndPreferences, 'alice');
  const controls = await s.read(layoutControls, 'alice');
  expect(before.place).toBe('/more');
  expect(before.sounds).toBe(false);
  await s.apply(changeAvailableSpace, 'alice', 820, 1180);
  expect(await s.read(layoutPlaceAndPreferences, 'alice')).toEqual(before);
  expect(await s.read(layoutControls, 'alice')).toEqual(controls);
  expect(await s.read(layoutControlsReachable, 'alice')).toBe(true);
}, 240_000);

// regression: tablet-settings-compact-navigation-detour
test('the settings harness can leave tablet About through the global menu', async () => {
  await using s = await openHarness();
  await s.apply(changeAvailableSpace, 'alice', 1180, 820);
  await s.apply(openAbout, 'alice');
  await s.apply(turnSoundsOff, 'alice');
  expect(await s.read(readSoundsOn, 'alice')).toBe(false);
}, 240_000);
