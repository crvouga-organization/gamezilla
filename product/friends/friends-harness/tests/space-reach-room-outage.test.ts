import { expect, test } from 'bun:test';
import { startSpace } from '@product/spaces-harness/space-actions';
import {
  cutRoomConnection,
  restoreRoomConnection,
} from '@product/spaces-harness/space-unreachable';
import {
  activeSpaceVisible,
  spaceUnreachableShown,
} from '@product/spaces-harness/spaces-ui-reads';
import { letTimePass } from '@product/test-world-harness/actions';
import { focusActor } from '@product/test-world-harness/shell-actions';
import { openHarness } from './open-friends-harness';

const OUTAGE_MS = 45_000;
const STEP_MS = 5_000;
const OUTAGE_STEPS = OUTAGE_MS / STEP_MS;

test('a host whose room connection stays down while online is never told their space cannot be reached', async () => {
  // regression: space-unreachable-while-room-reconnects
  await using s = await openHarness();
  await s.apply(focusActor, 'alice');
  await s.apply(startSpace, 'alice');
  expect(await s.read(activeSpaceVisible, 'alice')).toBe(true);

  await s.apply(cutRoomConnection, 'alice');
  for (let step = 0; step < OUTAGE_STEPS; step++) {
    await s.apply(letTimePass, STEP_MS);
    expect(await s.read(spaceUnreachableShown, 'alice')).toBe(false);
    expect(await s.read(activeSpaceVisible, 'alice')).toBe(true);
  }

  await s.apply(restoreRoomConnection, 'alice');
  await s.apply(letTimePass, STEP_MS);
  expect(await s.read(spaceUnreachableShown, 'alice')).toBe(false);
  expect(await s.read(activeSpaceVisible, 'alice')).toBe(true);
}, 120_000);
