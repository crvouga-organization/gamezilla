import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { RoomClientsProvider } from '@platform/room-client/room-clients-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { TournamentWithdrawal } from '@product/game-session-client/tournament-arena';
import { TournamentView } from '@product/game-session-client/tournament-route';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import {
  type Tournament,
  type TournamentRequest,
  tournamentRevision,
} from '@product/game-session-shared/space-tournament';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import {
  SpacesNavProvider,
  useSpacesNavBack,
} from '@product/spaces-client/spaces-nav-context';
import { SPACE_ROOM_NAME } from '@product/spaces-client/use-space-room-selector';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createMemo, flush } from 'solid-js';
import {
  type MountOptions,
  racePresentation,
  raceRules,
  syncEngine,
  tournamentActions,
  tournamentRoom,
} from './tournament-controls-fixture';

afterEach(cleanup);

function captureNavigation() {
  let back = () => {};
  function CaptureBack() {
    const handler = useSpacesNavBack();
    back = () => handler()?.();
    return null;
  }
  return { CaptureBack, back: () => back() };
}

function renderTournament(options: MountOptions) {
  const time = createHarnessClock();
  const sent: TournamentRequest[] = [];
  const opened: (string | undefined)[] = [];
  let gamesOpened = 0;
  const { CaptureBack, back } = captureNavigation();
  const room = tournamentRoom(options);
  const rules = createTurnGames([
    { rules: raceRules, capabilities: { 'vs-human': {} } },
  ]);
  const result = renderWithI18n(() => {
    const actions = tournamentActions(options, sent);
    const spaceGames = createMemo(() => ({ current: null, history: [] }));
    return (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext collection={{ width: options.width ?? 390, height: 720 }}>
          <ModerationProvider rules={shippedModerationRules()}>
            <SyncEngineProvider value={syncEngine}>
              <TurnGamesProvider
                rules={rules}
                presentations={[racePresentation]}
              >
                <RoomClientsProvider rooms={new Map([[SPACE_ROOM_NAME, room]])}>
                  <SpacesNavProvider>
                    <CaptureBack />
                    <TournamentView
                      route={{
                        gameId: 'race',
                        view: { tournament: options.archive ?? '' },
                        myId: options.me ?? 'alice',
                        model: {
                          spaceGames,
                          spaceRecord: () => undefined,
                        },
                        choose: (view) => opened.push(view?.tournament),
                        select: () => undefined,
                        onPlayFriends: () => gamesOpened++,
                      }}
                      actions={actions}
                    />
                  </SpacesNavProvider>
                </RoomClientsProvider>
              </TurnGamesProvider>
            </SyncEngineProvider>
          </ModerationProvider>
        </TaskContext>
      </ClockProvider>
    );
  });
  return {
    ...result,
    sent,
    opened,
    back,
    gamesOpened: () => gamesOpened,
  };
}

test('past tournaments keep absolute numbers and open the chosen cup within a phone window', () => {
  const { opened } = renderTournament({
    entries: Array.from({ length: 200 }, (_, index) => ({
      id: `cup-${String(index)}`,
      game: 'race',
      seats: 2,
      players: ['alice', 'bob'],
      createdAt: 1,
      first: 0,
      limit: 1,
    })),
  });
  const cups = screen.getAllByTestId('tournament-archive');
  expect(cups.length).toBeLessThan(20);
  const second = cups[1];
  if (!second) throw new Error('Missing second tournament');
  expect(second.textContent).toContain('#199');
  fireEvent.click(second);
  expect(opened).toEqual(['cup-1']);
});

// regression: past-tournament-dated-in-utc
test('a past tournament carries the day it was played, in words', () => {
  renderTournament({
    entries: [
      {
        id: 'cup',
        game: 'race',
        seats: 2,
        players: ['alice', 'bob'],
        createdAt: Date.UTC(2026, 11, 28, 12),
        first: 0,
        limit: 1,
      },
    ],
  });
  expect(screen.getByTestId('tournament-archive').textContent).toContain(
    'Dec 28, 2026'
  );
});

test('creation keeps its primary action and combines format and scoring in help', () => {
  renderTournament({ host: true });

  const create = screen.getByTestId('tournament-create');
  expect(create).toHaveAttribute('data-component', 'Button');
  expect(create).toHaveAttribute('data-variant', 'solid');
  expect(create).toHaveAttribute('data-face', 'primary');
  expect(create).toHaveAttribute('data-size', 'lg');
  expect(create.closest('[data-component="Surface"]')).toBeNull();
  expectInLobbyFooter('tournament-create');

  const rulesToggle = screen.getByTestId('tournament-rules');
  expect(rulesToggle.tagName).toBe('BUTTON');
  expect(rulesToggle).toHaveAttribute('aria-expanded', 'false');
  expect(rulesToggle).toHaveAttribute('aria-haspopup', 'dialog');
  expect(screen.queryByText(/Each group of 2 plays once/)).toBeNull();

  fireEvent.click(rulesToggle);
  flush();
  expect(rulesToggle).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText(/Each group of 2 plays once/)).toBeVisible();
  expect(
    screen.getByText(/Win 3 · Shared win 2 · Draw 1 · Loss 0/)
  ).toBeInTheDocument();
});

test('the host can fold away a scheduled start without losing the delay', () => {
  const { sent } = renderTournament({ host: true });
  const settings = screen.getByTestId('tournament-settings');
  expect(settings).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(settings);
  fireEvent.click(screen.getByTestId('tournament-delay-60'));
  fireEvent.click(settings);
  expect(settings).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(screen.getByTestId('tournament-create'));
  expect(sent).toEqual([
    { operation: 'create', game: 'race', delayMinutes: 60 },
  ]);
});

function expectInLobbyFooter(id: string) {
  const command = screen.getByTestId(id);
  expect(screen.getByRole('contentinfo').contains(command)).toBe(true);
  expect(command.classList.contains('w-full')).toBe(true);
}

function expectFlatRegistrationLayout() {
  for (const id of [
    'tournament-registration',
    'tournament-start',
    'tournament-leave',
    'tournament-manage',
  ]) {
    expect(
      screen.getByTestId(id).closest('[data-component="Surface"]')
    ).toBeNull();
  }
  expectInLobbyFooter('tournament-start');
  expectInLobbyFooter('tournament-leave');
}

function manageRegistration() {
  fireEvent.click(screen.getByTestId('tournament-manage'));
  flush();
  return screen.getByTestId('tournament-close');
}

test('registration, close, and live fixture controls render as solid or outlined buttons rather than ghost text', () => {
  const registration: Tournament = {
    id: 'cup-1',
    game: 'race',
    seats: 2,
    players: ['alice', 'bob'],
    createdAt: 1,
    first: null,
    limit: null,
  };
  const { container } = renderTournament({
    entries: [registration],
    host: true,
    me: 'alice',
    fixture: 'cup-1',
  });

  expectFlatRegistrationLayout();
  const roster = screen.getByRole('table', { name: 'Registered players' });
  expect(roster).toHaveTextContent('2/6 players');
  const rows = screen.getAllByRole('row');
  expect(rows).toHaveLength(2);
  expect(rows[0]).toHaveTextContent('You');
  expect(rows[1]).not.toHaveTextContent('You');
  expect(screen.getByTestId('tournament-start')).toHaveAttribute(
    'data-face',
    'primary'
  );
  expect(screen.getByTestId('tournament-leave')).toHaveAttribute(
    'data-face',
    'neutral-outline'
  );
  expect(screen.getByTestId('tournament-watch')).toHaveAttribute(
    'data-face',
    'primary'
  );
  const cancel = manageRegistration();
  expect(cancel).toHaveAttribute('data-face', 'danger-outline');
  fireEvent.click(cancel);
  flush();
  expect(screen.getByRole('dialog')).toContainElement(
    screen.getByTestId('tournament-confirm')
  );
  expect(screen.getByTestId('tournament-confirm')).toHaveAttribute(
    'data-face',
    'danger'
  );
  expect(screen.getByRole('button', { name: 'Go back' })).toHaveAttribute(
    'data-face',
    'neutral-outline'
  );
  expect(
    container.querySelectorAll(
      '[data-component="Button"][data-variant="ghost"]'
    )
  ).toHaveLength(0);
});

test('a full arena lists every entrant in registration order and disables joining', () => {
  const players = Array.from({ length: 8 }, (_, i) => `player-${i}`);
  renderTournament({
    entries: [
      {
        id: 'full',
        game: 'race',
        seats: 2,
        players,
        format: 'arena',
        durationMinutes: 5,
        createdAt: 1,
        first: null,
        limit: null,
      },
    ],
    host: false,
  });
  expect(screen.getByTestId('tournament-registration')).toHaveTextContent(
    '8/8 players'
  );
  expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(
    players.map((_, i) => String(i + 1))
  );
  expect(screen.queryByText('You')).toBeNull();
  expect(screen.getByTestId('tournament-join')).toBeDisabled();
});

test('guests joining open registration see Join tournament as a primary button', () => {
  const registration: Tournament = {
    id: 'cup-2',
    game: 'race',
    seats: 2,
    players: ['alice'],
    createdAt: 1,
    first: null,
    limit: null,
  };
  renderTournament({
    entries: [registration],
    host: false,
    me: 'bob',
  });

  expectInLobbyFooter('tournament-join');
  expect(screen.getByTestId('tournament-join')).toHaveAttribute(
    'data-face',
    'primary'
  );
});

test('arena pairing and withdrawal controls render as outlined and danger-outlined buttons', () => {
  const arena: Tournament = {
    id: 'arena-1',
    game: 'race',
    format: 'arena',
    durationMinutes: 15,
    createdAt: 0,
    endsAt: 900_000,
    seats: 2,
    players: ['alice', 'bob'],
    first: 0,
    limit: null,
  };
  const room = tournamentRoom({ entries: [arena] });
  const { container } = renderWithI18n(() => (
    <TaskContext scope="content">
      <RoomClientsProvider rooms={new Map([[SPACE_ROOM_NAME, room]])}>
        <SpacesNavProvider>
          <TournamentWithdrawal
            entry={arena}
            me="alice"
            actions={{
              disabled: () => false,
              send: async () => undefined,
            }}
          />
        </SpacesNavProvider>
      </RoomClientsProvider>
    </TaskContext>
  ));

  expect(screen.getByTestId('tournament-arena-pause')).toHaveAttribute(
    'data-face',
    'neutral-outline'
  );
  expect(screen.getByTestId('tournament-arena-withdraw')).toHaveAttribute(
    'data-face',
    'danger-outline'
  );
  fireEvent.click(screen.getByTestId('tournament-arena-withdraw'));
  flush();
  expect(screen.getByTestId('tournament-arena-confirm')).toHaveAttribute(
    'data-face',
    'danger-outline'
  );
  expect(screen.getByTestId('tournament-arena-stay')).toHaveAttribute(
    'data-face',
    'neutral-outline'
  );
  expect(
    container.querySelectorAll(
      '[data-component="Button"][data-variant="ghost"]'
    )
  ).toHaveLength(0);
});

const waitingCup: Tournament = {
  id: 'cup',
  game: 'race',
  seats: 2,
  players: ['alice'],
  createdAt: 1,
  first: null,
  limit: null,
};

test('Back dismisses cancellation before leaving registration', () => {
  const { back, opened, sent } = renderTournament({ entries: [waitingCup] });
  expect(screen.getByText('Waiting for one more player.')).toBeVisible();
  fireEvent.click(manageRegistration());
  flush();
  expect(screen.getByTestId('tournament-confirm')).toBeVisible();
  back();
  flush();
  expect(screen.queryByTestId('tournament-confirm')).toBeNull();
  expect(screen.getByTestId('tournament-start')).toBeDisabled();
  expect(screen.getByTestId('tournament-leave')).toBeEnabled();
  expect(opened).toEqual([]);
  expect(sent).toEqual([]);
  back();
  expect(opened).toEqual([undefined]);
});

test('a missing archive returns to tournaments without offering creation', () => {
  const { back, opened } = renderTournament({ archive: 'old' });
  expect(screen.queryByTestId('tournament-create')).toBeNull();
  back();
  expect(opened).toEqual(['']);
});

test.each([390, 1280])(
  'reopen the assigned game setup at width %i',
  (width) => {
    const { gamesOpened } = renderTournament({
      width,
      entries: [{ ...waitingCup, first: 0, players: ['alice', 'bob'] }],
      current: {
        ...newGameSession({ id: 'game', creator: 'alice', position: 'race' }),
        ...(width === 390
          ? { tournamentPairing: 'cup', tournamentSeats: ['alice', 'bob'] }
          : { tournamentId: 'cup' }),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open game setup' }));
    expect(gamesOpened()).toBe(1);
  }
);

test('a different game setup does not appear in this tournament', () => {
  renderTournament({
    entries: [{ ...waitingCup, first: 0, players: ['alice', 'bob'] }],
    current: {
      ...newGameSession({ id: 'game', creator: 'alice', position: 'race' }),
      tournamentId: 'other',
    },
  });
  expect(screen.queryByTestId('tournament-watch')).toBeNull();
});

test('Back keeps the entrant in the Arena when withdrawal is unconfirmed', () => {
  const { back, opened, sent } = renderTournament({
    entries: [
      {
        ...waitingCup,
        format: 'arena',
        durationMinutes: 15,
        endsAt: 900_000,
        players: ['alice', 'bob'],
        first: 0,
      },
    ],
    host: false,
  });
  fireEvent.click(screen.getByTestId('tournament-arena-withdraw'));
  flush();
  expect(screen.getByTestId('tournament-arena-confirm')).toBeVisible();
  back();
  flush();
  expect(screen.getByTestId('tournament-arena-withdraw')).toBeVisible();
  expect(opened).toEqual([]);
  expect(sent).toEqual([]);
});

test('a host short of players can join before starting', () => {
  const { sent } = renderTournament({ entries: [waitingCup], me: 'bob' });
  expect(screen.getByTestId('tournament-start')).toBeDisabled();
  const join = screen.getByTestId('tournament-join');
  expect(join).toHaveAttribute('data-face', 'primary');
  fireEvent.click(join);
  expect(sent).toEqual([{ operation: 'join', id: 'cup' }]);
});

test('a host can take a place before the start time unless deciding to cancel', () => {
  const { sent } = renderTournament({
    entries: [{ ...waitingCup, players: ['alice', 'bob'], startsAt: 60_000 }],
    me: 'carol',
  });
  const join = screen.getByTestId('tournament-join');
  expect(join).toHaveAttribute('data-face', 'primary');
  expect(screen.getByTestId('tournament-start')).toBeDisabled();
  fireEvent.click(manageRegistration());
  flush();
  expect(join).toBeDisabled();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(join).toBeEnabled();
  expect(sent).toEqual([]);
});

test('a cancelled registration offers no command the space would refuse', () => {
  renderTournament({
    entries: [{ ...waitingCup, limit: 0 }],
    archive: 'cup',
    me: 'bob',
  });
  expect(screen.getByTestId('tournament-registration')).toHaveTextContent(
    'Registration closed'
  );
  expect(screen.queryByTestId('tournament-start')).toBeNull();
  expect(screen.queryByTestId('tournament-join')).toBeNull();
  expect(screen.queryByRole('contentinfo')).toBeNull();
});

test('registered guests can leave their place while waiting for the host', () => {
  const { sent } = renderTournament({
    entries: [{ ...waitingCup, players: ['alice', 'bob'] }],
    host: false,
  });
  expect(screen.getByText(/Waiting for the host to start/)).toBeVisible();
  expect(screen.queryByTestId('tournament-start')).toBeNull();
  expect(screen.queryByTestId('tournament-manage')).toBeNull();
  fireEvent.click(screen.getByTestId('tournament-leave'));
  expect(sent).toEqual([{ operation: 'leave', id: 'cup' }]);
});

test('Given registration is open, when a player invites friends, then the space link controls open without a tournament command', () => {
  let shares = 0;
  const { sent } = renderTournament({
    entries: [waitingCup],
    share: () => shares++,
  });
  fireEvent.click(screen.getByTestId('tournament-share'));
  expect(shares).toBe(1);
  expect(sent).toEqual([]);
});

test.each([undefined, 'swiss'] as const)(
  'confirm withdrawal between games in %s',
  (format) => {
    const entry = {
      ...waitingCup,
      format,
      first: 0,
      players: ['alice', 'bob', 'carol', 'dave'],
    };
    const { sent } = renderTournament({ entries: [entry] });
    expect(screen.queryByTestId('tournament-arena-pause')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Withdraw from tournament' })
    );
    flush();
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm withdrawal' }));
    expect(sent).toEqual([
      { operation: 'withdraw', id: 'cup', expected: tournamentRevision(entry) },
    ]);
  }
);
