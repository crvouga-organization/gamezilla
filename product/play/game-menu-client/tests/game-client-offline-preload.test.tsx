import { expect, test } from 'bun:test';
import type {
  CompanionRemark,
  GameCompanion,
} from '@platform/turn-game-shared/game-companion';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { MultiplayerScreen } from '@product/game-menu-client/shared-game-screens';
import { defineGame } from '@product/game-session-shared/game-definition';
import {
  content,
  contentFrame,
  history,
  parts,
  plain,
  rules,
  turnAutomation,
} from './game-client-contract-fixtures';

const NO_REMARK: CompanionRemark = {
  topic: 'quiet',
  minimumTurns: 1,
  tone: 'guide',
  mood: 'calm',
  lines: ['…'],
};

const QUIET_COMPANION: GameCompanion = {
  review: () => ({ total: 0, think: () => true, next: () => null }),
  suggest: () => null,
  greet: () => NO_REMARK,
  watch: () => [],
  outlook: () => NO_REMARK,
  reading: () => ({ message: '', mood: 'calm' }),
  recap: () => ({ message: '', mood: 'calm' }),
};

const CSS_PRELOAD_ERROR =
  'Unable to preload CSS for https://app.example/assets/direction-pad-ZtL8uR6k.css';

test('a failed offline board-asset preload does not reject preloadMenu and retries once back online', async () => {
  let failPreload = true;
  let attempts = 0;
  const game = defineGameClient({
    shared: defineGame({ id: 'crate-puzzle-offline', puzzlePacks: content }),
    title: 'Crate Puzzle',
    caption: 'Push crates onto goals',
    subtitle: () => 'Push every crate onto a goal, one at a time.',
    loadBoardAssets: async () => {
      attempts += 1;
      if (failPreload) throw new Error(CSS_PRELOAD_ERROR);
    },
    puzzlePacks: { cues: () => [], Player: () => null, frame: contentFrame },
  });

  await expect(game.preloadMenu()).resolves.toBeUndefined();
  expect(attempts).toBe(1);

  failPreload = false;
  await expect(game.preloadMenu()).resolves.toBeUndefined();
  expect(attempts).toBe(2);

  await expect(game.preloadMenu()).resolves.toBeUndefined();
  expect(attempts).toBe(2);
}, 30_000);

test('preparing a game also prepares its match screen', async () => {
  const game = defineGameClient({
    ...parts,
    shared: defineGame({
      rules,
      turnAutomation,
      capabilities: {
        history,
        matchmaking: {
          namespace: 'race/',
          notice: { side: (side) => side, ending: () => undefined },
        },
      },
    }),
  });
  await game.preloadMenu();
  expect(MultiplayerScreen.isLoaded?.()).toBe(true);
}, 30_000);

test('a slow board download deduplicates concurrent preloads', async () => {
  const assets = Promise.withResolvers<void>();
  let attempts = 0;
  const game = defineGameClient({
    shared: defineGame({ id: 'slow-board', puzzlePacks: content }),
    title: 'Slow board',
    caption: 'Push crates onto goals',
    subtitle: () => 'Push every crate onto a goal, one at a time.',
    loadBoardAssets: () => {
      attempts += 1;
      return assets.promise;
    },
    puzzlePacks: { cues: () => [], Player: () => null, frame: contentFrame },
  });

  const first = game.preloadMenu();
  const second = game.preloadMenu();
  try {
    expect(attempts).toBe(1);
  } finally {
    assets.resolve();
    await Promise.all([first, second]);
  }
}, 30_000);

test('the code that gives hints is fetched once, and again after it was lost', async () => {
  let fetched = 0;
  const { presentation } = defineGameClient({
    ...parts,
    shared: plain,
    presentation: {
      ...parts.presentation,
      companion: async () => {
        fetched += 1;
        if (fetched === 1) throw new TypeError('Failed to fetch');
        return QUIET_COMPANION;
      },
    },
  });
  await expect(presentation.companion?.()).rejects.toThrow('Failed to fetch');
  expect(await presentation.companion?.()).toBe(QUIET_COMPANION);
  expect(await presentation.companion?.()).toBe(QUIET_COMPANION);
  expect(fetched).toBe(2);
});
