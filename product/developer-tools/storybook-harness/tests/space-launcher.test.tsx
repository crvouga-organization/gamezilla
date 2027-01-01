import { describe, expect, mock, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  SpaceLauncher,
  type SpaceLauncherAction,
} from '@product/space-ui-client/space-launcher';
import { SpaceSessionStatusProvider } from '@product/space-ui-client/space-shell';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderUi } from './render';
import { GUEST, HOST_CAN } from './space-test-fixtures';

function checkShortcutPaint(roleKnown: boolean) {
  const { clock, timers } = createHarnessClock();
  const [can, setCan] = createSignal(roleKnown ? HOST_CAN : GUEST);
  let next: ((time: number) => void) | undefined;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      next = callback;
      return 1;
    },
    cancel: () => {
      next = undefined;
    },
  };
  const onAction = mock();
  const { container } = renderUi(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <SpaceLauncher
        can={can()}
        hostName="bob"
        present={1}
        games={[
          { key: 'chess', name: 'Chess', players: { counts: [2], bots: true } },
        ]}
        quickActions={[
          {
            key: 'chess:puzzle',
            gameKey: 'chess',
            screen: 'puzzle',
            title: 'Solve a puzzle',
          },
        ]}
        onAction={onAction}
      />
    </ClockProvider>
  ));
  expect(screen.queryByText('Chess')).toBeNull();
  setCan(HOST_CAN);
  flush();
  const shortcut = screen.getByRole('button', { name: 'Solve a puzzle' });
  fireEvent.click(shortcut);
  expect(onAction).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Chess')).toBeNull();
  const icon = shortcut.querySelector('svg[data-art="chess"]');
  expect(icon).not.toBeNull();
  next?.(clock.now());
  clock.advance(0);
  flush();
  expect(screen.getByText('Chess')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Solve a puzzle' })).toBe(shortcut);
  expect(shortcut.querySelector('svg[data-art]')).toBe(icon);
  expect(container.querySelectorAll('svg[data-art="chess"]')).toHaveLength(2);
}

test('a shortcut includes its emblem before the game grid paints', () =>
  checkShortcutPaint(true));

test('a late host role cannot pull the entire game grid into the first paint', () =>
  checkShortcutPaint(false));

test('after room navigation paints, each game works with its emblem on the first frame', () => {
  const { clock, timers } = createHarnessClock();
  const waiting = new Set<(time: number) => void>();
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => waiting.add(callback).size,
    cancel: () => waiting.clear(),
  };
  const choose = mock();
  renderUi(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <SpaceLauncher
        controlsPainted
        can={HOST_CAN}
        hostName="bob"
        present={1}
        games={[
          { key: 'chess', name: 'Chess', players: { counts: [2], bots: true } },
        ]}
        onChoose={choose}
      />
    </ClockProvider>
  ));
  const game = screen.getByRole('button', { name: /Chess/ });
  const icon = game.querySelector('svg[data-art="chess"]');
  expect(icon).not.toBeNull();
  fireEvent.click(game);
  expect(choose).toHaveBeenCalledWith('chess');
  for (const paint of waiting) paint(clock.now());
  clock.advance(0);
  flush();
  expect(screen.getByRole('button', { name: /Chess/ })).toBe(game);
  expect(game.querySelector('svg[data-art]')).toBe(icon);
});

function hoistedAWatchingGuestSeesOnePlayerIn() {
  renderUi(() => (
    <SpaceLauncher
      can={GUEST}
      hostName="bob"
      present={1}
      games={[
        {
          key: 'chess',
          name: 'Chess',
          players: { counts: [2], bots: true },
        },
        {
          key: 'hearts',
          name: 'Hearts',
          players: { counts: [4], bots: true },
        },
      ]}
    />
  ));
  expect(screen.getByText('1 player + 1 bot')).toBeDefined();
  expect(screen.getByText('1 player + 3 bots')).toBeDefined();
}

function hoistedAGuestSuggestsAGameThatFits() {
  const onSuggest = mock();
  renderUi(() => (
    <SpaceLauncher
      can={GUEST}
      hostName="bob"
      present={2}
      lookingAt="b"
      games={[
        {
          key: 'a',
          name: 'Alpha',
          players: { counts: [4], bots: true },
        },
        {
          key: 'b',
          name: 'Beta',
          players: { counts: [2], bots: false },
        },
      ]}
      onSuggest={onSuggest}
    />
  ));
  expect(screen.getByText('bob is choosing a game')).toBeDefined();
  expect(screen.getByText('bob is looking')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: /Alpha/ }));
  expect(onSuggest).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Beta/ }));
  expect(onSuggest).toHaveBeenCalledWith('b');
}

function hoistedTheHostPicksAnyGameMorePeople() {
  const onChoose = mock();
  renderUi(() => (
    <SpaceLauncher
      can={HOST_CAN}
      hostName="bob"
      present={3}
      games={[
        {
          key: 'duel',
          name: 'Duel',
          players: { counts: [2], bots: false },
          testId: 'tile-duel',
        },
        {
          key: 'solo',
          name: 'Alone',
          players: { counts: [1], bots: false },
        },
        {
          key: 'four',
          name: 'Four',
          players: { counts: [4], bots: false },
        },
      ]}
      onChoose={onChoose}
    />
  ));
  const duel = screen.getByTestId('tile-duel');
  expect(duel.getAttribute('data-dimmed')).toBe('false');
  expect(duel.textContent).toBe('Duel2 players · 1 watching');
  const four = screen.getByRole('button', { name: /Four/ });
  expect(four.getAttribute('data-dimmed')).toBe('true');
  expect(four.textContent).toBe('FourNeeds 4');
  for (const name of [/Duel/, /Alone/, /Four/]) {
    const tile = screen.getByRole('button', { name });
    expect(tile.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(tile);
  }
  expect(onChoose.mock.calls).toEqual([['duel'], ['solo'], ['four']]);
}

function hoistedAHostWhoOnlyChoosesSeesBotsFillSeats() {
  renderUi(() => (
    <SpaceLauncher
      can={{ chooseGame: true, setUpGame: false, managePeople: true }}
      hostName="bob"
      present={1}
      onChoose={mock()}
      games={[
        {
          key: 'duel',
          name: 'Duel',
          players: { counts: [2], bots: true },
        },
        {
          key: 'four',
          name: 'Four',
          players: { counts: [4], bots: false },
        },
      ]}
    />
  ));
  const duel = screen.getByRole('button', { name: /Duel/ });
  expect(duel.getAttribute('data-dimmed')).toBe('false');
  expect(duel.textContent).toBe('Duel1 player + 1 bot');
  const four = screen.getByRole('button', { name: /Four/ });
  expect(four.getAttribute('data-dimmed')).toBe('true');
  expect(four.textContent).toBe('FourNeeds 4');
}

function hoistedWhereGuestsCannotSuggestTheirTilesOnly() {
  const view = renderUi(() => (
    <SpaceLauncher
      can={GUEST}
      hostName=""
      present={2}
      testIds={{ status: 'status' }}
      games={[
        {
          key: 'b',
          name: 'Beta',
          players: { counts: [2], bots: false },
        },
      ]}
    />
  ));
  expect(screen.getByTestId('status').textContent).toBe(
    'The host is choosing a game'
  );
  expect(view.container.textContent).not.toMatch(/suggest/i);
  expect(
    screen.getByRole('button', { name: /Beta/ }).getAttribute('aria-disabled')
  ).toBe('true');
}

function hoistedHostSeesQuickActionsAndLaunchesThem() {
  const onAction = mock<(action: SpaceLauncherAction) => void>();
  renderUi(() => (
    <SpaceLauncher
      can={HOST_CAN}
      hostName="bob"
      present={1}
      games={[
        {
          key: 'chess',
          name: 'Chess',
          players: { counts: [2], bots: true },
        },
      ]}
      quickActions={[
        {
          key: 'chess:puzzle',
          gameKey: 'chess',
          screen: 'puzzle',
          title: 'Chess',
          caption: 'Rated puzzles',
          testId: 'quick-chess-puzzle',
        },
      ]}
      onAction={onAction}
    />
  ));
  expect(screen.getByText('Play now')).toBeDefined();
  const shortcut = screen.getByRole('button', { name: 'Chess Rated puzzles' });
  expect(shortcut).toBe(screen.getByTestId('quick-chess-puzzle'));
  fireEvent.click(shortcut);
  expect(onAction.mock.calls.map(([call]) => call.key)).toEqual([
    'chess:puzzle',
  ]);
}

function hoistedGuestDoesNotSeeQuickActions() {
  renderUi(() => (
    <SpaceLauncher
      can={GUEST}
      hostName="bob"
      present={2}
      games={[
        {
          key: 'chess',
          name: 'Chess',
          players: { counts: [2], bots: true },
        },
      ]}
      quickActions={[
        {
          key: 'chess:puzzle',
          gameKey: 'chess',
          screen: 'puzzle',
          title: 'Chess',
          caption: 'Rated puzzles',
        },
      ]}
    />
  ));
  expect(screen.queryByText('Play now')).toBeNull();
}

describe('SpaceLauncher', () => {
  // regression: space-launcher-singular-human
  test(
    'a watching guest sees one player in the host’s bot-filled games',
    hoistedAWatchingGuestSeesOnePlayerIn
  );

  test(
    'a guest suggests a game that fits; one too few are here for cannot be suggested',
    hoistedAGuestSuggestsAGameThatFits
  );

  test(
    'the host picks any game; more people than seats watch, too few is dimmed',
    hoistedTheHostPicksAnyGameMorePeople
  );

  // regression: space-launcher-host-dims-bot-games
  test(
    'a host is not shown a game dimmed when bots can fill its seats',
    hoistedAHostWhoOnlyChoosesSeesBotsFillSeats
  );

  test(
    'where guests cannot suggest, their tiles only show and nothing offers it',
    hoistedWhereGuestsCannotSuggestTheirTilesOnly
  );

  test(
    'the host sees quick actions and clicking one triggers onAction',
    hoistedHostSeesQuickActionsAndLaunchesThem
  );

  test(
    'guests do not see host quick actions',
    hoistedGuestDoesNotSeeQuickActions
  );
});

// regression: space-quick-actions-push-games-on-connect
test('quick actions hold their place while the room connects', () => {
  const [connecting, setConnecting] = createSignal(true);
  renderUi(() => (
    <SpaceSessionStatusProvider
      content={null}
      readOnly={connecting()}
      paused={connecting()}
    >
      <SpaceLauncher
        can={HOST_CAN}
        hostName="bob"
        present={1}
        games={[
          { key: 'chess', name: 'Chess', players: { counts: [2], bots: true } },
        ]}
        quickActions={[
          {
            key: 'chess:puzzle',
            gameKey: 'chess',
            screen: 'puzzle',
            title: 'Chess',
            caption: connecting() ? 'Puzzles' : 'Rated puzzles',
          },
        ]}
      />
    </SpaceSessionStatusProvider>
  ));
  const shortcut = screen.getByRole('button', { name: 'Chess Puzzles' });
  setConnecting(false);
  flush();
  expect(screen.getByRole('button', { name: 'Chess Rated puzzles' })).toBe(
    shortcut
  );
});

test('host launcher does not mount a hint paragraph while connecting that disappears on connect', () => {
  const [paused, setPaused] = createSignal(true);
  const { container } = renderUi(() => (
    <SpaceSessionStatusProvider
      content={null}
      readOnly={paused()}
      paused={paused()}
    >
      <SpaceLauncher
        can={HOST_CAN}
        hostName="bob"
        present={1}
        games={[
          { key: 'chess', name: 'Chess', players: { counts: [2], bots: true } },
        ]}
      />
    </SpaceSessionStatusProvider>
  ));
  const statusSection = container.querySelector(
    '[data-component="SpaceLauncher"] > section'
  );
  expect(statusSection?.querySelector('p')).toBeNull();
  setPaused(false);
  flush();
  expect(statusSection?.querySelector('p')).toBeNull();
});

test('guest launcher remounts the hint paragraph and spinner when hint text changes', () => {
  const [paused, setPaused] = createSignal(true);
  const { container } = renderUi(() => (
    <SpaceSessionStatusProvider
      content={null}
      readOnly={paused()}
      paused={paused()}
    >
      <SpaceLauncher
        can={GUEST}
        hostName="bob"
        present={2}
        games={[
          { key: 'chess', name: 'Chess', players: { counts: [2], bots: true } },
        ]}
        onSuggest={mock()}
      />
    </SpaceSessionStatusProvider>
  ));
  const initialHint = container.querySelector(
    '[data-component="SpaceLauncher"] > section p'
  );
  const initialSpinner = initialHint?.querySelector(
    '[data-component="Spinner"]'
  );
  expect(initialHint?.textContent).toContain(
    'Game choices will update when the space reconnects.'
  );
  expect(initialSpinner).not.toBeNull();

  setPaused(false);
  flush();

  const nextHint = container.querySelector(
    '[data-component="SpaceLauncher"] > section p'
  );
  const nextSpinner = nextHint?.querySelector('[data-component="Spinner"]');
  expect(nextHint?.textContent).toContain(
    "You'll join as soon as it starts. Tap a game to suggest it."
  );
  expect(nextHint).not.toBe(initialHint);
  expect(nextSpinner).not.toBeNull();
  expect(nextSpinner).not.toBe(initialSpinner);
});

test('a quick action keeps its place when someone arrives', () => {
  const action = (gameKey: string, screenName: string) => ({
    key: `${gameKey}:${screenName}`,
    gameKey,
    screen: screenName,
    title: gameKey,
    caption: screenName,
    testId: `quick-${gameKey}-${screenName}`,
  });
  const alone = [
    action('numberlink', 'puzzles'),
    action('sokoban', 'puzzles'),
    action('chess', 'bots'),
    action('connect-four', 'bots'),
  ];
  const together = [
    action('chess', 'friends'),
    action('connect-four', 'friends'),
    action('numberlink', 'puzzles'),
    action('sokoban', 'puzzles'),
  ];
  const [quickActions, setQuickActions] = createSignal(alone);
  const { container } = renderUi(() => (
    <SpaceLauncher
      can={HOST_CAN}
      hostName="bob"
      present={1}
      games={[
        { key: 'chess', name: 'Chess', players: { counts: [2], bots: true } },
      ]}
      quickActions={quickActions()}
    />
  ));
  const shown = () =>
    [...container.querySelectorAll('[data-testid^="quick-"]')].map((card) =>
      card.getAttribute('data-testid')
    );
  const expected = [
    'quick-numberlink-puzzles',
    'quick-sokoban-puzzles',
    'quick-chess-friends',
    'quick-connect-four-friends',
  ];
  setQuickActions(together);
  flush();
  expect(shown()).toEqual(expected);
  setQuickActions(alone);
  flush();
  expect(shown()).toEqual(alone.map((each) => each.testId));
});
