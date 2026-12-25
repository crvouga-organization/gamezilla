import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { JourneyGestures } from '../src/journey-types';
import {
  beginMatchCheck,
  monitoredGames,
  verifyMatchCheck,
} from '../src/matchmaking-health';
import { openHarness } from './open-app-harness';

const play = scenarioAction({
  name: 'checkMatch',
  act: async (s, actor: string, gestures: JourneyGestures) => {
    const ui = await actorUi(s, actor);
    await ui.activate?.();
    await gestures(ui);
  },
});
function monitors(s: Awaited<ReturnType<typeof openHarness>>) {
  let n = 0;
  const cleanups: (() => Promise<void>)[] = [];
  function player() {
    const actor = 'player' + String(++n);
    const act = async (_name: string, gestures: JourneyGestures) => {
      await s.apply(play, actor, gestures);
    };
    return {
      act,
      open: async () => {
        await s.apply(signInWithGoogle, actor);
      },
      now: () => s.read((w) => w.harness.clock.now()),
      defer: (key: string, gestures: JourneyGestures) => {
        cleanups.push(() => act(key, gestures));
      },
    };
  }
  return { player, cleanups };
}

for (const game of monitoredGames)
  test(game.rules.id + ' matchmaking health', async () => {
    await using s = await openHarness();
    const { player, cleanups } = monitors(s);
    const match = await beginMatchCheck(game.rules.id, player(), player);
    await verifyMatchCheck(match, 5000);
    for (const cleanup of cleanups) await cleanup();
  }, 90000);

test('matching monitors reject duplicate seats, split games and expired checks', async () => {
  await using s = await openHarness();
  const { player, cleanups } = monitors(s);
  const alice = player();
  const bob = player();
  const first = await beginMatchCheck('chess', alice, player);
  await verifyMatchCheck(first, 5000);
  const second = await beginMatchCheck('chess', bob, player);
  await verifyMatchCheck(second, 5000);
  await expect(
    verifyMatchCheck({ ...second, players: [bob, bob] }, 5000)
  ).rejects.toThrow('did not fill every seat');
  await expect(
    verifyMatchCheck({ ...second, players: [alice, bob] }, 5000)
  ).rejects.toThrow('delivered different matches');
  await expect(
    verifyMatchCheck({ ...second, start: second.start - 5001 }, 5000)
  ).rejects.toThrow('exceeded the matchmaking deadline');
  for (const cleanup of cleanups) await cleanup();
}, 90000);
