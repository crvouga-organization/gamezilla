import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { QuickPlayGames } from '@product/app-shell-client/quick-play-games';
import { useGamesNamed } from '@product/app-shell-client/search-with-games';
import { SearchScreenView } from '@product/search-client/search-screen-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

async function browse(find?: Parameters<typeof useGamesNamed>[2]) {
  const time = createHarnessClock();
  const phone = { width: 320, height: 568 };
  const plays: string[] = [];
  const [query, setQuery] = createSignal('  ');
  function Search() {
    const games = useGamesNamed(
      query,
      (id, kind) => plays.push(`${id}:${kind}`),
      find
    );
    return (
      <SearchScreenView
        query={query()}
        recentQueries={['jordan']}
        games={games()}
        search={{
          searching: false,
          needsConnection: false,
          failed: false,
          results: [],
        }}
        renderUserRow={() => null}
        onQueryChange={setQuery}
        onSelectRecent={setQuery}
        onClearRecent={() => undefined}
      />
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={phone} collection={phone}>
        <QuickPlayGames>
          <Search />
        </QuickPlayGames>
      </TaskContext>
    </ClockProvider>
  ));
  await screen.findByTestId('browse-games');
  return { plays, setQuery };
}

const games = () => screen.getAllByTestId(/^browse-game-/);
function choose(label: string) {
  fireEvent.click(screen.getByText(label));
  flush();
}

test('a blank search explains all ten games without starting a space or losing recent people', async () => {
  const { plays } = await browse();
  expect(games()).toHaveLength(10);
  expect(screen.getByTestId('browse-game-quoridor')).toHaveTextContent(
    'Race to the opposite side'
  );
  expect(screen.getByTestId('browse-game-numberlink')).toHaveTextContent(
    'Join matching numbers'
  );
  expect(screen.getByText('jordan')).toBeVisible();
  expect(plays).toEqual([]);
  fireEvent.click(screen.getByTestId('browse-game-sokoban'));
  fireEvent.click(screen.getByTestId('browse-game-hearts'));
  expect(plays).toEqual(['sokoban:puzzle', 'hearts:computer']);
});

test('every play filter shows only supported games and starts the chosen mode', async () => {
  const { plays } = await browse();
  choose('Online');
  expect(games()).toHaveLength(8);
  expect(screen.queryByTestId('browse-game-numberlink')).toBeNull();
  fireEvent.click(screen.getByTestId('browse-game-light-cycles'));
  choose('Puzzles');
  expect(games()).toHaveLength(4);
  expect(screen.queryByTestId('browse-game-battleship')).toBeNull();
  fireEvent.click(screen.getByTestId('browse-game-word-tiles'));
  choose('Bots');
  expect(games()).toHaveLength(8);
  expect(screen.queryByTestId('browse-game-sokoban')).toBeNull();
  fireEvent.click(screen.getByTestId('browse-game-word-tiles'));
  choose('All games');
  expect(games()).toHaveLength(10);
  expect(plays).toEqual([
    'light-cycles:person',
    'word-tiles:puzzle',
    'word-tiles:computer',
  ]);
});

test('online entries disclose seats and pace before opening match settings', async () => {
  const { plays } = await browse();
  choose('Online');
  for (const id of [
    'chess',
    'connect-four',
    'battleship',
    'word-tiles',
    'quoridor',
  ]) {
    expect(screen.getByTestId(`browse-game-${id}`)).toHaveTextContent(
      '2 players · Live or daily'
    );
  }
  expect(screen.getByTestId('browse-game-hearts')).toHaveTextContent(
    '4 players · 30 seconds per turn'
  );
  for (const id of ['pong', 'light-cycles']) {
    expect(screen.getByTestId(`browse-game-${id}`)).toHaveTextContent(
      '2 players · Real time'
    );
  }
  expect(plays).toEqual([]);
});

test('all eight online entries keep search and settings distinct and disclose the casual terms', async () => {
  const searches: unknown[] = [];
  const { plays, setQuery } = await browse((id, format) =>
    searches.push({ id, format })
  );
  expect(screen.queryByTestId(/^match-settings-/)).toBeNull();
  choose('Online');
  const rows = games();
  expect(rows).toHaveLength(8);
  for (const row of rows) {
    const id = row.dataset['testid']?.replace('browse-game-', '');
    const pace =
      id === 'hearts'
        ? { turnSeconds: 30 }
        : ['pong', 'light-cycles'].includes(id ?? '')
          ? 'real-time'
          : 'clock';
    const players = id === 'hearts' ? 4 : 2;
    const timing =
      pace === 'clock'
        ? '5 min each'
        : pace === 'real-time'
          ? 'Real time'
          : '30s per turn';
    expect(row).toHaveTextContent(`Casual · ${players} players · ${timing}`);
    fireEvent.click(screen.getByTestId(`match-settings-${id}`));
    expect(plays.splice(0)).toEqual([`${id}:person`]);
    expect(searches).toHaveLength(0);
    fireEvent.click(row);
    expect(searches.splice(0)).toEqual([{ id, format: { players, pace } }]);
    expect(plays).toHaveLength(0);
  }
  setQuery('word tiles for four');
  flush();
  const group = screen.getByTestId('game-found-word-tiles-4');
  expect(group).toHaveTextContent('Casual · 4 players · 5 min each');
  fireEvent.click(group);
  expect(searches).toEqual([
    { id: 'word-tiles-4', format: { players: 4, pace: 'clock' } },
  ]);
  choose('Bots');
  expect(screen.queryByTestId(/^match-settings-/)).toBeNull();
});

test('typing and clearing a search preserve the selected mode without hiding people', async () => {
  const { setQuery, plays } = await browse();
  choose('Puzzles');
  setQuery('pong');
  flush();
  expect(screen.queryByTestId('browse-games')).toBeNull();
  expect(screen.queryByTestId('game-found-pong')).toBeNull();
  expect(screen.getByText(/No games match this mode/)).toBeVisible();
  setQuery('jordan');
  flush();
  expect(screen.queryByTestId('game-found')).toBeNull();
  expect(screen.getByText('No people found')).toBeVisible();
  setQuery('');
  flush();
  await screen.findByTestId('browse-games');
  expect(games()).toHaveLength(4);
  expect(plays).toEqual([]);
});

test('named games start only in the requested mode, including when switching filters', async () => {
  const { setQuery, plays } = await browse();
  choose('Online');
  setQuery('cards');
  flush();
  const hearts = await screen.findByTestId('game-found-hearts');
  expect(hearts).toHaveTextContent('Hearts · Find match');
  expect(plays).toEqual([]);
  fireEvent.click(hearts);
  choose('Puzzles');
  expect(screen.queryByTestId('game-found-hearts')).toBeNull();
  setQuery('tiles');
  flush();
  const words = await screen.findByTestId('game-found-word-tiles');
  expect(words).toHaveTextContent('Word Tiles · Puzzle');
  fireEvent.click(words);
  choose('Bots');
  fireEvent.click(screen.getByTestId('game-found-word-tiles'));
  expect(plays).toEqual([
    'hearts:person',
    'word-tiles:puzzle',
    'word-tiles:computer',
  ]);
});

test('a bot filter cannot silently turn into a puzzle or override an explicit puzzle search', async () => {
  const { setQuery, plays } = await browse();
  choose('Bots');
  setQuery('sokoban');
  flush();
  expect(screen.queryByTestId('game-found-sokoban')).toBeNull();
  setQuery('chess puzzle');
  flush();
  expect(screen.queryByTestId('game-found-chess')).toBeNull();
  choose('All games');
  fireEvent.click(await screen.findByTestId('game-found-chess'));
  expect(plays).toEqual(['chess:puzzle']);
});

test('a named variant keeps its own rules and seats when starting online or against bots', async () => {
  const { setQuery, plays } = await browse();
  choose('Online');
  setQuery('light cycles trio');
  flush();
  const trio = await screen.findByTestId('game-found-light-cycles-3');
  expect(trio).toHaveTextContent('3 players · Real time');
  fireEvent.click(trio);
  setQuery('king hill');
  flush();
  const hill = screen.getByTestId('game-found-quoridor-hill');
  expect(hill).toHaveTextContent('4 players · Live or daily');
  fireEvent.click(hill);
  choose('Bots');
  setQuery('word tiles 4');
  flush();
  fireEvent.click(screen.getByTestId('game-found-word-tiles-4'));
  expect(plays).toEqual([
    'light-cycles-3:person',
    'quoridor-hill:person',
    'word-tiles-4:computer',
  ]);
});
