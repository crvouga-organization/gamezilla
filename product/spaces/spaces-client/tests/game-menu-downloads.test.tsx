import { afterEach, expect, test } from 'bun:test';
import { installForegroundWork } from '@platform/clock-shared/foreground-work';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameOutline } from '@product/spaces-client/game-registry-source';
import { capabilityIdsMap } from '@product/spaces-shared/capability';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  GAME_ID,
  MODE_ID,
  mountSpaceGames,
  readyGame,
} from './space-games-menu';

afterEach(cleanup);

function outlineRecordingDownloads() {
  const downloads: string[] = [];
  const outline: GameOutline = {
    id: GAME_ID,
    title: 'Crate Puzzle',
    players: 1,
    bots: false,
    capabilities: capabilityIdsMap(['puzzle-packs']),
    preloadMenu: () => {
      downloads.push(GAME_ID);
      return Promise.resolve();
    },
  };
  return { downloads, outlines: [outline] };
}

const tile = (): HTMLElement => screen.getByTestId(Handles.spaceMode(MODE_ID));

test('a mode pick made before plugins download starts the preload, not the game', async () => {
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

test('a deep link to a mode starts the preload while plugins are still coming', async () => {
  const { downloads, outlines } = outlineRecordingDownloads();
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(),
    outlines,
    search: `?mode=${MODE_ID}&game=${GAME_ID}`,
  });
  await waitFor(() =>
    expect(screen.getByTestId(Handles.spaceLoading)).toBeTruthy()
  );
  expect(downloads).toEqual([GAME_ID]);
  expect(mounted.room.selections).toEqual([]);
});

test('opening the mode list and leaving without a pick downloads nothing', async () => {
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

test('nothing downloads without a connection, however a mode is opened', async () => {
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
