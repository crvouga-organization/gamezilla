import { afterEach, expect, test } from 'bun:test';
import type { GameOutline } from '@product/spaces-client/game-registry-source';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { GAME_ID, mountSpaceGames, readyGame } from './space-games-menu';

afterEach(cleanup);

const OTHER_ID = 'tile-puzzle';
const OUTLINES: readonly GameOutline[] = [
  {
    id: GAME_ID,
    title: 'Crate Puzzle',
    players: 1,
    bots: false,
    actions: [{ kind: 'puzzle-packs', screen: 'library', featured: true }],
  },
  { id: OTHER_ID, title: 'Tile Puzzle', players: 1, bots: false },
];

function downloadedGames(): readonly GameClientDefinition[] {
  return [
    {
      ...readyGame(),
      actions: [{ kind: 'puzzle-packs', screen: 'library', featured: true }],
    },
    { ...readyGame(), id: OTHER_ID, title: 'Tile Puzzle' },
  ];
}

const tile = (id: string): HTMLElement =>
  screen.getByTestId(Handles.gameMenu(id));

test('the games of a space show before any is downloaded and stay put once they are', async () => {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(),
    outlines: OUTLINES,
  });
  const before = [tile(GAME_ID), tile(OTHER_ID)];
  mounted.setGames(downloadedGames());
  flush();
  const after = [tile(GAME_ID), tile(OTHER_ID)];
  expect(after.every((each, index) => each === before[index])).toBe(true);
  expect(mounted.room.selections).toEqual([]);
});

test('a game picked before it is downloaded is marked busy and opens once it is', async () => {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(),
    outlines: OUTLINES,
  });
  fireEvent.click(tile(GAME_ID));
  await waitFor(() =>
    expect(tile(GAME_ID).getAttribute('aria-busy')).toBe('true')
  );
  fireEvent.click(tile(OTHER_ID));
  await waitFor(() =>
    expect(tile(OTHER_ID).getAttribute('aria-busy')).toBe('true')
  );
  expect(tile(GAME_ID).getAttribute('aria-busy')).toBeNull();
  expect(mounted.room.selections).toEqual([]);

  mounted.setGames(downloadedGames());
  await waitFor(() => expect(mounted.room.selections).toEqual([OTHER_ID]));
  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(mounted.outerErrors).toEqual([]);
});

test('a shortcut picked before its game is downloaded opens that game once it is', async () => {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(),
    outlines: OUTLINES,
  });
  const shortcut = () =>
    screen.getByTestId(`space-quick-action-${GAME_ID}-library`);
  fireEvent.click(shortcut());
  await waitFor(() =>
    expect(shortcut().getAttribute('aria-busy')).toBe('true')
  );
  expect(mounted.room.selections).toEqual([]);
  mounted.setGames(downloadedGames());
  await waitFor(() => expect(mounted.room.selections).toEqual([GAME_ID]));
});

test('a link to a game shows it opening, never the list, until it is downloaded', async () => {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(),
    outlines: OUTLINES,
    search: `?game=${GAME_ID}`,
  });
  await waitFor(() =>
    expect(screen.getByTestId(Handles.spaceLoading)).toBeTruthy()
  );
  expect(screen.queryByTestId(Handles.gameMenu(GAME_ID))).toBeNull();
  mounted.setGames(downloadedGames());
  await waitFor(() => expect(screen.getByTestId('game-ready')).toBeTruthy());
  expect(screen.queryByTestId(Handles.spaceLoading)).toBeNull();
  expect(mounted.room.selections).toEqual([GAME_ID]);
});
