import { expect, test } from 'bun:test';
import { joinGameSessionsAsGuest } from '@libs/game-session-harness-ts/game-session-lineup';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { fakeProductHarness } from './fake-product-harness';

function wordTilesUi(opened: string[], taps: string[], joined: boolean) {
  return {
    get: (handle: string) => ({
      isVisible: () =>
        Promise.resolve(
          opened.length > 0 &&
            joined &&
            (handle === Handles.spaceActive ||
              handle === 'game-session-content')
        ),
      text: () => Promise.resolve(null),
      layout: () => Promise.resolve(null),
      tap: () => {
        taps.push(handle);
        return Promise.resolve();
      },
      expect: {
        hidden: () => Promise.resolve(),
        visible: () => Promise.reject(new Error('Join is absent')),
      },
    }),
    snapshotHtml: () =>
      Promise.resolve(
        joined
          ? '<main data-screen="game-sessions-home"></main>'
          : '<main data-screen="space-join"></main>'
      ),
  };
}

function wordTilesSpace(joined: boolean) {
  const link = '/space/alice';
  const opened: string[] = [];
  const taps: string[] = [];
  const ui = wordTilesUi(opened, taps, joined);
  const bob = {
    ui,
    openLink: (path: string) =>
      new Promise<void>((resolve) => {
        opened.push(path);

        resolve();
      }),
    browser: {
      currentUrl: () => Promise.resolve('https://game.test/space/alice'),
    },
  };
  const alice = { currentPath: () => Promise.resolve(link) };
  const s = fakeProductHarness({
    actors: new Map<string, typeof alice | typeof bob>([
      ['alice', alice],
      ['bob', bob],
    ]),
    session: {
      ports: { ui: { kind: 'solid-dom' } },
      scheduler: { virtual: true, starvedAdvances: () => 0 },
      advanceTime: () => Promise.resolve(),
      waitForIdle: () => Promise.resolve(),
    },
  });
  return {
    enter: () =>
      Promise.resolve(
        joinGameSessionsAsGuest.act(s, 'word-tiles', 'alice', 'bob')
      ),
    opened,
    taps,
  };
}

// regression: word-tiles-game-session-space-entry
test('Bob opening the Word Tiles space without an invitation verdict reports his screen before any Join', async () => {
  const { enter, opened, taps } = wordTilesSpace(false);
  await expect(enter()).rejects.toThrow(
    'bob opening the link (last saw no invitation outcome) at https://game.test/space/alice (screen: space-join)'
  );
  expect(opened).toEqual(['/space/alice']);
  expect(taps).toEqual([]);
});

test('Bob continues to Word Tiles when the space link takes him straight inside', async () => {
  const { enter, opened, taps } = wordTilesSpace(true);
  await expect(enter()).resolves.toBeUndefined();
  expect(opened).toEqual(['/space/alice']);
  expect(taps).toEqual([]);
});
