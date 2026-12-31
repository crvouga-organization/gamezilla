import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type {
  CompanionRemark,
  GameCompanion,
} from '@platform/turn-game-shared/game-companion';
import { Observation } from '@platform/ui-evidence-client/testing';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { MultiplayerScreen } from '@product/game-menu-client/shared-game-screens';
import { defineGame } from '@product/game-session-shared/game-definition';
import type { JSX } from '@solidjs/web';
import { Errored, Loading } from 'solid-js';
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

function isPreloadError(error: unknown): boolean {
  return error instanceof Error && error.message === CSS_PRELOAD_ERROR;
}

async function mountMainMenu(
  MainMenu: (props: { onBackToGames: () => void }) => JSX.Element
): Promise<{
  readonly caught: readonly unknown[];
  readonly unmount: () => void;
}> {
  const caught: unknown[] = [];
  const view = renderWithI18n(() => (
    <Errored
      fallback={(error) => {
        caught.push(error());
        return <Observation testId="boundary" />;
      }}
    >
      <Loading fallback={<Observation testId="loading" />}>
        {MainMenu({ onBackToGames: () => undefined })}
      </Loading>
    </Errored>
  ));
  await view.findByTestId('boundary', undefined, { timeout: 15_000 });
  return { caught, unmount: view.unmount };
}

test('a failed offline board-asset preload does not reject MainMenu and warms once back online', async () => {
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

  const first = await mountMainMenu((props) => (
    <game.MainMenu onBackToGames={props.onBackToGames} />
  ));
  expect(attempts).toBe(1);
  expect(first.caught.some(isPreloadError)).toBe(false);
  first.unmount();

  failPreload = false;
  const second = await mountMainMenu((props) => (
    <game.MainMenu onBackToGames={props.onBackToGames} />
  ));
  await Promise.resolve();
  expect(attempts).toBe(2);
  expect(second.caught.some(isPreloadError)).toBe(false);
  second.unmount();

  const third = await mountMainMenu((props) => (
    <game.MainMenu onBackToGames={props.onBackToGames} />
  ));
  await Promise.resolve();
  expect(attempts).toBe(2);
  third.unmount();
}, 30_000);

test("preparing a game's menu also prepares its match screen", async () => {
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

test('a slow board download leaves the game menu available', async () => {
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

  const prepared = game.preloadMenu();
  try {
    const view = await mountMainMenu(game.MainMenu);
    expect(attempts).toBe(1);
    view.unmount();
  } finally {
    assets.resolve();
    await prepared;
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
