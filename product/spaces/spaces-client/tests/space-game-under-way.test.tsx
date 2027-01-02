import { afterEach, expect, test } from 'bun:test';
import type { GameOutline } from '@product/spaces-client/game-registry-source';
import { capabilityIdsMap } from '@product/spaces-shared/capability';
import type { GameDefinition, HeldGame } from '@product/spaces-shared/game';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen, waitFor } from '@solidjs/testing-library';
import {
  GAME_ID,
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
    bots: true,
    capabilities: capabilityIdsMap(['vs-bot']),
  },
  {
    id: OTHER_ID,
    title: 'Tile Puzzle',
    players: 1,
    bots: true,
    capabilities: capabilityIdsMap(['vs-bot']),
  },
];

const gameHolding = (held: HeldGame): GameDefinition => ({
  id: 'any-game',
  commandRouters: [],
  eventRouters: [],
  recoverEffects: () => [],
  holdsSpace: () => held,
});

async function openLink(search: string, underWay: string | null) {
  const mounted = await mountSpaceGames({
    online: true,
    game: readyGame(OTHER_MODE_ID),
    outlines: OUTLINES,
    search,
    rules: [gameHolding({ game: underWay, screen: OTHER_MODE_ID })],
  });
  mounted.setGames([
    readyGame(OTHER_MODE_ID),
    { ...readyGame(OTHER_MODE_ID), id: OTHER_ID, title: 'Tile Puzzle' },
  ]);
  return mounted;
}

test('a game to play right away is refused by name while another one its space does not show yet is under way', async () => {
  const mounted = await openLink(`?game=${GAME_ID}&play=computer`, OTHER_ID);
  await waitFor(() =>
    expect(screen.getByTestId('space-still-playing').textContent).toContain(
      'Tile Puzzle'
    )
  );
  expect(mounted.room.selections).toEqual([]);
  expect(screen.queryByTestId(Handles.spaceLoading)).toBeNull();
});

test.each([
  ['the game under way itself', `?game=${GAME_ID}&play=computer`, GAME_ID],
  [
    'a game nobody asked to play yet',
    `?mode=${OTHER_MODE_ID}&game=${GAME_ID}`,
    OTHER_ID,
  ],
  [
    'any game when the app does not know the one under way',
    `?game=${GAME_ID}&play=computer`,
    null,
  ],
])('the space is asked for %s', async (_what, search, underWay) => {
  const mounted = await openLink(search, underWay);
  await waitFor(() => expect(mounted.room.selections).toEqual([GAME_ID]));
});
