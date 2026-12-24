import { clockLeftMs } from '@product/game-matchmaking-shared/multiplayer-clock';
import type { ClockSpeed } from '@product/game-matchmaking-shared/time-control';
import { enqueueMultiplayerAvailability } from '@product/game-matchmaking-upkeep-shared/multiplayer-availability';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';
import { multiplayerFixture } from './multiplayer-fixtures-core';
import { multiplayerView } from './multiplayer-reads';
import { runScheduledSweep } from './multiplayer-time';

const CLOCK_CHOICE_OF_SPEED: Readonly<Record<ClockSpeed, string>> = {
  bullet: '1+0',
  blitz: '5+0',
  rapid: '10+0',
  classical: '30+0',
  daily: '1d',
};

export function clockChoiceOfSpeed(speed: string): string {
  const found = Object.entries(CLOCK_CHOICE_OF_SPEED).find(
    ([named]) => named === speed
  );
  if (found === undefined) throw new Error(`Unknown speed ${speed}`);
  return found[1];
}

export const setMultiplayerAvailability = scenarioAction({
  name: 'setMultiplayerAvailability',
  act: async (s, actor: string, gameId: string, available: boolean) => {
    await multiplayerFixture(s, actor, async (tx, env) => {
      await enqueueMultiplayerAvailability(tx, {
        gameId,
        available,
        nowMs: env.now().getTime(),
        createId: env.createId,
      });
      return [];
    });
    await runScheduledSweep(s);
  },
});

export async function multiplayerPauseShown(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  await bringToFront(s, actor);
  return (await actorUi(s, actor)).get('multiplayer-paused').isVisible();
}

export async function multiplayerClockSeconds(
  s: ProductHarness,
  actor: string
) {
  const game = (await multiplayerView(s, actor)).game;
  if (game === null) throw new Error('The multiplayer board is missing.');
  const now = s.harness.clock.now();
  return {
    white: Math.ceil(clockLeftMs(game, 'white', now) / 1000),
    black: Math.ceil(clockLeftMs(game, 'black', now) / 1000),
  };
}

export async function multiplayerCanLeave(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  await bringToFront(s, actor);
  const ui = await actorUi(s, actor);
  return (
    (await ui.get(Handles.navBack).isVisible()) ||
    (await ui.get(Handles.spaceBackToSpaces).isVisible()) ||
    (await ui.get(Handles.spaceClose).isVisible())
  );
}
