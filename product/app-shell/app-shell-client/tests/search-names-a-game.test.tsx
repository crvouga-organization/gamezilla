import { afterEach, expect, spyOn, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { InteractionHost } from '@platform/ui-semantic-client/semantic-page';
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
  readonly onPlay: (game: string, kind: string) => void;
  readonly search?: Partial<SearchScreenViewProps['search']>;
  readonly explore?: JSX.Element;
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
      explore={props.explore}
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

function search(query: string, explore?: () => JSX.Element): string[] {
  const time = createHarnessClock();
  const played: string[] = [];
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <InteractionHost scope="simulation">
        <TaskContext scope="content" viewport={PHONE} collection={PHONE}>
          <QuickPlayGamesContext value={() => GAMES}>
            <Searched
              query={query}
              explore={explore?.()}
              onPlay={(game, kind) => played.push(`${game}:${kind}`)}
            />
          </QuickPlayGamesContext>
        </TaskContext>
      </InteractionHost>
    </ClockProvider>
  ));
  return played;
}

test.each(['', '  ', 'd'])(
  'a short query %j offers only lookup without opening the Games catalogue',
  (query) => {
    const played = search(query);
    expect(screen.getByRole('searchbox')).toHaveValue(query);
    expect(screen.queryByTestId('browse-games')).toBeNull();
    expect(screen.queryByTestId('game-found')).toBeNull();
    expect(screen.queryByTestId('open-personal-history')).toBeNull();
    expect(played).toEqual([]);
  }
);

test('an empty search shows what there is to explore, mounted once and read where changes reach it', () => {
  const warn = spyOn(console, 'warn');
  const error = spyOn(console, 'error');
  let mounted = 0;
  const Hub = (): JSX.Element => {
    mounted += 1;
    return <p>{'Open spaces'}</p>;
  };
  try {
    search('', () => <Hub />);
    expect(screen.getByText('Open spaces')).toBeVisible();
    expect(screen.queryByText(/^Search for people/)).toBeNull();
    expect(mounted).toBe(1);
    const logs = [...warn.mock.calls, ...error.mock.calls].flat().map(String);
    expect(
      logs.filter((line) => line.includes('STRICT_READ_UNTRACKED'))
    ).toEqual([]);
  } finally {
    warn.mockRestore();
    error.mockRestore();
  }
});

test('a game takes one row and only offers alternative modes on request', async () => {
  const played = search('draughts');
  const play = screen.getByTestId('game-found-draughts');
  const more = screen.getByRole('button', {
    name: 'More ways to play Draughts',
  });
  expect(play).toHaveTextContent('Play a bot');
  expect(screen.queryByText('Find match')).toBeNull();
  expect(screen.queryByText('Puzzle')).toBeNull();
  fireEvent.click(play);
  fireEvent.click(more);
  expect(played).toEqual(['draughts:computer']);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Find match' }));
  fireEvent.click(more);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Puzzle' }));
  expect(played).toEqual([
    'draughts:computer',
    'draughts:person',
    'draughts:puzzle',
  ]);
  expect(screen.getByText('No people by that name.')).toBeVisible();
  expect(screen.queryByText('No games or people found')).toBeNull();
  expect(screen.queryByText('Try another game title or username.')).toBeNull();
});

test('puzzles are found with their game', () => {
  const played = search('draughts puzzle');
  fireEvent.click(screen.getByTestId('game-found-draughts'));
  expect(played).toEqual(['draughts:puzzle']);
  expect(
    screen.queryByRole('button', { name: 'More ways to play Draughts' })
  ).toBeNull();
});

test('a miss announces both kinds of result and one way to change the search', () => {
  search('zz_nobody');
  expect(screen.queryByTestId('game-found')).toBeNull();
  const status = screen.getByRole('status');
  expect(status).toHaveTextContent('No games or people found');
  expect(status).toHaveTextContent('Try another game title or username.');
  expect(screen.queryByText('No people by that name.')).toBeNull();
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
