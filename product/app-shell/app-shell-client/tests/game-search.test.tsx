import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { QuickPlayGames } from '@product/app-shell-client/quick-play-games';
import { useGamesFound } from '@product/quick-play-client/game-search';
import { untrack } from 'solid-js';

function search(query: string): readonly string[] {
  let found: readonly string[] = [];
  function Probe() {
    const matches = useGamesFound(() => query);
    found = untrack(matches).map(({ game, starts }) => `${game.id}:${starts}`);
    return null;
  }
  renderWithI18n(() => (
    <QuickPlayGames>
      <Probe />
    </QuickPlayGames>
  )).unmount();
  return found;
}

test.each([
  ['chess', ['chess:computer']],
  ['  CHÉSS ', ['chess:computer']],
  ['che', ['chess:computer']],
  ['Connect Four', ['connect-four:computer']],
  ['four con', ['connect-four:computer']],
  ['connect 4', ['connect-four:computer']],
  ['Battleship', ['battleship:computer']],
  ['Hearts', ['hearts:computer']],
  ['cards', ['hearts:computer']],
  ['Pong', ['pong:computer']],
  ['Quoridor', ['quoridor:computer']],
  ['classic quoridor', ['quoridor:computer']],
  ['quoridor 4', ['quoridor-four:computer']],
  ['Four-Player Quoridor', ['quoridor-four:computer']],
  ['Quoridor: King of the Hill', ['quoridor-hill:computer']],
  ['king hill', ['quoridor-hill:computer']],
  ['Word Tiles', ['word-tiles:computer']],
  ['Word Tiles for three', ['word-tiles-3:computer']],
  ['Word Tiles for four', ['word-tiles-4:computer']],
  ['words for three', ['word-tiles-3:computer']],
  ['word tiles 4', ['word-tiles-4:computer']],
  ['light cycles', ['light-cycles:computer']],
  ['light cycles duel', ['light-cycles:computer']],
  ['Light Cycles Trio', ['light-cycles-3:computer']],
  ['trails trio', ['light-cycles-3:computer']],
  ['light cycles quad', ['light-cycles-4:computer']],
  ['word tiles 3 puzzle', []],
  ['sokoban', ['sokoban:puzzle']],
  ['Numberlink', ['numberlink:puzzle']],
  ['chess puzzles', ['chess:puzzle']],
  [
    'puz',
    [
      'chess:puzzle',
      'word-tiles:puzzle',
      'sokoban:puzzle',
      'numberlink:puzzle',
    ],
  ],
])('searching for %p finds %p', (query, found) => {
  expect(search(query)).toEqual(found);
});

test.each(['', ' ', 'c', '!', 'jordan', 'chess jordan', 'connect four puzzle'])(
  'searching for %p names no game',
  (query) => {
    expect(search(query)).toEqual([]);
  }
);
