import { afterEach, beforeAll, expect, test } from 'bun:test';
import { useGamesNamed } from '@libs/runtime-client-ts/search-with-games';
import { SearchScreenView } from '@libs/search-client-ts/search-screen-view';
import {
  type QuickPlayGame,
  QuickPlayGamesContext,
} from '@libs/spaces-client-ts/quick-play-games';
import { prefetchDeferred } from '@pkgs/async-root-shared-ts/deferred';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

beforeAll(prefetchDeferred);
afterEach(cleanup);

const GAMES: readonly QuickPlayGame[] = [
  {
    id: 'draughts',
    name: 'Draughts',
    alsoCalled: 'checkers',
    kinds: ['computer', 'person', 'puzzle'],
  },
];
const PHONE = { width: 390, height: 844 };

function Searched(props: {
  readonly query: string;
  readonly onPlay: (game: string, kind: string) => void;
}): JSX.Element {
  const games = useGamesNamed(
    () => props.query,
    (game, kind) => props.onPlay(game, kind)
  );
  return (
    <SearchScreenView
      query={props.query}
      recentQueries={[]}
      games={games()}
      search={{
        searching: false,
        needsConnection: false,
        failed: false,
        results: [],
      }}
      renderUserRow={() => null}
      onQueryChange={() => undefined}
      onSelectRecent={() => undefined}
      onClearRecent={() => undefined}
    />
  );
}

function search(query: string): string[] {
  const time = createHarnessClock();
  const played: string[] = [];
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={PHONE} collection={PHONE}>
        <QuickPlayGamesContext value={() => GAMES}>
          <Searched
            query={query}
            onPlay={(game, kind) => played.push(`${game}:${kind}`)}
          />
        </QuickPlayGamesContext>
      </TaskContext>
    </ClockProvider>
  ));
  return played;
}

test('a game answers its own name, one press from the computer or a person', () => {
  const played = search('draughts');
  fireEvent.click(screen.getByTestId('game-found-draughts'));
  fireEvent.click(
    screen.getByRole('button', { name: 'Find a person to play Draughts' })
  );
  expect(played).toEqual(['draughts:computer', 'draughts:person']);
  expect(screen.getByText('No people by that name.')).toBeVisible();
  expect(screen.queryByText('No people found')).toBeNull();
});

test('puzzles are found with their game', () => {
  const played = search('draughts puzzle');
  fireEvent.click(screen.getByTestId('game-found-draughts'));
  expect(played).toEqual(['draughts:puzzle']);
  expect(
    screen.queryByRole('button', { name: 'Find a person to play Draughts' })
  ).toBeNull();
});

test('a search that names no game says nobody was found', () => {
  search('zzz');
  expect(screen.queryByTestId('game-found')).toBeNull();
  expect(screen.getByText('No people found')).toBeVisible();
});
