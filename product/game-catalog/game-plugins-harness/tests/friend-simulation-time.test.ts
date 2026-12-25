import { expect, test } from 'bun:test';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { startSpace } from '@product/spaces-harness/space-actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { selectedSetupMode } from '@product/test-world-harness/game-tiles';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openConformanceHarness } from './conformance-world';

async function expectNoClock(s: OpenHarness) {
  const ui = await s.read(actorUi, 'alice');
  await ui.get('play-friend-mode').expect.visible();
  for (const id of [
    'friend-time',
    'friend-time-custom',
    'friend-time-none',
    'friend-time-3+2',
    'friend-time-5+0',
    'friend-time-10+0',
    'friend-custom-minutes',
    'friend-custom-increment',
  ]) {
    await ui.get(id).expect.hidden();
  }
  expect((await s.read(gameSessionView, 'alice')).current).toBeNull();
}

async function checkEntry(s: OpenHarness, id: string, local: boolean) {
  await s.apply(openGameSessions, 'alice', id);
  const ui = await s.read(actorUi, 'alice');
  if (id !== 'pong') expect(await selectedSetupMode(ui, id)).toBe(true);
  const create = ui.get('game-session-create');
  const oneDevice = ui.get('friend-device-local');
  await create.expect.text('Open table for anyone here');
  await ui.get('play-friend-opponents').expect.visible();
  await expectNoClock(s);
  if (!local) {
    await ui.get('friend-device').expect.hidden();
    return;
  }
  await ui.get('friend-device').tap();
  await oneDevice.expect.text('One device');
  await oneDevice.tap();
  await create.expect.text('Start game');
  await ui.get('play-friend-opponents').expect.hidden();
  await expectNoClock(s);
}

test('Pong offers separate devices and one device without turn clocks', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await checkEntry(s, 'pong', true);
}, 120_000);

test('Light Cycles offers one device only in Duel and no turn clocks in any mode', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await checkEntry(s, 'light-cycles', true);
  await checkEntry(s, 'light-cycles-3', false);
  await checkEntry(s, 'light-cycles-4', false);
}, 120_000);
