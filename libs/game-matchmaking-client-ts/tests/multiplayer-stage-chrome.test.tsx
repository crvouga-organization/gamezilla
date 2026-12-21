import { afterEach, expect, test } from 'bun:test';
import { games } from '@pkgs/game-ui-client-ts/fixtures/game-ids';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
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

test('the board and controls appear together after private game data loads', () => {
  const view = mountScreen({
    stage: 'playing',
    props: { game: GAME, boardPending: true },
  });
  const controls = () =>
    view.container.querySelector('[data-component="GameControls"]');
  expect(screen.queryByTestId('slot-board')).toBeNull();
  expect(controls()).toBeNull();
  view.set({ boardPending: false });
  expect(screen.getByTestId('slot-board')).toBeTruthy();
  expect(controls()).toBeTruthy();
});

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

test('the inline clocks mark the chosen control pressed and no other', () => {
  mountScreen({
    stage: 'idle',
    props: { find: { players: 2, timed: true, timeControl: '3+2' } },
  });
  const pressed = [
    ...document.querySelectorAll('[data-testid^="multiplayer-time-control-"]'),
  ].filter((button) => button.getAttribute('aria-pressed') === 'true');
  expect(pressed.map((button) => button.getAttribute('data-testid'))).toEqual([
    'multiplayer-time-control-3-2',
  ]);
});

test('a search is a state on the board place, over the person and their clock, with Stop in the dock', () => {
  for (const width of WIDTHS) {
    const { container } = mountScreen({
      stage: 'searching',
      width,
      props: {
        you: YOU,
        search: {
          players: 2,
          gameName: 'Chess',
          gameId: games.chess,
          timeControl: '5+3',
          seconds: 9,
        },
      },
    });
    const stage = container.querySelector('[data-component="GameSearchStage"]');
    expect(stage?.querySelector('h2')?.textContent).toBe('Searching…');
    expect(screen.getByTestId('multiplayer-waiting').textContent).toContain(
      'Looking for a 5+3 Chess opponent.'
    );
    expect(screen.getByTestId('multiplayer-waiting-seconds').textContent).toBe(
      '9'
    );
    const seat = screen.getByTestId('multiplayer-search-seat');
    expect(stage?.contains(seat)).toBe(true);
    expect(seat.contains(screen.getByTestId('you-name'))).toBe(true);
    expect(screen.getByTestId('multiplayer-waiting-clock').textContent).toBe(
      '5 min + 3 sec'
    );
    expect(
      container.querySelector('[data-component="GameModeCard"]')?.textContent
    ).not.toContain('5 min');
    const dock = container.querySelector('[data-component="GameLobbyDock"]');
    expect(dock?.contains(screen.getByTestId('multiplayer-stop'))).toBe(true);
    cleanup();
  }
});

test('an untimed search says untimed once and shows no clock on the seat', () => {
  const { container } = mountScreen({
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
  expect(
    container.querySelector('[data-component="GameModeCard"]')?.textContent
  ).toContain('Untimed');
});

test('Find and Stop wait for device control even when the network is online', () => {
  for (const stage of ['idle', 'searching'] as const) {
    mountScreen({
      stage,
      props: { devicePending: true, online: true, you: YOU },
    });
    const id = stage === 'idle' ? 'multiplayer-find' : 'multiplayer-stop';
    expect(screen.getByTestId(id).hasAttribute('disabled')).toBe(true);
    expect(screen.queryByTestId('multiplayer-waiting-offline')).toBeNull();
    cleanup();
  }
});

test('offline, the search holds still: a still mark, its words, and Stop held back', () => {
  const { container } = mountScreen({
    stage: 'searching',
    props: { you: YOU, online: false },
  });
  expect(
    container.querySelector('[data-component="GameSearchStage"] h2')
      ?.textContent
  ).toBe('Offline');
  expect(screen.getByTestId('multiplayer-waiting-offline')).toBeTruthy();
  expect(screen.getByTestId('multiplayer-stop').hasAttribute('disabled')).toBe(
    true
  );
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
    expect(screen.queryByTestId('multiplayer-stop')).toBeNull();
    expect(screen.queryByTestId('multiplayer-search-seat')).toBeNull();
    expect(
      screen.getByTestId(
        online ? 'multiplayer-watching-search' : 'multiplayer-waiting-offline'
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
