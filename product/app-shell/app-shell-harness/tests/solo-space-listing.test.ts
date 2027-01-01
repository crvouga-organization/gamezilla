import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  openSpacesTab,
  returnToLobby,
  returnToOwnSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import {
  lobbySpaceCardText,
  readSpaceLink,
} from '@product/spaces-harness/spaces-ui-reads';
import {
  isInSpaceOnlyItsDeviceKnows,
  shownSpaceLink,
} from '@product/spaces-harness/take-space-link';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openHarness } from './open-app-harness';

test('the hosted space names its device limit until its link is prepared', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(openSpacesTab, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(shownSpaceLink, 'alice'), 'a solo space');
  const card = () =>
    s.until((w) => lobbySpaceCardText(w, 'alice', link), {
      maxMs: 6000,
      pred: (line) => line !== null,
    });

  await s.apply(returnToLobby, 'alice');
  expect(await card()).toContain('On this device only');
  await s.apply(returnToOwnSpace, 'alice');
  expect(await s.read(isInSpaceOnlyItsDeviceKnows, 'alice')).toBe(true);
  expect(await s.read(readSpaceLink, 'alice')).toBe(link);
  expect(await s.read(isInSpaceOnlyItsDeviceKnows, 'alice')).toBe(false);
  await s.apply(returnToLobby, 'alice');
  expect(await card()).not.toContain('On this device only');
}, 120_000);
