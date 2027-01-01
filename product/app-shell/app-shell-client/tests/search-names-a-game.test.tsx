import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { QuickPlayGames } from '@product/app-shell-client/quick-play-games';
import { useGamesNamed } from '@product/app-shell-client/search-with-games';
import {
  markWritten,
  storedText,
} from '@product/moderation-shared/user-written';
import {
  type QuickPlayGame,
  QuickPlayGamesContext,
} from '@product/quick-play-client/quick-play-games';
import {
  SearchScreenView,
  type SearchScreenViewProps,
} from '@product/search-client/search-screen-view';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

afterEach(cleanup);

const GAMES: readonly QuickPlayGame[] = [
  {
    id: 'draughts',
    name: 'Draughts',
    alsoCalled: 'checkers',
    goal: 'Capture the other pieces.',
    kinds: ['computer', 'person', 'puzzle'],
  },
];
const PHONE = { width: 390, height: 844 };

function Searched(props: {
  readonly query: string;
  readonly onHistory?: (() => void) | undefined;
  readonly onPlay: (game: string, kind: string) => void;
  readonly search?: Partial<SearchScreenViewProps['search']>;
}): JSX.Element {
  const games = useGamesNamed(
    () => props.query,
    (game, kind) => props.onPlay(game, kind)
  );
  return (
    <SearchScreenView
      query={props.query}
      onHistory={props.onHistory}
      recentQueries={[]}
      games={games()}
      search={{
        searching: false,
        needsConnection: false,
        failed: false,
        results: [],
        ...props.search,
      }}
      renderUserRow={(user) => storedText(user.username)}
      onQueryChange={() => undefined}
      onSelectRecent={() => undefined}
      onClearRecent={() => undefined}
    />
  );
}

function search(query: string, onHistory?: () => void): string[] {
  const time = createHarnessClock();
  const played: string[] = [];
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={PHONE} collection={PHONE}>
        <QuickPlayGamesContext value={() => GAMES}>
          <Searched
            query={query}
            onHistory={onHistory}
            onPlay={(game, kind) => played.push(`${game}:${kind}`)}
          />
        </QuickPlayGamesContext>
      </TaskContext>
    </ClockProvider>
  ));
  return played;
}

test('empty search on a phone opens personal history without starting a game', () => {
  let opened = false;
  const played = search('', () => {
    opened = true;
  });
  fireEvent.click(screen.getByRole('button', { name: 'My games and stats' }));
  expect(opened).toBe(true);
  expect(played).toEqual([]);
});

test('a game answers its own name, one press from a bot, a person or a puzzle', () => {
  const played = search('draughts');
  fireEvent.click(screen.getByTestId('game-found-draughts'));
  fireEvent.click(
    screen.getByRole('button', { name: 'Find match · Draughts' })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Puzzle · Draughts' }));
  expect(played).toEqual([
    'draughts:computer',
    'draughts:person',
    'draughts:puzzle',
  ]);
  expect(screen.getByText('No people by that name.')).toBeVisible();
  expect(screen.queryByText('No people found')).toBeNull();
});

test('puzzles are found with their game', () => {
  const played = search('draughts puzzle');
  fireEvent.click(screen.getByTestId('game-found-draughts'));
  expect(played).toEqual(['draughts:puzzle']);
  expect(
    screen.queryByRole('button', { name: 'Find match · Draughts' })
  ).toBeNull();
});

test('a search that names no game says nobody was found', () => {
  search('zzz');
  expect(screen.queryByTestId('game-found')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('No people found');
});

test('on a short screen all four puzzle matches and saved people scroll together below the search field', async () => {
  const time = createHarnessClock();
  const size = { width: 844, height: 390 };
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={size} collection={size}>
        <QuickPlayGames>
          <Searched
            query="puzzle"
            onPlay={() => undefined}
            search={{
              needsConnection: true,
              rateLimited: true,
              results: [
                {
                  userId: 'u1',
                  username: markWritten('username', 'puzzle_fan'),
                  avatarConfig: null,
                },
              ],
            }}
          />
        </QuickPlayGames>
      </TaskContext>
    </ClockProvider>
  ));
  const results = await screen.findByTestId(Handles.searchResults);
  const body = results.closest('[data-component="ScreenBodyScrollView"]');
  expect(body).not.toBeNull();
  expect(
    container.querySelectorAll('[data-component="ScreenBodyScrollView"]')
  ).toHaveLength(1);
  expect(body?.contains(screen.getByRole('searchbox'))).toBe(false);
  expect(body?.contains(screen.getByTestId('game-found-numberlink'))).toBe(
    true
  );
  expect(body?.contains(screen.getByText('puzzle_fan'))).toBe(true);
  expect(body?.contains(screen.getByTestId(Handles.searchOfflineResults))).toBe(
    true
  );
  expect(screen.queryByTestId('search-rate-limited')).toBeNull();
  expect(screen.getByRole('heading', { name: 'People' })).toBeVisible();
});
