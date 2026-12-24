import { expect, test } from 'bun:test';
import { useGamesFound } from '@product/quick-play-client/game-search';
import { QuickPlayGames } from '@product/app-shell-client/quick-play-games';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';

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
