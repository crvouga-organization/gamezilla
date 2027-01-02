import { afterEach, expect, test } from 'bun:test';
import type { GameOutline } from '@product/spaces-client/game-registry-source';
import { capabilityIdsMap } from '@product/spaces-shared/capability';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  GAME_ID,
  MODE_ID,
  mountSpaceGames,
  OTHER_MODE_ID,
  readyGame,
} from './space-games-menu';

afterEach(cleanup);

const OTHER_ID = 'tile-puzzle';
const OUTLINES: readonly GameOutline[] = [
  {
    id: GAME_ID,
    title: 'Crate Puzzle',
    players: 1,
    bots: false,
    capabilities: capabilityIdsMap(['puzzle-packs']),
    actions: [{ kind: 'puzzle-packs', screen: MODE_ID, featured: true }],
  },
  {
    id: OTHER_ID,
    title: 'Tile Bot',
    players: 2,
    bots: true,
    capabilities: capabilityIdsMap(['vs-bot']),
    actions: [{ kind: 'vs-bot', screen: OTHER_MODE_ID }],
  },
];

function downloadedGames(): readonly GameClientDefinition[] {
  return [
    readyGame(MODE_ID),
    { ...readyGame(OTHER_MODE_ID), id: OTHER_ID, title: 'Tile Bot' },
  ];
}

const tile = (modeId: string): HTMLElement =>
  screen.getByTestId(Handles.spaceMode(modeId));

test('the modes of a space show before any game is downloaded and stay put once they are', async () => {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(MODE_ID),
    outlines: OUTLINES,
  });
  const before = [tile(MODE_ID), tile(OTHER_MODE_ID)];
  mounted.setGames(downloadedGames());
  flush();
  const after = [tile(MODE_ID), tile(OTHER_MODE_ID)];
  expect(after.every((each, index) => each === before[index])).toBe(true);
  expect(mounted.room.selections).toEqual([]);
});

test('a mode picked before plugins download is marked busy and opens once they arrive', async () => {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(MODE_ID),
    outlines: OUTLINES,
  });
  fireEvent.click(tile(MODE_ID));
  await waitFor(() =>
    expect(tile(MODE_ID).getAttribute('aria-busy')).toBe('true')
  );
  fireEvent.click(tile(OTHER_MODE_ID));
  await waitFor(() =>
    expect(tile(OTHER_MODE_ID).getAttribute('aria-busy')).toBe('true')
  );
  expect(tile(MODE_ID).getAttribute('aria-busy')).toBeNull();
  expect(mounted.room.selections).toEqual([]);

  mounted.setGames(downloadedGames());
  await waitFor(() => expect(mounted.room.selections).toEqual([OTHER_ID]));
  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(mounted.outerErrors).toEqual([]);
});

test('a mode deep link shows loading, never the mode list, until plugins download', async () => {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(MODE_ID),
    outlines: OUTLINES,
    search: `?mode=${MODE_ID}&game=${GAME_ID}`,
  });
  await waitFor(() =>
    expect(screen.getByTestId(Handles.spaceLoading)).toBeTruthy()
  );
  expect(screen.queryByTestId(Handles.spaceMode(MODE_ID))).toBeNull();
  mounted.setGames(downloadedGames());
  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(screen.queryByTestId(Handles.spaceLoading)).toBeNull();
  expect(mounted.room.selections).toEqual([GAME_ID]);
});
