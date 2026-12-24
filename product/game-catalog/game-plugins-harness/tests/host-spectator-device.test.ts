import { expect, test } from 'bun:test';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { visible } from '@product/test-world-harness/observations';
import { otherDevice } from '@product/test-world-harness/platform';
import { focusActor } from '@product/test-world-harness/shell-actions';
import { joinViaLink, startSpace } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { openConformanceHarness } from './conformance-world';

test('a non-controlling host sees the spectator view without companion and can control sound from space settings', async () => {
  await using s = await openConformanceHarness();
  const phone = 'alice';
  const other = otherDevice(phone);

  await s.apply(signInWithGoogle, phone);
  await s.apply(startSpace, phone);
  const link = await s.read(readSpaceLink, phone);
  if (!link) throw new Error('missing space link');

  await s.apply(signInWithGoogleAsAccount, other, phone);
  await s.apply(joinViaLink, other, link);

  await s.apply(focusActor, phone);
  await s.apply(pickGame, phone, 'chess');
  await s.apply(openGameChoice, phone, 'vs-bot');

  const phoneUi = await s.read(actorUi, phone);
  const otherUi = await s.read(actorUi, other);

  await s.apply(focusActor, other);
  await otherUi.get('space-use-this-device').expect.visible();
  await otherUi.get('game-session-start').expect.hidden();

  await s.apply(focusActor, phone);
  await phoneUi.get('game-session-start').tap();
  await s.until((world) => gameSessionView(world, phone), {
    pred: (view) => view.current?.status === 'active',
  });
  await phoneUi.get('companion-line').expect.visible();

  await s.apply(focusActor, other);
  await s.until((world) => visible(world, other, ['game-session-watching']), {
    pred: (shown) => shown,
    maxMs: 15_000,
  });
  expect((await s.read(gameSessionView, other)).mySide).toBeNull();
  await otherUi.get('companion-line').expect.hidden();

  await otherUi.get(Handles.spaceSettings).tap();
  await otherUi.get('sound-effects-switch').expect.visible();
  await otherUi.get('settings-companion-speech-switch').expect.visible();
  await otherUi.get(Handles.spaceSettingsName).expect.hidden();
  await otherUi.get('settings-companion-speech-switch').tap();
  await otherUi.get('sound-effects-switch').tap();
  await otherUi.get(Handles.spaceMembersClose).tap();

  await otherUi.get('space-use-this-device').tap();
  await s.until((world) => visible(world, other, ['companion-line']), {
    pred: (shown) => shown,
    maxMs: 15_000,
  });
  expect((await s.read(gameSessionView, other)).mySide).not.toBeNull();
  await otherUi.get('game-session-watching').expect.hidden();
}, 120_000);
