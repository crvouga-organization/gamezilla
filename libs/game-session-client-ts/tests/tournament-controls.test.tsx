import { afterEach, expect, test } from 'bun:test';
import { ArenaWithdrawal } from '@libs/game-session-client-ts/tournament-arena';
import { TournamentView } from '@libs/game-session-client-ts/tournament-route';
import type { Actions } from '@libs/game-session-client-ts/use-tournament-actions';
import {
  type GameSession,
  GameSessionsAttr,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  type Tournament,
  type TournamentRequest,
  TournamentsAttr,
} from '@libs/game-session-shared-ts/space-tournament';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { SpacesNavProvider } from '@libs/spaces-client-ts/spaces-nav-context';
import { SPACE_ROOM_NAME } from '@libs/spaces-client-ts/use-space-room-selector';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  OFFLINE_STATUS,
  readable,
} from '@pkgs/room-root-client-ts/room-client';
import {
  type AnyRoomClient,
  RoomClientsProvider,
} from '@pkgs/room-root-client-ts/room-clients-context';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
} from '@pkgs/turn-game-shared-ts/game-frame';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createMemo, flush } from 'solid-js';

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
    connect: () => Promise.resolve(undefined),
    disconnect: () => Promise.resolve(undefined),
    query: () => Promise.resolve([]),
    run: () => Promise.resolve({ changes: 1, lastInsertRowid: 0 }),
    transaction: (body) => body(syncEngine.db),
    prepare: unusedMember,
  },
  watch: () => ({
    getSnapshot: () => [],
    getHydrated: () => true,
    subscribe: () => () => undefined,
  }),
  openQuery: unusedMember,
  connect: () => Promise.resolve(undefined),
  disconnect: () => Promise.resolve(undefined),
  clearLocalData: () => Promise.resolve(undefined),
  waitForFirstSync: () => Promise.resolve(undefined),
  refreshQueries: () => Promise.resolve(undefined),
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
  const pending = createMemo(() => false);
  const error = createMemo(() => '');
  const fixture = createMemo(() => options.fixture);
  const playing = createMemo(() => false);
  const synced = createMemo(() => true);
  return {
    host: () => options.host ?? true,
    previous: () => null,
    fixture,
    canPair: () => false,
    playing,
    send: (request) =>
      new Promise<void>((resolve) => {
        sent.push(request);

        resolve();
      }),
    pending,
    error,
    synced,
    disabled: () => false,
  };
}

function renderTournament(options: MountOptions) {
  const time = createHarnessClock();
  const sent: TournamentRequest[] = [];
  const room = tournamentRoom(options);
  const rules = createTurnGames([
    { rules: raceRules, capabilities: { 'vs-human': {} } },
  ]);
  const result = renderWithI18n(() => {
    const actions = tournamentActions(options, sent);
    const spaceGames = createMemo(() => ({ current: null, history: [] }));
    return (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext scope="content">
          <ModerationProvider rules={shippedModerationRules()}>
            <SyncEngineProvider value={syncEngine}>
              <TurnGamesProvider
                rules={rules}
                presentations={[racePresentation]}
              >
                <RoomClientsProvider rooms={new Map([[SPACE_ROOM_NAME, room]])}>
                  <SpacesNavProvider>
                    <TournamentView
                      route={{
                        gameId: 'race',
                        view: { tournament: '' },
                        myId: options.me ?? 'alice',
                        model: {
                          spaceGames,
                          spaceRecord: () => undefined,
                        },
                        choose: () => undefined,
                        select: () => undefined,
                        onPlayFriends: () => undefined,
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
  return { ...result, sent };
}

test('create tournament is a solid primary CTA and scoring and rules is a disclosure card after the setup form', () => {
  const { container } = renderTournament({ host: true });

  const create = screen.getByTestId('tournament-create');
  expect(create).toHaveAttribute('data-component', 'Button');
  expect(create).toHaveAttribute('data-variant', 'solid');
  expect(create).toHaveAttribute('data-face', 'primary');
  expect(create).toHaveAttribute('data-size', 'lg');
  expect(create.closest('[data-component="Surface"]')).not.toBeNull();

  const rulesToggle = screen.getByTestId('tournament-rules');
  expect(rulesToggle.tagName).toBe('BUTTON');
  expect(rulesToggle).toHaveAttribute('aria-expanded', 'false');
  expect(
    rulesToggle.closest('[data-component="DisclosureCard"]')
  ).not.toBeNull();

  expect(
    create.compareDocumentPosition(rulesToggle) &
      Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();

  expect(
    container.querySelectorAll(
      '[data-component="Button"][data-variant="ghost"]'
    )
  ).toHaveLength(0);

  fireEvent.click(rulesToggle);
  flush();
  expect(rulesToggle).toHaveAttribute('aria-expanded', 'true');
  expect(
    screen.getByText(/Win 3 · Shared win 2 · Draw 1 · Loss 0/)
  ).toBeInTheDocument();
});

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
        <ArenaWithdrawal
          entry={arena}
          me="alice"
          actions={{
            disabled: () => false,
            send: () => Promise.resolve(undefined),
          }}
        />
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
