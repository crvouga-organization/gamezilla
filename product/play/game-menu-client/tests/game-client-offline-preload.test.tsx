import { expect, test } from 'bun:test';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { MultiplayerScreen } from '@product/game-menu-client/shared-game-screens';
import { defineGame } from '@product/game-session-shared/game-definition';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Observation } from '@platform/ui-evidence-client/testing';
import type { JSX } from '@solidjs/web';
import { Errored, Loading } from 'solid-js';
import {
  content,
  contentFrame,
  history,
  parts,
  rules,
  turnAutomation,
} from './game-client-contract-fixtures';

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
    shared: defineGame({ id: 'crate-puzzle-offline', puzzleContent: content }),
    title: 'Crate Puzzle',
    caption: 'Push crates onto goals',
    subtitle: () => 'Push every crate onto a goal, one at a time.',
    loadBoardAssets: async () => {
      attempts += 1;
      if (failPreload) throw new Error(CSS_PRELOAD_ERROR);
    },
    puzzleContent: { cues: () => [], Player: () => null, frame: contentFrame },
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
    shared: defineGame({ id: 'slow-board', puzzleContent: content }),
    title: 'Slow board',
    caption: 'Push crates onto goals',
    subtitle: () => 'Push every crate onto a goal, one at a time.',
    loadBoardAssets: () => {
      attempts += 1;
      return assets.promise;
    },
    puzzleContent: { cues: () => [], Player: () => null, frame: contentFrame },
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
