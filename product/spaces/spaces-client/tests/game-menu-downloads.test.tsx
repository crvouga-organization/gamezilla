import { afterEach, expect, test } from 'bun:test';
import { installForegroundWork } from '@platform/clock-shared/foreground-work';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameOutline } from '@product/spaces-client/game-registry-source';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { GAME_ID, mountSpaceGames, readyGame } from './space-games-menu';

afterEach(cleanup);

function outlineRecordingDownloads() {
  const downloads: string[] = [];
  const outline: GameOutline = {
    id: GAME_ID,
    title: 'Crate Puzzle',
    players: 1,
    bots: false,
    preloadMenu: () => {
      downloads.push(GAME_ID);
      return Promise.resolve();
    },
  };
  return { downloads, outlines: [outline] };
}

const tile = (): HTMLElement => screen.getByTestId(Handles.gameMenu(GAME_ID));

test('a pick made before its game is downloaded starts the menu download, not the game', async () => {
  const { downloads, outlines } = outlineRecordingDownloads();
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(),
    outlines,
  });
  expect(downloads).toEqual([]);
  fireEvent.click(tile());
  await waitFor(() => expect(tile().getAttribute('aria-busy')).toBe('true'));
  expect(downloads).toEqual([GAME_ID]);
  expect(mounted.room.selections).toEqual([]);
});

test('a link to a game starts the menu download while the game is still coming', async () => {
  const { downloads, outlines } = outlineRecordingDownloads();
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(),
    outlines,
    search: `?game=${GAME_ID}`,
  });
  await waitFor(() =>
    expect(screen.getByTestId(Handles.spaceLoading)).toBeTruthy()
  );
  expect(downloads).toEqual([GAME_ID]);
  expect(mounted.room.selections).toEqual([]);
});

test('opening the list and leaving without a pick downloads no menu, even after a long quiet look', async () => {
  const { downloads, outlines } = outlineRecordingDownloads();
  const { clock, timers } = createHarnessClock();
  const work = installForegroundWork(clock, timers, () => undefined);
  try {
    const mounted = await mountSpaceGames({
      online: true,
      game: readyGame(),
      outlines,
    });
    mounted.setGames([readyGame()]);
    flush();
    for (let turn = 0; turn < 10; turn += 1) clock.advance(2_000);
    expect(mounted.room.selections).toEqual([]);
    mounted.view.unmount();
    expect(downloads).toEqual([]);
  } finally {
    work.dispose();
  }
});

test('nothing downloads without a connection, however a game is opened', async () => {
  const { downloads, outlines } = outlineRecordingDownloads();
  const mounted = await mountSpaceGames({
    online: true,
    originPhase: 'unavailable',
    game: readyGame(),
    outlines,
  });
  fireEvent.pointerDown(tile());
  fireEvent.click(tile());
  await waitFor(() => expect(tile().getAttribute('aria-busy')).toBe('true'));
  mounted.setGames([readyGame()]);
  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(downloads).toEqual([]);
});

test('a first visitor who has not reached the server yet still downloads on the press', async () => {
  const { downloads, outlines } = outlineRecordingDownloads();
  await mountSpaceGames({
    online: true,
    originPhase: 'not-asked-yet',
    game: readyGame(),
    outlines,
  });
  fireEvent.pointerDown(tile());
  await waitFor(() => expect(downloads).toEqual([GAME_ID]));
});
