import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { readSharedTexts } from '@product/game-session-harness/shared-result';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import {
  isInSpaceOnlyItsDeviceKnows,
  shownSpaceLink,
} from '@product/spaces-harness/take-space-link';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openHarness } from './open-app-harness';

test('a tournament invitation opens sharing directly and a friend can enter from the copied link', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 1 });
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  expect(await s.read(isInSpaceOnlyItsDeviceKnows, 'alice')).toBe(true);
  await s.apply(pickGame, 'alice', 'connect-four');
  await s.apply(openGameChoice, 'alice', 'tournaments');
  const host = await s.read(actorUi, 'alice');
  await host.get('tournament-create').tap();
  await host.get('tournament-share').tap({ timeoutMs: 15_000 });
  expect(await s.read(isInSpaceOnlyItsDeviceKnows, 'alice')).toBe(false);
  await host.get(Handles.spaceCopyLink).tap({ timeoutMs: 4_000 });
  const shared = await s.until((world) => readSharedTexts(world, 'alice'), {
    pred: (texts) => texts.length > 0,
    maxMs: 4_000,
  });
  const invitation = present(shared.at(-1), 'the tournament invitation');
  expect(invitation.via).toBe('copy');
  const path = new URL(invitation.text).pathname;
  expect(await s.read(shownSpaceLink, 'alice')).toBe(path);
  await host.get(Handles.spaceShareClose).tap();
  await host.get(Handles.spaceMembersClose).expect.hidden();
  await host.get('tournament-registration').expect.visible();
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(joinViaLink, 'bob', path);
  const friend = await s.read(actorUi, 'bob');
  await friend.get('tournament-join').tap({ timeoutMs: 10_000 });
  await friend.get('tournament-leave').expect.visible();
  await host.activate?.();
  await host.get('tournament-start').wait('enabled', { timeoutMs: 4_000 });
}, 120_000);
