import { expect, test } from 'bun:test';
import { startSpace } from '@product/spaces-harness/space-actions';
import {
  failSpaceUploads,
  restoreSpaceUploads,
} from '@product/spaces-harness/space-unreachable';
import {
  activeSpaceVisible,
  spaceUnreachableShown,
} from '@product/spaces-harness/spaces-ui-reads';
import { letTimePass } from '@product/test-world-harness/actions';
import { focusActor } from '@product/test-world-harness/shell-actions';
import { openHarness } from './open-friends-harness';

const FAILED_UPLOAD_MS = 45_000;
const STEP_MS = 5_000;
const FAILED_UPLOAD_STEPS = FAILED_UPLOAD_MS / STEP_MS;

test('a host whose new space has not been uploaded yet is never told it cannot be reached', async () => {
  // regression: space-unreachable-before-create-uploaded
  await using s = await openHarness();
  await s.apply(focusActor, 'alice');
  await s.apply(failSpaceUploads, 'alice');
  await s.apply(startSpace, 'alice');

  for (let step = 0; step < FAILED_UPLOAD_STEPS; step++) {
    await s.apply(letTimePass, STEP_MS);
    expect(await s.read(spaceUnreachableShown, 'alice')).toBe(false);
    expect(await s.read(activeSpaceVisible, 'alice')).toBe(true);
  }

  await s.apply(restoreSpaceUploads, 'alice');
  await s.apply(letTimePass, FAILED_UPLOAD_MS);
  expect(await s.read(spaceUnreachableShown, 'alice')).toBe(false);
  expect(await s.read(activeSpaceVisible, 'alice')).toBe(true);
}, 120_000);
