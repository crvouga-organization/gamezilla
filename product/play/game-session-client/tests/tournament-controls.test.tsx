import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import {
  type AnyRoomClient,
  RoomClientsProvider,
} from '@platform/room-client/room-clients-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-client/sync-status';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
} from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ArenaWithdrawal } from '@product/game-session-client/tournament-arena';
import { TournamentView } from '@product/game-session-client/tournament-route';
import type { Actions } from '@product/game-session-client/use-tournament-actions';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import {
  type Tournament,
  type TournamentRequest,
  TournamentsAttr,
} from '@product/game-session-shared/space-tournament';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { SpacesNavProvider, useSpacesNavBack } from '@product/spaces-client/spaces-nav-context';
import { SPACE_ROOM_NAME } from '@product/spaces-client/use-space-room-selector';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, flush } from 'solid-js';

afterEach(cleanup);

function fixed<T>(value: T) {
  return readable(
    () => value,
    () => () => {}
  );
}

function unusedMember(): never {
  throw new Error('sync engine member is not used by this test');
}

const syncEngine: SyncEngine = {
  db: {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
    run: async () => ({ changes: 1, lastInsertRowid: 0 }),
    transaction: (body) => body(syncEngine.db),
    prepare: unusedMember,
  },
  watch: () => ({
    getSnapshot: () => [],
    getHydrated: () => true,
    subscribe: () => () => undefined,
  }),
  openQuery: unusedMember,
  connect: async () => undefined,
  disconnect: async () => undefined,
  clearLocalData: async () => undefined,
  waitForFirstSync: async () => undefined,
  refreshQueries: async () => undefined,
  subscribeQuery: unusedMember,
  subscribeQueries: unusedMember,
  status: {
    getSnapshot: () => INITIAL_SYNC_STATUS,
    subscribe: () => () => undefined,
  },
  mutationOutcome: unusedMember,
  mutationFeedback: unusedMember,
  listRejections: unusedMember,
  unheardRefusals: unusedMember,
  pendingMutationCount: unusedMember,
  wakeUploads: () => undefined,
  notifyLocalMutation: () => undefined,
  ensurePush: () => undefined,
  openOperation: unusedMember,
  blobs: { put: unusedMember },
  cancelUnacceptedMutation: unusedMember,
  registerMutationDrain: unusedMember,
};

const raceRules: GameRules = {
  id: 'race',
  initial: () => 'race',
  recognizes: (fen) => fen === 'race',
  play: () => null,
  replay: () => 'race',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const racePresentation: GamePresentation<JSX.Element> = {
  id: 'race',
  name: () => 'Race',
  canFlip: false,
  Board: () => null,
  sideLabel: (side) => side,
  endingDescription: String,
  endingLabel: String,
  cues: () => [],
  frame: {
    drawOffers: false,
    players: fixedPlayers(2),
    options: [],
    seats: standardSeats(),
    createBoard: boardOnly(() => null),
    turnStatus: () => null,
    result: () => ({ scoreLabel: null, standings: [] }),
  },
};

type MountOptions = {
  entries?: Tournament[];
  archive?: string;
  width?: number;
  host?: boolean;
  me?: string;
  fixture?: string | undefined;
  current?: GameSession | null;
};

function tournamentRoom(options: MountOptions): AnyRoomClient {
  return {
    state: fixed({
      ...TournamentsAttr(options.entries ?? []),
      ...GameSessionsAttr({ current: options.current ?? null, history: [] }),
    }),
    status: fixed(OFFLINE_STATUS),
    history: fixed([]),
    roster: fixed([]),
    command: () => {
      throw new Error('Unexpected room command');
    },
  };
}

function tournamentActions(
  options: MountOptions,
  sent: TournamentRequest[]
): Actions {
  const [pending] = createSignal(false);
  const [error] = createSignal('');
  return {
    host: () => options.host ?? true,
    previous: () => null,
    fixture: createMemo(() => options.fixture),
    canPair: () => false,
    playing: createMemo(() => false),
    send: async (request) => {
      sent.push(request);
    },
    pending,
    error,
    synced: createMemo(() => true),
    disabled: () => false,
  };
}

function renderTournament(options: MountOptions) {
  const time = createHarnessClock();
  const sent: TournamentRequest[] = [];
  const opened: (string | undefined)[] = [];
  let gamesOpened = 0;
  let back = () => {};
  function CaptureBack() {
    const handler = useSpacesNavBack();
    back = () => handler()?.();
    return null;
  }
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
  return { ...result, sent, opened, back: () => back(), gamesOpened: () => gamesOpened };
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

test('creation keeps its primary action and combines format and scoring in help', () => {
  renderTournament({ host: true });

  const create = screen.getByTestId('tournament-create');
  expect(create).toHaveAttribute('data-component', 'Button');
  expect(create).toHaveAttribute('data-variant', 'solid');
  expect(create).toHaveAttribute('data-face', 'primary');
  expect(create).toHaveAttribute('data-size', 'lg');
  expect(create.closest('[data-component="Surface"]')).toBeNull();
  expect(create.classList.contains('w-full')).toBe(true);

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
  fireEvent.click(screen.getByTestId('tournament-delay'));
  fireEvent.click(screen.getByTestId('tournament-delay-60'));
  fireEvent.click(settings);
  expect(settings).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(screen.getByTestId('tournament-create'));
  expect(sent).toEqual([
    { operation: 'create', game: 'race', delayMinutes: 60 },
  ]);
});

function expectFlatRegistrationLayout() {
  for (const id of [
    'tournament-registration',
    'tournament-start',
    'tournament-leave',
    'tournament-close',
  ]) {
    expect(
      screen.getByTestId(id).closest('[data-component="Surface"]')
    ).toBeNull();
  }
  expect(
    screen.getByTestId('tournament-start').classList.contains('flex-1')
  ).toBe(true);
  expect(
    screen.getByTestId('tournament-leave').classList.contains('flex-1')
  ).toBe(true);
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
  expect(screen.getByTestId('tournament-close')).toHaveAttribute(
    'data-face',
    'danger-outline'
  );

  fireEvent.click(screen.getByTestId('tournament-close'));
  flush();
  expect(
    screen
      .getByTestId('tournament-confirm')
      .closest('[data-component="Surface"]')
  ).toBeNull();
  expect(screen.getByTestId('tournament-confirm')).toHaveAttribute(
    'data-face',
    'danger-outline'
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

  expect(
    screen.getByTestId('tournament-join').classList.contains('flex-1')
  ).toBe(true);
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
  const room: AnyRoomClient = {
    state: fixed(GameSessionsAttr({ current: null, history: [] })),
    status: fixed(OFFLINE_STATUS),
    history: fixed([]),
    roster: fixed([]),
    command: () => {
      throw new Error('Unexpected room command');
    },
  };
  const { container } = renderWithI18n(() => (
    <TaskContext scope="content">
      <RoomClientsProvider rooms={new Map([[SPACE_ROOM_NAME, room]])}>
        <SpacesNavProvider>
        <ArenaWithdrawal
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
  id: 'cup', game: 'race', seats: 2, players: ['alice'], createdAt: 1, first: null, limit: null,
};

test('Back dismisses cancellation before leaving registration', () => {
  const { back, opened, sent } = renderTournament({ entries: [waitingCup] });
  expect(screen.getByText('Waiting for one more player.')).toBeVisible();
  fireEvent.click(screen.getByTestId('tournament-close'));
  flush();
  back();
  flush();
  expect(screen.queryByTestId('tournament-confirm')).toBeNull();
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

test.each([390, 1280])('reopen the assigned game setup at width %i', (width) => {
  const {gamesOpened} = renderTournament({
    width,
    entries: [{...waitingCup, first: 0, players: ['alice','bob']}],
    current: {...newGameSession({id:'game',creator:'alice', position:'race'}), tournamentId: 'cup'},
  });
  fireEvent.click(screen.getByRole('button', {name:'Open game setup'}));
  expect(gamesOpened()).toBe(1);
});

test('a different game setup does not appear in this tournament', () => {
  renderTournament({
    entries: [{...waitingCup, first: 0, players: ['alice','bob']}],
    current: {...newGameSession({id:'game',creator:'alice', position:'race'}), tournamentId: 'other'},
  });
  expect(screen.queryByTestId('tournament-watch')).toBeNull();
});

test('Back keeps the entrant in the Arena when withdrawal is unconfirmed', () => {
  const { back, opened, sent } = renderTournament({
    entries: [{
      ...waitingCup, format: 'arena', durationMinutes: 15, endsAt: 900_000,
      players: ['alice', 'bob'], first: 0,
    }],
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
  expect(sent).toEqual([{operation: 'join', id: 'cup'}]);
});

test('registered guests know the host starts the game', () => {
  renderTournament({ entries: [{...waitingCup, players: ['alice', 'bob']}], host: false });
  expect(screen.getByText(/Waiting for the host to start/)).toBeVisible();
  expect(screen.queryByTestId('tournament-start')).toBeNull();
});
