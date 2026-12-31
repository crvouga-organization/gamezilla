import { afterEach, expect, mock, test } from 'bun:test';
import { CONNECTION_LOSS_SETTLE_MS } from '@product/game-session-client/settled-connection-loss';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

function closeHelp() {
  fireEvent.keyDown(document, { key: 'Escape' });
}

const WIDTHS = [390, 1440];

test('a game with clock choices opens clock presets on demand, the chosen one pressed', () => {
  mountScreen({
    stage: 'idle',
    props: { find: { players: 2, timed: true, timeControl: '5+0' } },
  });
  expect(screen.queryByTestId('multiplayer-time-control-5-0')).toBeNull();
  screen.getByTestId('multiplayer-clock-select').click();
  expect(
    screen
      .getByTestId('multiplayer-time-control-5-0')
      .getAttribute('aria-pressed')
  ).toBe('true');
  expect(screen.getByRole('button', { name: '5 min' })).toBe(
    screen.getByTestId('multiplayer-time-control-5-0')
  );
  expect(screen.getByRole('button', { name: '3 min + 2 sec' })).toBe(
    screen.getByTestId('multiplayer-time-control-3-2')
  );
  screen.getByTestId('multiplayer-time-control-10-0').click();
  expect(screen.getByTestId('multiplayer-clock-select')).toHaveAttribute(
    'data-value',
    '10+0'
  );
  expect(screen.getByTestId('multiplayer-stakes').textContent).toContain(
    'Rated'
  );
  // regression: matchmaking-clock-said-twice
  expect(screen.queryByTestId('multiplayer-find-clock')).toBeNull();
  expect(
    screen.getByTestId('multiplayer-find-conditions').textContent
  ).not.toContain('10 min');
});

// regression: matchmaking-intro-wordy
// regression: match-conditions-unlike-game-chips
// regression: match-chips-look-pressable
// regression: matchmaking-board-preview-dominates
// regression: matchmaking-card-too-wide
test('what is played opens the screen as one compact card, and the one command is docked', () => {
  for (const width of WIDTHS) {
    const view = mountScreen({
      stage: 'idle',
      width,
      props: { goal: 'Four in a row wins.' },
    });
    const conditions = screen.getByTestId('multiplayer-find-conditions');
    expect(conditions.getAttribute('data-component')).toBe('GameModeCard');
    expect(conditions.querySelector('[data-component="Badge"]')).toBeNull();
    expect(conditions.querySelector('button')).toBe(
      screen.getByTestId('multiplayer-guide')
    );
    expect(conditions.querySelector('dl')).toBeNull();

    expect(conditions.querySelector('h1')?.textContent).toBe('Connect Four');
    expect(conditions.textContent).not.toContain('Rated match');
    expect(conditions.textContent).not.toContain('Ranked');
    expect(conditions.textContent).not.toContain('Four in a row wins.');
    expect(screen.getByTestId('multiplayer-find-clock').textContent).toBe(
      'Untimed'
    );
    expect(view.container.querySelectorAll('h1')).toHaveLength(1);
    const dock = view.container.querySelector(
      '[data-component="GameLobbyDock"]'
    );
    const find = screen.getByTestId('multiplayer-find');
    expect(dock?.contains(find)).toBe(true);
    expect(dock?.textContent).toBe('Find an opponent');
    expect(find.getAttribute('data-size')).toBe('lg');
    expect(screen.queryByText('Find someone to play with.')).toBeNull();
    expect(screen.queryByText('This search finds')).toBeNull();
    expect(screen.queryByTestId('multiplayer-find-space')).toBeNull();
    screen.getByTestId('multiplayer-guide').click();
    expect(screen.getByText('Four in a row wins.')).toBeVisible();
    const note = screen.getByTestId('multiplayer-find-space');
    expect(dock?.contains(note)).toBe(false);
    expect(note.textContent).toContain('Up to eight people can watch');
    cleanup();
  }
});

// regression: matchmaking-phone-drops-guide
// regression: matchmaking-guide-dominates
// regression: matchmaking-guide-nested-card
// regression: matchmaking-card-lonely
test('the guide is available on demand without crowding setup', () => {
  for (const width of WIDTHS) {
    mountScreen({ stage: 'idle', width });
    expect(screen.queryByTestId('multiplayer-guide-points')).toBeNull();
    screen.getByTestId('multiplayer-guide').click();
    const points = [
      ...screen
        .getByTestId('multiplayer-guide-points')
        .querySelectorAll('[data-component="MenuRow"]'),
    ].map((point) => point.textContent);
    expect(points).toEqual([
      'Cancel a searchYou can cancel any time before the game starts.',
      'Blocked playersYou won’t be matched if either of you blocked the other.',
    ]);
    expect(
      screen.getByTestId('multiplayer-guide-points').querySelector('button')
    ).toBeNull();
    cleanup();
  }
});

// regression: provisional-rating-reads-as-error
// regression: provisional-rating-said-three-ways
test('a provisional rating keeps its "?" quietly, explained once under it', () => {
  mountScreen({ stage: 'idle' });
  screen.getByTestId('multiplayer-guide').click();
  const value = screen.getByTestId('multiplayer-rating-game-value');
  expect(value.textContent).toBe('1512?');
  const mark = [...value.querySelectorAll('span')].find(
    (span) => span.textContent === '?'
  );
  expect(mark?.className).toContain('text-text-secondary');
  expect(
    screen.queryByTestId('multiplayer-rating-game-provisional')
  ).toBeNull();
  const row = screen.getByTestId('multiplayer-rating-game');
  expect(row.querySelector('[data-component="Badge"]')).toBeNull();
  expect(
    screen.getByTestId('multiplayer-rating-game-settles').textContent
  ).toBe('“?” means your rating is still an estimate');
});

// regression: provisional-rating-loud
test('a provisional rating has no tag and no bar, and a settled one no "?"', () => {
  const view = mountScreen({ stage: 'idle' });
  screen.getByTestId('multiplayer-guide').click();
  const row = screen.getByTestId('multiplayer-rating-game');
  expect(row.querySelector('[data-component="ProgressBar"]')).toBeNull();
  expect(screen.getByTestId('multiplayer-rating-game-games').textContent).toBe(
    '7 of 12 rated games'
  );
  view.set({ ratings: [{ pool: 'game', rating: 1688, games: 240 }] });
  expect(screen.getByTestId('multiplayer-rating-game-value').textContent).toBe(
    '1688'
  );
  expect(screen.getByTestId('multiplayer-rating-game-games').textContent).toBe(
    '240 rated games'
  );
  expect(screen.queryByTestId('multiplayer-rating-game-settles')).toBeNull();
});

// regression: matchmaking-first-visit-reads-as-error
test('a first visit explains the empty match history in help', () => {
  const view = mountScreen({
    stage: 'idle',
    props: {
      find: { players: 2, timed: false, timeControl: '5+0', fresh: true },
    },
  });
  screen.getByTestId('multiplayer-guide').click();
  const told = screen.getByTestId('multiplayer-unavailable');
  expect(told.textContent).toBe('Find an opponent to play your first match.');
  expect(told.closest('[data-component="Notice"]')).toBeNull();
  expect(told.querySelector('[role="status"]')).not.toBeNull();
  view.set({ find: { players: 2, timed: false, timeControl: '5+0' } });
  expect(screen.queryByTestId('multiplayer-unavailable')).toBeNull();
});

test('a bigger game says how many players it finds, and names its command so', () => {
  const view = mountScreen({
    stage: 'idle',
    props: { find: { players: 4, timed: false, timeControl: '5+0' } },
  });
  screen.getByTestId('multiplayer-guide').click();
  expect(screen.getByText('We’ll find 3 more players.')).toBeTruthy();
  expect(screen.getByTestId('multiplayer-find').textContent).toContain(
    'Find players'
  );
  expect(screen.getByTestId('multiplayer-find-space')).toHaveTextContent(
    'Only friends of the host can watch rated games.'
  );
  view.set({ online: false });
  view.advance(CONNECTION_LOSS_SETTLE_MS);
  expect(screen.getByTestId('multiplayer-offline')).toHaveTextContent(
    'Connect to find players.'
  );
  expect(screen.getByTestId('multiplayer-find')).toBeDisabled();
});

// regression: chess-shows-another-games-search
test('Chess identifies the existing Connect Four search without a duplicate exit', () => {
  mountScreen({
    stage: 'searching',
    props: {
      title: 'Chess',
      goal: 'Checkmate the other king to win.',
      search: {
        players: 2,
        gameName: 'Connect Four',
        gameId: games.connectFour,
        timeControl: '10+5',
        seconds: 3244197,
      },
    },
  });
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Connect Four'
  );
  expect(screen.getByRole('timer').textContent).toContain('37 days');
  expect(screen.queryByText('Checkmate the other king to win.')).toBeNull();
  expect(screen.queryByTestId('multiplayer-stop')).toBeNull();
  expect(screen.getByTestId('multiplayer-waiting-outlook').textContent).toBe(
    'This is taking a while. The search goes on until you stop it.'
  );
});

test('a paused search does not promise a game while the device is offline', () => {
  mountScreen({ stage: 'searching', props: { online: false } });
  expect(screen.queryByTestId('multiplayer-waiting-outlook')).toBeNull();
  expect(screen.queryByTestId('multiplayer-stop')).toBeNull();
});

// regression: matchmaking-columns-lopsided
// regression: matchmaking-columns-equal-weight
// regression: matchmaking-search-stretched-legal-columns
// regression: matchmaking-column-off-the-page-edge
test('the search is one lobby column in reading order, with no column beside it', () => {
  for (const width of WIDTHS) {
    const { container } = mountScreen({ stage: 'idle', width });
    expect(
      container.querySelectorAll('[data-component="GameLobbyScreen"]')
    ).toHaveLength(1);
    expect(
      container.querySelector('[data-component="GameSetupPanel"]')
    ).toBeNull();
    expect(container.querySelector('[data-component="GameLayout"]')).toBeNull();
    const card = screen.getByTestId('multiplayer-find-conditions');
    const guide = screen.getByTestId('multiplayer-guide');
    expect(card.contains(guide)).toBe(true);
    expect(screen.queryByTestId('multiplayer-rating-game')).toBeNull();
    cleanup();
  }
});

// regression: matchmaking-rating-focal-point
test('the rating is a row in setup help', () => {
  const { container } = mountScreen({ stage: 'idle' });
  screen.getByTestId('multiplayer-guide').click();
  const rating = screen.getByTestId('multiplayer-rating-game-value');
  expect(rating.closest('[data-component="MenuRow"]')).not.toBeNull();
  const filled = [
    ...container.querySelectorAll('button[data-variant="solid"]'),
  ].map((button) => button.getAttribute('data-testid'));
  expect(filled).toEqual(['multiplayer-find']);
});

test('the chosen clock is said per player in plain words, and follows the pace and player count', () => {
  const view = mountScreen({
    stage: 'idle',
    props: { find: { players: 2, timed: true, timeControl: '5+0' } },
  });
  expect(screen.queryByTestId('multiplayer-clock-budget')).toBeNull();
  const budget = () => {
    screen.getByTestId('multiplayer-guide').click();
    const text = screen.getByTestId('multiplayer-clock-budget').textContent;
    closeHelp();
    return text;
  };
  expect(budget()).toBe('5 min each. No time added per move.');
  screen.getByTestId('multiplayer-clock-select').click();
  screen.getByTestId('multiplayer-time-control-5-3').click();
  expect(budget()).toBe(
    '5 min each, plus 3 sec per move. About 14 min in total.'
  );
  screen.getByTestId('multiplayer-clock-select').click();
  screen.getByTestId('multiplayer-time-control-3d').click();
  expect(budget()).toBe(
    'Up to 3 days for each move. You can leave and come back.'
  );
  view.set({ find: { players: 4, timed: true, timeControl: '2+1' } });
  screen.getByTestId('multiplayer-clock-select').click();
  screen.getByTestId('multiplayer-time-control-2-1').click();
  expect(budget()).toContain('About 11 min in total');
  view.set({ find: { players: 4, timed: false, timeControl: '2+1' } });
  screen.getByTestId('multiplayer-guide').click();
  expect(screen.queryByTestId('multiplayer-clock-budget')).toBeNull();
});

test('speed headings stay clear and clock help explains all ratings once', () => {
  const view = mountScreen({
    stage: 'idle',
    props: {
      find: { players: 2, timed: true, timeControl: '5+0' },
      ratings: [
        { pool: 'blitz', rating: 1623, games: 41 },
        { pool: 'rapid', rating: 1488, games: 4 },
      ],
    },
  });
  screen.getByTestId('multiplayer-clock-select').click();
  const blitz = screen
    .getByTestId('multiplayer-time-control-5-0')
    .closest('[data-component="MenuSection"]');
  expect(blitz?.querySelector('h2, h3, h4')?.textContent).toBe('Blitz');
  expect(screen.queryByTestId('multiplayer-rating-blitz')).toBeNull();
  expect(screen.queryByText(/Daily clocks/)).toBeNull();
  screen.getByTestId('multiplayer-clock-guide').click();
  expect(screen.getByText(/Daily clocks/)).toBeVisible();
  expect(
    screen.getByTestId('multiplayer-rating-blitz-value')
  ).toHaveTextContent('1623');
  expect(
    screen.getByTestId('multiplayer-rating-blitz-games')
  ).toHaveTextContent('41 rated games');
  expect(screen.getByTestId('multiplayer-rating-rapid-value').textContent).toBe(
    '1488?'
  );
  expect(screen.getByTestId('multiplayer-rating-rapid-games').textContent).toBe(
    '4 of 12 rated games'
  );
  expect(screen.getAllByTestId('multiplayer-rating-settles')).toHaveLength(1);
  expect(screen.getByText('Your ratings')).toBeVisible();
  view.set({ ratings: [{ pool: 'blitz', rating: 1623, games: 41 }] });
  expect(screen.queryByTestId('multiplayer-rating-settles')).toBeNull();
});

function checkPresetAndClockHelp() {
  expect(screen.queryByText('Game presets')).toBeNull();
  const presetHelp = screen.getByTestId('multiplayer-preset-guide');
  expect(
    presetHelp
      .closest('[data-field-label-row]')
      ?.querySelector('[data-field-name]')?.textContent
  ).toBe('Game preset');
  const clockHelp = screen.getByTestId('multiplayer-clock-guide');
  expect(
    clockHelp
      .closest('[data-component="ResponsiveSurfaceHeader"]')
      ?.querySelector('h2')?.textContent
  ).toBe('Time control');
  expect(clockHelp.closest('h2, button button')).toBeNull();
  clockHelp.focus();
  clockHelp.click();
  expect(screen.getByText(/Daily clocks/)).toBeVisible();
  expect(screen.queryByText(/Each preset/)).toBeNull();
  closeHelp();
  expect(document.activeElement).toBe(clockHelp);
  expect(clockHelp).toBeVisible();
  expect(presetHelp.closest('label, button button')).toBeNull();
  presetHelp.click();
  expect(
    screen.getByText(/Each preset/).closest('[data-component="HelpPopover"]')
  ).toBeVisible();
  expect(screen.queryByText(/Daily clocks/)).toBeNull();
  closeHelp();
  expect(screen.queryByText(/Each preset/)).toBeNull();
}

test('time control, preset, and increment inputs render directly without card panels or competing solid buttons', () => {
  const { container } = mountScreen({
    stage: 'idle',
    props: {
      find: {
        players: 2,
        timed: true,
        customIncrement: true,
        presets: [
          { id: 'quick/3+2', name: 'Quick 8×8' },
          { id: 'salvo/5+3', name: 'Salvo 10×10' },
          { id: 'armada/15+10', name: 'Armada 12×12' },
        ],
        timeControl: '5+0',
      },
    },
  });
  screen.getByTestId('multiplayer-clock-select').click();
  const selected = screen.getByTestId('multiplayer-time-control-5-0');
  const unselected = screen.getByTestId('multiplayer-time-control-3-2');
  expect(screen.queryByTestId('multiplayer-preset-salvo')).toBeNull();
  const increment = screen.getByTestId('chess-increment');

  for (const control of [selected, unselected]) {
    expect(control.getAttribute('data-component')).toBe('Chip');
    expect(control.closest('[data-component="MenuList"]')).toBeNull();
    expect(control.closest('.panel')).toBeNull();
  }
  expect(increment.closest('[data-component="MenuList"]')).toBeNull();
  expect(increment.closest('.panel')).toBeNull();

  expect(selected).toHaveTextContent('5 min');
  expect(unselected).toHaveTextContent('3 + 2');
  expect(screen.queryByText(/Each preset/)).toBeNull();
  expect(selected.getAttribute('aria-pressed')).toBe('true');
  expect(unselected.getAttribute('aria-pressed')).toBe('false');
  const filled = [
    ...container.querySelectorAll('button[data-variant="solid"]'),
  ].map((button) => button.getAttribute('data-testid'));
  expect(filled).toEqual(['multiplayer-find']);

  checkPresetAndClockHelp();
  screen.getByTestId('multiplayer-presets').click();
  const preset = screen.getByTestId('multiplayer-preset-salvo');
  expect(preset.getAttribute('aria-selected')).toBe('false');
  expect(preset).toHaveTextContent('Salvo 10×10 · 5 + 3');
  preset.click();
  expect(screen.getByTestId('multiplayer-clock-select')).toHaveTextContent(
    'Salvo 10×10'
  );
});

test('holding search while the space room syncs disables Find without flashing the offline dock line', () => {
  const view = mountScreen({
    stage: 'idle',
    width: 390,
    props: { online: true, devicePending: true },
  });
  const dock = view.container.querySelector('[data-component="GameLobbyDock"]');
  expect(screen.getByTestId('multiplayer-find')).toBeDisabled();
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  const said = dock?.textContent;
  expect(said).toContain('Find an opponent');

  view.set({ devicePending: false });
  expect(screen.getByTestId('multiplayer-find')).toBeEnabled();
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  expect(dock?.textContent).toBe(said ?? '');
});

// regression: find-dock-jumps-on-a-connection-blip
test('a connection that drops for a moment holds Find without adding a line to the dock', () => {
  const view = mountScreen({ stage: 'idle', width: 390 });
  const find = screen.getByTestId('multiplayer-find');
  view.set({ online: false });
  expect(find).toBeDisabled();
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  view.advance(CONNECTION_LOSS_SETTLE_MS - 1);
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  view.set({ online: true });
  view.advance(CONNECTION_LOSS_SETTLE_MS * 2);
  expect(find).toBeEnabled();
  expect(screen.queryByTestId('multiplayer-offline')).toBeNull();
  view.set({ online: false });
  view.advance(CONNECTION_LOSS_SETTLE_MS);
  expect(screen.getByTestId('multiplayer-offline')).toBeVisible();
});

test('Find opened without a connection says at once why it is held', () => {
  mountScreen({ stage: 'idle', width: 390, props: { online: false } });
  expect(screen.getByTestId('multiplayer-offline')).toHaveTextContent(
    'Connect to find an opponent.'
  );
});

// regression: matchmaking-dock-too-tall
test('casual or rated is chosen with the other settings, and setup help says what that means, leaving the dock the one command', () => {
  for (const players of [2, 4]) {
    const view = mountScreen({
      stage: 'idle',
      props: {
        find: { players, timed: false, timeControl: '5+0', stakes: 'casual' },
      },
    });
    const choice = (stakes: string) =>
      screen.getByTestId(`multiplayer-stakes-${stakes}`);
    const dock = view.container.querySelector(
      '[data-component="GameLobbyDock"]'
    );
    expect(dock?.contains(screen.getByTestId('multiplayer-stakes'))).toBe(
      false
    );
    expect(screen.queryByTestId('multiplayer-stakes-note')).toBeNull();
    expect(dock?.textContent).toBe(
      screen.getByTestId('multiplayer-find').textContent
    );
    screen.getByTestId('multiplayer-guide').click();
    expect(screen.getByTestId('multiplayer-stakes-note').textContent).toBe(
      'Your rating stays the same, win or lose.'
    );
    closeHelp();
    expect(choice('casual').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('multiplayer-stakes').textContent).toContain(
      'Casual'
    );
    choice('rated').click();
    expect(screen.getByTestId('multiplayer-stakes')).toHaveAttribute(
      'data-value',
      'rated'
    );
    screen.getByTestId('multiplayer-guide').click();
    expect(screen.getByTestId('multiplayer-stakes-note').textContent).toBe(
      players === 2
        ? 'Your rating changes if your opponent also chose Rated.'
        : 'Your rating changes if everyone else also chose Rated.'
    );
    expect(screen.getByTestId('multiplayer-stakes').textContent).toContain(
      'Rated'
    );
    cleanup();
  }
});

test('the choice moves nothing beside it on the card that says what is played', () => {
  mountScreen({
    stage: 'idle',
    props: { find: { players: 2, timed: false, timeControl: '5+0' } },
  });
  const clock = screen.getByTestId('multiplayer-find-clock');
  const stakes = screen.getByTestId('multiplayer-stakes');
  expect(
    clock.compareDocumentPosition(stakes) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
});

test.each(WIDTHS)(
  'an unfinished game offers only a direct return at %i px',
  (width) => {
    const onReturn = mock(() => undefined);
    const view = mountScreen({
      stage: 'idle',
      width,
      props: {
        returnTo: { kind: 'custom', spaceId: 'table', href: '/spaces/table' },
        onReturn,
        onReview: () => undefined,
      },
    });
    expect(screen.queryByTestId('multiplayer-find')).toBeNull();
    expect(screen.queryByTestId('multiplayer-find-conditions')).toBeNull();
    expect(screen.queryByTestId('multiplayer-review-last')).toBeNull();
    screen.getByTestId('return-to-game-go').click();
    expect(onReturn).toHaveBeenCalledTimes(1);
    view.set({ returnTo: undefined });
    expect(screen.getByTestId('multiplayer-find')).toBeEnabled();
    expect(screen.getByTestId('multiplayer-review-last')).toBeTruthy();
  }
);
