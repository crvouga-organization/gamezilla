import { describe, expect, test } from 'bun:test';
import { MULTIPLAYER_SCREEN } from '@libs/game-matchmaking-harness-ts/multiplayer-places';
import { showGamePuzzleStats } from '@libs/game-session-harness-ts/puzzle-stats-records';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { fakeProductHarness } from './fake-product-harness';

const close = 'game-result-close';
type Screen = 'summary' | 'result' | 'choices' | 'stats';

function resultInOwnSpace(initial: 'summary' | 'result', taps: string[]) {
  let screen: Screen = initial;
  const shows: Record<Screen, readonly string[]> = {
    summary: [Handles.spaceClose, MULTIPLAYER_SCREEN, Handles.navBack, close],
    result: [Handles.spaceClose, MULTIPLAYER_SCREEN, Handles.navBack],
    choices: [Handles.spaceClose, Handles.gameChoice('stats')],
    stats: [Handles.spaceClose, Handles.chessStatsElo],
  };
  const leadsTo: Record<string, Screen> = {
    [close]: 'result',
    [Handles.navBack]: 'choices',
    [Handles.gameChoice('stats')]: 'stats',
  };
  const node = (handle: string) => ({
    isVisible: () => Promise.resolve(shows[screen].includes(handle)),
    layout: () => Promise.resolve(null),
    expect: {
      hidden: () =>
        new Promise<void>((resolve) => {
          expect(shows[screen]).not.toContain(handle);

          resolve();
        }),
    },
    tap: () => {
      taps.push(handle);
      if (screen === 'summary' && handle !== close)
        return Promise.reject(new Error('result is still open'));
      const next = leadsTo[handle];
      if (!shows[screen].includes(handle) || next === undefined)
        return Promise.reject(new Error(`${handle} is not shown`));
      screen = next;
      return Promise.resolve();
    },
  });
  return fakeProductHarness({
    actors: new Map([['alice', { ui: { get: node } }]]),
    session: {
      scheduler: { virtual: true, starvedAdvances: () => 0 },
      advanceTime: () => Promise.resolve(),
      waitForIdle: () => Promise.resolve(),
    },
  });
}

describe("reaching a game's puzzle stats", () => {
  // regression: puzzle-stats-unreachable-from-a-finished-matched-game
  test.each(['summary', 'result'] as const)(
    'leaves the finished match from %s before opening stats',
    async (initial) => {
      const taps: string[] = [];
      await expect(
        showGamePuzzleStats.act(
          resultInOwnSpace(initial, taps),
          'alice',
          'some-game'
        )
      ).resolves.toBeUndefined();
      expect(taps).toEqual([
        ...(initial === 'summary' ? [close] : []),
        Handles.navBack,
        Handles.gameChoice('stats'),
      ]);
    }
  );
});
