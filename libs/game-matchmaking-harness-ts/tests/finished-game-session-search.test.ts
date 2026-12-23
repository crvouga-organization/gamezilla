import { expect, test } from 'bun:test';
import { openFindingAnOpponent } from '@libs/game-matchmaking-harness-ts/opponent-seeking';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { partialProductHarness } from './partial-harness-fixture';

// regression: finished-game-session-result-covers-search
function searchHarnessFor(ui: unknown) {
  const alice = {
    ui,
    currentPath: () => Promise.resolve('/space/friday'),
    sessionToken: () => Promise.resolve(null),
    memberId: () => Promise.resolve(null),
  };
  return partialProductHarness({
    actors: new Map([['alice', alice]]),
    harness: {
      client: () => Promise.resolve({}),
      composition: { app: { turnGames: { games: [] } } },
    },
    session: {
      waitForIdle: () => Promise.resolve(),
      advanceTime: () => Promise.resolve(),
      scheduler: { virtual: true, starvedAdvances: () => 0 },
      ports: { clock: { now: () => 0 } },
    },
  });
}

test.each(['already open', 'opens at Back'])(
  'Alice dismisses the result (%s) before leaving the finished board to find an opponent',
  async (arrival) => {
    let place = 'board';
    let result = arrival === 'already open' ? 'open' : 'pending';
    const taps: string[] = [];
    const multiplayer = Handles.gameChoice('multiplayer');
    const ui = {
      get: (id: string) => ({
        isVisible: () => {
          if (id === 'game-result-close')
            return Promise.resolve(result === 'open');
          if (id === 'game-session-content' || id === Handles.navBack)
            return Promise.resolve(place === 'board');
          if (id === multiplayer) return Promise.resolve(place === 'choices');
          return Promise.resolve(
            id === 'multiplayer-screen' && place === 'search'
          );
        },
        layout: () => Promise.resolve(null),
        attribute: () => Promise.resolve('idle'),
        tap: () => {
          if (id === Handles.navBack && result === 'pending') result = 'open';
          if (result !== 'closed' && id !== 'game-result-close')
            return Promise.reject(
              new Error(
                'node nav-back tap: centre (30,28) hits ModalScrim < GameResultDialog'
              )
            );
          taps.push(id);
          if (id === 'game-result-close') result = 'closing';
          if (id === Handles.navBack) place = 'choices';
          if (id === multiplayer) place = 'search';
          return Promise.resolve();
        },
        expect: {
          hidden: () =>
            new Promise<void>((resolve) => {
              expect([id, result]).toEqual(['game-result-close', 'closing']);
              result = 'closed';

              resolve();
            }),
        },
      }),
    };
    const s = searchHarnessFor(ui);
    await Promise.resolve(openFindingAnOpponent.act(s, 'alice', 'any-game'));
    expect(taps).toEqual(['game-result-close', Handles.navBack, multiplayer]);
    expect(place).toBe('search');
  }
);
