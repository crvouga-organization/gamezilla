import { expect, test } from 'bun:test';
import { activateControlWithKeyboard } from '@libs/game-matchmaking-harness-ts/multiplayer-keyboard';
import { partialProductHarness } from './partial-harness-fixture';

// regression: multiplayer-keyboard-pressed-rematch-before-result-reveal
test('keyboard activation waits for a delayed rematch control to become visible before pressing Enter', async () => {
  let visible = false;
  const events: string[] = [];
  const ui = {
    get: (id: string) => ({
      wait: (condition: string) => {
        events.push(`wait:${id}:${condition}`);
        if (id === 'multiplayer-offer-rematch' && condition === 'visible') {
          visible = true;
        }
        return Promise.resolve();
      },
      key: (key: string) =>
        new Promise<void>((resolve) => {
          if (!visible) throw new Error(`${id} is not visible yet`);
          events.push(`key:${id}:${key}`);

          resolve();
        }),
    }),
  };
  const harness = partialProductHarness({
    session: {
      scheduler: { virtual: true },
      waitForIdle: () => Promise.resolve(undefined),
    },
    actors: new Map([['alice', { ui }]]),
  });

  await activateControlWithKeyboard(
    harness,
    'alice',
    'multiplayer-offer-rematch'
  );

  expect(events).toEqual([
    'wait:multiplayer-offer-rematch:visible',
    'key:multiplayer-offer-rematch:enter',
  ]);
});
