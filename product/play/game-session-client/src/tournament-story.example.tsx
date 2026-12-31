import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import {
  type AnyRoomClient,
  RoomClientsProvider,
} from '@platform/room-client/room-clients-context';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  createTurnGames,
  GAME_SIDES,
} from '@platform/turn-game-shared/game-rules';
import {
  type GameSession,
  type GameSessionSide,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import {
  type Tournament,
  type TournamentRequest,
  TournamentsAttr,
} from '@product/game-session-shared/space-tournament';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { SpacesNavProvider } from '@product/spaces-client/spaces-nav-context';
import {
  AVERY,
  CASEY,
  JORDAN,
  MORGAN,
  ROBIN,
  SAM,
} from '@product/spaces-client/spaces-story.example';
import { SPACE_ROOM_NAME } from '@product/spaces-client/use-space-room-selector';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, untrack } from 'solid-js';
import {
  CONNECT_FOUR_GAMES,
  CONNECT_FOUR_PRESENTATION,
  CONNECT_FOUR_RULES,
  connectFourAfter,
} from './connect-four-story-game.example';
import { TournamentView } from './tournament-route';
import type { Actions } from './use-tournament-actions';
import type { WeeklyView } from './weekly-standings-view';

export const STORY_NOW = 1_700_000_000_000;
const MINUTE = 60_000;

const PEOPLE = [AVERY, JORDAN, MORGAN, ROBIN, SAM, CASEY];

type Row = Record<string, unknown>;

function isRowList<T extends Row>(rows: readonly Row[]): rows is readonly T[] {
  return rows.every((row) => typeof row === 'object' && row !== null);
}

function profileRows<T extends Row>(statement: Sql<T>): readonly T[] {
  const rows: readonly Row[] = PEOPLE.filter((person) =>
    statement.values.includes(person.id)
  ).map((person) => ({
    id: person.id,
    username: person.name,
    account_kind: 'account',
  }));
  if (!isRowList<T>(rows)) throw new Error('story rows must be records');
  return rows;
}

function unused(): never {
  throw new Error('This story never calls the sync engine');
}

const storyEngine: SyncEngine = {
  db: {
    connect: async () => undefined,
    disconnect: async () => undefined,
    query: async () => [],
    run: async () => ({ changes: 0, lastInsertRowid: 0 }),
    transaction: (body) => body(storyEngine.db),
    prepare: unused,
  },
  watch: (statement) => {
    const rows = profileRows(statement);
    return {
      getSnapshot: () => rows,
      getHydrated: () => true,
      subscribe: () => () => undefined,
    };
  },
  openQuery: unused,
  connect: async () => undefined,
  disconnect: async () => undefined,
  clearLocalData: async () => undefined,
  waitForFirstSync: async () => undefined,
  refreshQueries: async () => undefined,
  subscribeQuery: unused,
  subscribeQueries: unused,
  status: {
    getSnapshot: () => INITIAL_SYNC_STATUS,
    subscribe: () => () => undefined,
  },
  mutationOutcome: unused,
  mutationFeedback: unused,
  listRejections: unused,
  unheardRefusals: unused,
  pendingMutationCount: unused,
  wakeUploads: () => undefined,
  ensurePush: () => undefined,
  openOperation: unused,
  blobs: { put: unused },
  cancelUnacceptedMutation: unused,
  registerMutationDrain: unused,
};

function fixed<T>(value: T) {
  return readable(
    () => value,
    () => () => undefined
  );
}

const WHITE_WINS = [0, 1, 0, 1, 0, 1, 0];
const BLACK_WINS = [0, 1, 0, 1, 0, 1, 2, 1];

export function playedGame(
  id: string,
  players: readonly [string, string],
  over: Partial<GameSession> & {
    readonly winner?: GameSessionSide | 'draw';
  } = {}
): GameSession {
  const { winner = 'white', ...changes } = over;
  const [white, black] = players;
  return {
    ...newGameSession({
      id,
      creator: white,
      position: connectFourAfter(winner === 'black' ? BLACK_WINS : WHITE_WINS),
    }),
    black: { kind: 'person', person: black },
    status: 'completed',
    startedAt: STORY_NOW - 20 * MINUTE,
    endedAt: STORY_NOW - 15 * MINUTE,
    outcome: winner === 'draw' ? 'draw' : `${winner} wins by four in a row`,
    ...changes,
  };
}

const EVERYONE = [AVERY.id, JORDAN.id, MORGAN.id, ROBIN.id, SAM.id];

export function tournament(over: Partial<Tournament> = {}): Tournament {
  return {
    id: 'autumn-cup',
    game: games.connectFour,
    seats: 2,
    players: EVERYONE.slice(0, 4),
    createdAt: STORY_NOW - 30 * MINUTE,
    first: null,
    limit: null,
    ...over,
  };
}

export function arena(over: Partial<Tournament> = {}): Tournament {
  return tournament({
    id: 'arena',
    format: 'arena',
    durationMinutes: 15,
    endsAt: STORY_NOW + 10 * MINUTE,
    first: 0,
    ...over,
  });
}

export function fixtureGame(
  entry: Tournament,
  id: string,
  players: readonly [string, string],
  over: Parameters<typeof playedGame>[2] = {}
): GameSession {
  return playedGame(id, players, {
    tournamentId: entry.id,
    startedAt: STORY_NOW - 4 * MINUTE,
    endedAt: STORY_NOW - 2 * MINUTE,
    ...(entry.format === 'arena'
      ? { tournamentPairing: entry.id, tournamentSeats: [...players] }
      : {}),
    ...(entry.clock ?? {}),
    ...over,
  });
}

const FOUR_SEAT_GAMES = createTurnGames([
  {
    rules: { ...CONNECT_FOUR_RULES, sides: GAME_SIDES },
    capabilities: { 'vs-human': {} },
  },
]);

export type TournamentStoryArgs = {
  readonly entries: readonly Tournament[];
  readonly games: readonly GameSession[];
  readonly current: GameSession | null;
  readonly host: boolean;
  readonly fourSeats: boolean;
  readonly me: string;
  readonly synced: boolean;
  readonly pending: boolean;
  readonly error: string;
  readonly onSend: (request: TournamentRequest) => void;
  readonly onSelect: () => void;
  readonly onShare?: () => void;
};

function storyActions(args: TournamentStoryArgs): Actions {
  const live = createMemo(() => args.current?.status === 'active');
  return {
    host: () => args.host,
    previous: () => args.current?.id ?? null,
    fixture: createMemo(() =>
      live() ? args.current?.tournamentId : undefined
    ),
    share: () => args.onShare?.(),
    canPair: () => args.host && !live() && args.synced && !args.pending,
    playing: live,
    send: async (request) => args.onSend(request),
    pending: createMemo(() => args.pending),
    error: createMemo(() => args.error),
    synced: createMemo(() => args.synced),
    disabled: () => !args.synced || args.pending,
  };
}

function TournamentPage(props: {
  readonly args: TournamentStoryArgs;
}): JSX.Element {
  const args = untrack(() => props.args);
  const actions = storyActions(args);
  const [view, setView] = createSignal<WeeklyView>({ tournament: '' });
  const spaceGames = createMemo(() => ({
    current: args.current,
    history: [...args.games],
  }));
  return (
    <TournamentView
      route={{
        gameId: games.connectFour,
        get view() {
          return view();
        },
        get myId() {
          return args.me;
        },
        model: {
          spaceGames,
          spaceRecord: () => {
            args.onSelect();
            return undefined;
          },
        },
        choose: (next) => setView(next ?? { tournament: '' }),
        select: () => undefined,
        onPlayFriends: () => undefined,
      }}
      actions={actions}
    />
  );
}

export function TournamentStory(props: {
  readonly args: TournamentStoryArgs;
}): JSX.Element {
  const args = untrack(() => props.args);
  const room: AnyRoomClient = {
    state: untrack(() =>
      fixed({
        ...TournamentsAttr([...args.entries]),
        ...GameSessionsAttr({
          current: args.current,
          history: [...args.games],
        }),
      })
    ),
    status: fixed(OFFLINE_STATUS),
    history: fixed([]),
    roster: fixed([]),
    command: () => {
      throw new Error('This story never sends a room command');
    },
  };
  return (
    <ModerationProvider rules={shippedModerationRules()}>
      <SyncEngineProvider value={storyEngine}>
        <TurnGamesProvider
          rules={args.fourSeats ? FOUR_SEAT_GAMES : CONNECT_FOUR_GAMES}
          presentations={[CONNECT_FOUR_PRESENTATION]}
        >
          <RoomClientsProvider rooms={new Map([[SPACE_ROOM_NAME, room]])}>
            <SpacesNavProvider>
              <TournamentPage args={args} />
            </SpacesNavProvider>
          </RoomClientsProvider>
        </TurnGamesProvider>
      </SyncEngineProvider>
    </ModerationProvider>
  );
}
