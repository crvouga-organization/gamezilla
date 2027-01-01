import { afterEach, expect, test } from 'bun:test';
import { Observation } from '@platform/ui-evidence-client/testing';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import { cleanup, screen } from '@solidjs/testing-library';
import { FINISHED, GAME, mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

const WIDTHS = [390, 1440];

test('the offline status switches from play to matchmaking when the game ends', () => {
  const view = mountScreen({
    stage: 'playing',
    props: { game: GAME, online: false },
  });
  const status = () => screen.getByTestId('multiplayer-offline').textContent;
  expect(status()).toContain('Offline. Reconnect to continue playing.');
  view.set({ game: FINISHED });
  view.setStage('finished');
  expect(status()).toContain('Matchmaking resumes');
});

test.each(WIDTHS)(
  'pairing keeps the game frame while private data loads at %i px',
  (width) => {
    const view = mountScreen({ stage: 'searching', width });
    expect(screen.getByTestId('multiplayer-waiting')).toBeVisible();
    view.set({ game: GAME, boardPending: true });
    view.setStage('playing');
    const frame = screen.getByTestId('multiplayer-screen');
    expect(frame).toHaveAttribute('data-stage', 'playing');
    expect(screen.queryByTestId('multiplayer-cancel-search')).toBeNull();
    expect(screen.queryByTestId('multiplayer-find')).toBeNull();
    expect(screen.queryByTestId('slot-board')).toBeNull();
    const controls = () =>
      view.container.querySelector('[data-component="GameControls"]');
    expect(controls()).toBeNull();
    expect(
      view.container.querySelector('[data-game-column] > [data-game-fixed]')
    ).not.toBeNull();
    expect(screen.getByTestId('board-moves')).toBeTruthy();
    view.set({ boardPending: false });
    expect(screen.getByTestId('multiplayer-screen')).toBe(frame);
    expect(screen.getByTestId('slot-board')).toBeTruthy();
    expect(controls()).toBeTruthy();
    expect(screen.getByTestId('board-moves')).toBeTruthy();
  }
);

test.each(WIDTHS)(
  'a live board has no shortcut to game choices at %i px',
  (width) => {
    mountScreen({ stage: 'playing', width, props: { game: GAME } });
    expect(screen.queryByTestId('multiplayer-browse-games')).toBeNull();
    screen.queryByTestId('multiplayer-open-commands')?.click();
    expect(screen.queryByTestId('multiplayer-browse-games')).toBeNull();
  }
);

const YOU = {
  avatar: <Observation testId="you-avatar" />,
  name: <Observation testId="you-name">River</Observation>,
};

test('an untimed game has no clock row and no fake clock', () => {
  const { container } = mountScreen({
    stage: 'idle',
    props: { find: { players: 2, timed: false, timeControl: '5+0' } },
  });
  expect(screen.queryByTestId('multiplayer-open-time-control')).toBeNull();
  expect(screen.queryByTestId('multiplayer-time-control-choice')).toBeNull();
  expect(screen.getByTestId('multiplayer-find-clock').textContent).toBe(
    'Untimed'
  );
  expect(container.querySelector('[data-component="GameClock"]')).toBeNull();
});

test('Hearts shows its fixed turn limit in Settings for either rating choice', () => {
  const view = mountScreen({
    stage: 'idle',
    width: 320,
    props: {
      title: 'Hearts',
      find: {
        players: 4,
        timed: false,
        turnSeconds: 30,
        timeControl: '5+0',
        stakes: 'casual',
      },
    },
  });
  const clock = () => screen.getByTestId('multiplayer-find-clock').textContent;
  expect(clock()).toBe('30 seconds per turn');
  expect(screen.queryByTestId('multiplayer-clock-select')).toBeNull();
  expect(screen.getByTestId('multiplayer-stakes-casual')).toHaveAttribute(
    'aria-checked',
    'true'
  );
  screen.getByTestId('multiplayer-stakes-rated').click();
  expect(screen.getByTestId('multiplayer-stakes-note')).toHaveTextContent(
    'The result counts toward your rating.'
  );
  expect(clock()).toBe('30 seconds per turn');
  screen.getByTestId('multiplayer-find').click();
  expect(view.props().onFind).toHaveBeenCalledWith(undefined);
});

test('the clock presets mark the chosen control pressed and no other', () => {
  mountScreen({
    stage: 'idle',
    props: { find: { players: 2, timed: true, timeControl: '3+2' } },
  });
  screen.getByTestId('multiplayer-clock-select').click();
  const pressed = [
    ...document.querySelectorAll('[data-testid^="multiplayer-time-control-"]'),
  ].filter((button) => button.getAttribute('aria-pressed') === 'true');
  expect(pressed.map((button) => button.getAttribute('data-testid'))).toEqual([
    'multiplayer-time-control-3-2',
  ]);
});

function mountSearchingSample(width: number) {
  return mountScreen({
    stage: 'searching',
    width,
    props: {
      you: YOU,
      onCancelSearch: () => {},
      searchBoard: {
        field: 'square-grid',
        board: <Observation testId="search-preview-board">board</Observation>,
      },
      searchStats: {
        onlinePlayers: 24,
        searchingInGame: 3,
        activeGames: 7,
        typicalWaitSeconds: 15,
      },
      search: {
        players: 2,
        gameName: 'Chess',
        gameId: games.chess,
        timeControl: '5+3',
        seconds: 9,
      },
    },
  });
}

test('a search uses the play screen layout with loading board and a Cancel action', () => {
  for (const width of WIDTHS) {
    const { container } = mountSearchingSample(width);
    expect(
      container.querySelector('[data-component="GameLobbyScreen"]')
    ).toBeNull();
    expect(
      container.querySelector('[data-component="GameLobbyDock"]')
    ).toBeNull();
    const layout = container.querySelector(
      '[data-component="GameSessionLayout"]'
    );
    expect(layout?.getAttribute('data-game-fixed')).toBe('true');
    expect(layout?.getAttribute('data-match-search')).toBe('true');
    expect(
      container.querySelector('[data-component="GameBoardStage"]')
    ).not.toBeNull();
    expect(screen.getByTestId('search-preview-board')).toBeTruthy();
    expect(
      container.querySelector('[data-game-slot="search-board-overlay"]')
    ).not.toBeNull();
    expect(screen.getByTestId('multiplayer-cancel-search')).toHaveTextContent(
      'Cancel'
    );
    expect(
      screen.getByTestId('multiplayer-search-stats').children
    ).toHaveLength(2);
    expect(screen.getByTestId('multiplayer-waiting-outlook')).toHaveTextContent(
      'Back stops the search.'
    );
    cleanup();
  }
});

test('a search shows seats, status timer, header facts, and live matchmaking stats', () => {
  const { container } = mountSearchingSample(1440);
  expect(
    container.querySelector('[data-component="GameSearchStatus"] h2')
      ?.textContent
  ).toBe('Searching…');
  expect(
    screen.getByTestId('multiplayer-search-description').textContent
  ).toContain('Looking for a 5+3 Chess opponent.');
  expect(screen.getByTestId('multiplayer-waiting-seconds').textContent).toBe(
    '9'
  );
  const players = container.querySelector('[data-game-players]');
  const seat = screen.getByTestId('multiplayer-search-seat');
  expect(players?.contains(seat)).toBe(true);
  expect(seat.contains(screen.getByTestId('you-name'))).toBe(true);
  expect(
    players?.contains(screen.getByTestId('multiplayer-search-opponent-seat'))
  ).toBe(true);
  expect(screen.getByTestId('multiplayer-waiting-clock').textContent).toBe(
    '5 min + 3 sec'
  );
  expect(screen.getByTestId('multiplayer-time-control').textContent).toBe(
    '5+3'
  );
  expect(screen.getByTestId('multiplayer-stats-online').textContent).toContain(
    '24'
  );
  expect(
    screen.getByTestId('multiplayer-stats-typical-wait').textContent
  ).toContain('~15s');
});

test('a search without a preview board still renders a loading board stage and handles empty wait stats', () => {
  const { container } = mountScreen({
    stage: 'searching',
    width: 1440,
    props: {
      you: YOU,
      searchStats: {
        onlinePlayers: 4,
        searchingInGame: 1,
        activeGames: 0,
        typicalWaitSeconds: null,
      },
      search: {
        players: 4,
        gameName: 'Hearts',
        gameId: games.hearts,
        timeControl: null,
        turnSeconds: 30,
        stakes: 'rated',
        seconds: 12,
      },
    },
  });
  expect(
    container.querySelector('[data-game-slot="search-board"]')
  ).not.toBeNull();
  expect(
    screen.getByTestId('multiplayer-search-opponent-seat').textContent
  ).toContain('Finding 3 players…');
  expect(
    screen.getByTestId('multiplayer-stats-typical-wait').textContent
  ).toContain('—');
  expect(screen.getByTestId('multiplayer-target').textContent).toBe(
    '30 seconds per turn'
  );
  expect(screen.getByTestId('multiplayer-stakes-shown')).toHaveTextContent(
    'Rated'
  );
  expect(screen.queryByTestId('multiplayer-waiting-clock')).toBeNull();
  expect(screen.queryByTestId('multiplayer-time-control')).toBeNull();
});

test('an untimed search says untimed once in the header facts and shows no clock on the seat', () => {
  mountScreen({
    stage: 'searching',
    props: {
      you: YOU,
      search: {
        players: 2,
        gameName: 'Chess',
        gameId: games.chess,
        timeControl: null,
        seconds: 1,
      },
    },
  });
  expect(screen.queryByTestId('multiplayer-waiting-clock')).toBeNull();
  expect(screen.getByTestId('multiplayer-target').textContent).toBe('Untimed');
});

test('a long target runs on after the stakes, so no line starts with a dot', () => {
  mountScreen({
    stage: 'playing',
    props: {
      game: { ...GAME, target: 'Classic · Play to 100', stakes: 'casual' },
    },
  });
  expect(screen.getByTestId('multiplayer-target')).toHaveAttribute(
    'data-wrap',
    'true'
  );
});

test('Find and search extras wait for device control even when the network is online', () => {
  for (const stage of ['idle', 'searching'] as const) {
    mountScreen({
      stage,
      props: { devicePending: true, online: true, you: YOU },
    });
    if (stage === 'idle')
      expect(screen.getByTestId('multiplayer-find')).toBeDisabled();
    else expect(screen.queryByTestId('multiplayer-while-waiting')).toBeNull();
    expect(screen.queryByTestId('multiplayer-waiting-offline')).toBeNull();
    cleanup();
  }
});

test('offline, the search holds still: a still mark, its words, no live stats, and no search actions', () => {
  const { container } = mountScreen({
    stage: 'searching',
    props: {
      you: YOU,
      online: false,
      searchStats: {
        onlinePlayers: 12,
        searchingInGame: 2,
        activeGames: 3,
        typicalWaitSeconds: 20,
      },
    },
  });
  expect(
    container.querySelector('[data-component="GameSearchStatus"] h2')
      ?.textContent
  ).toBe('Offline');
  expect(screen.getByTestId('multiplayer-waiting-offline')).toBeTruthy();
  expect(screen.queryByTestId('multiplayer-search-stats')).toBeNull();
  expect(screen.queryByTestId('multiplayer-stop')).toBeNull();
});

// regression: multiplayer-result-covers-confirmation
// regression: matched-game-choices-menu-sections
test('resigning only asks, and the confirmation outlives the game ending under it', () => {
  const view = mountScreen({ stage: 'playing' });
  screen.getByTestId('multiplayer-open-commands').click();
  screen.getByTestId('multiplayer-resign').click();
  expect(view.props().commands.ask).toHaveBeenCalledWith('resign');
  expect(view.props().onConfirm).not.toHaveBeenCalled();
  view.set({ confirming: 'resign' });
  const confirm = screen.getByTestId('multiplayer-confirm');
  view.set({ game: FINISHED });
  view.setStage('finished');
  expect(screen.getByTestId('multiplayer-confirm')).toBe(confirm);
  expect(screen.queryByTestId('game-result-close')).toBeNull();
  view.set({ confirming: null });
  expect(screen.getByTestId('game-result-close')).toBeTruthy();
});

test('a rematch cancels the pending result and the next finish gets a full pause', () => {
  const view = mountScreen({ stage: 'playing' });
  const board = screen.getByTestId('slot-board');
  view.set({ game: FINISHED });
  view.setStage('finished');
  expect(screen.getByTestId('slot-board')).toBe(board);
  expect(screen.queryByTestId('game-result-close')).toBeNull();
  view.advance(400);
  view.setStage('playing');
  view.setStage('finished');
  view.advance(300);
  expect(screen.queryByTestId('game-result-close')).toBeNull();
  view.advance(300);
  expect(screen.getByTestId('game-result-close')).toBeTruthy();
});

test('while the final position is held, every command stays put and held back', () => {
  const view = mountScreen({ stage: 'playing' });
  const ids = () =>
    [
      ...document.querySelectorAll('[data-component="GameActionBar"] button'),
    ].map((button) => button.getAttribute('data-testid'));
  const leave = () => document.querySelector('[data-leave="resign"]');
  const playing = ids();
  expect(leave()).toBeTruthy();
  view.set({ game: FINISHED });
  view.setStage('finished');
  expect(ids()).toEqual(playing);
  expect(leave()?.hasAttribute('disabled')).toBe(true);
  view.advance(600);
  expect(leave()).toBeNull();
});

test.each([true, false])(
  'watching a host search never lends the visitor a seat or Stop (online %s)',
  (online) => {
    mountScreen({
      stage: 'searching',
      props: {
        online,
        you: YOU,
        search: {
          watching: true,
          players: 4,
          gameName: 'Chess',
          gameId: games.chess,
          timeControl: '5+0',
          seconds: 10,
        },
      },
    });
    expect(screen.queryByTestId('multiplayer-cancel-search')).toBeNull();
    expect(screen.queryByTestId('multiplayer-search-seat')).toBeNull();
    expect(
      screen.getByTestId(
        online
          ? 'multiplayer-search-observer'
          : 'multiplayer-search-disconnected'
      ).textContent
    ).toContain('host');
  }
);

test('a four-player result keeps space for the seats before the board loads', () => {
  const view = mountScreen({
    stage: 'finished',
    width: 390,
    props: { game: { ...FINISHED, players: 4 } },
  });
  view.advance(600);
  expect(
    view.container
      .querySelector('[data-game-fixed]')
      ?.getAttribute('data-seats-3plus')
  ).toBe('true');
});
