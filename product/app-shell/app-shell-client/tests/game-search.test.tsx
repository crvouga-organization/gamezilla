import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { QuickPlayGames } from '@product/app-shell-client/quick-play-games';
import { useGamesFound } from '@product/quick-play-client/game-search';

function search(query: string): readonly string[] {
  let found: readonly string[] = [];
  function Probe() {
    found = useGamesFound(() => query)().map(
      ({ game, starts }) => `${game.id}:${starts}`
    );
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
  ['four con', ['connect-four:computer']],
  ['connect 4', ['connect-four:computer']],
  ['cards', ['hearts:computer']],
  ['Quoridor', ['quoridor:computer']],
  ['classic quoridor', ['quoridor:computer']],
  ['quoridor 4', ['quoridor-four:computer']],
  ['king hill', ['quoridor-hill:computer']],
  ['words for three', ['word-tiles-3:computer']],
  ['word tiles 4', ['word-tiles-4:computer']],
  ['light cycles', ['light-cycles:computer']],
  ['light cycles duel', ['light-cycles:computer']],
  ['trails trio', ['light-cycles-3:computer']],
  ['light cycles quad', ['light-cycles-4:computer']],
  ['word tiles 3 puzzle', []],
  ['sokoban', ['sokoban:puzzle']],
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
