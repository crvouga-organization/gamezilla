import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { QuickPlayGames } from '@product/app-shell-client/quick-play-games';
import { BrowseGames } from '@product/quick-play-client/browse-games';
import { useQuickPlayGames } from '@product/quick-play-client/quick-play-games';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

async function browse() {
  const time = createHarnessClock();
  const phone = { width: 320, height: 568 };
  const plays: string[] = [];
  function Catalogue() {
    const games = useQuickPlayGames();
    return (
      <BrowseGames
        games={games()}
        onPlay={(id, kind) => plays.push(`${id}:${kind}`)}
      />
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={phone} collection={phone}>
        <QuickPlayGames>
          <Catalogue />
        </QuickPlayGames>
      </TaskContext>
    </ClockProvider>
  ));
  await screen.findByTestId('browse-games');
  return { plays };
}

const games = () => screen.getAllByTestId(/^browse-game-/);
function choose(label: string) {
  fireEvent.click(screen.getByText(label));
  flush();
}

test('the Games catalogue explains all ten games before starting a space', async () => {
  const { plays } = await browse();
  expect(games()).toHaveLength(10);
  expect(screen.getByTestId('browse-game-quoridor')).toHaveTextContent(
    'Race to the opposite side'
  );
  expect(screen.getByTestId('browse-game-numberlink')).toHaveTextContent(
    'Join matching numbers'
  );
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
