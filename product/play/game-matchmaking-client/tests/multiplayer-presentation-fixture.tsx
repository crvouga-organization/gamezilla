import { Database } from 'bun:sqlite';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import type { Sql } from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import {
  boardOnly,
  fixedPlayers,
  type GameFrame,
} from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import type {
  GameRules,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';

import type { JSX } from '@solidjs/web';

export const MATCH: MultiplayerGame = {
  id: 'match',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'fixture:live',
  pgn: '',
  revision: 2,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: null,
  white_ms: null,
  black_ms: null,
  clock_at_ms: null,
  paused_at_ms: null,
  draw_offer_by: null,
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  stakes: 'rated',
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
};

export const VIEWER = {
  myId: 'alice',
  participant: true,
  opponentName: 'Bob',
  opponentRating: '1500',
};

type Profiles = Readonly<
  Record<string, string | { bot: string } | null | undefined>
>;

const DELETED_AT = '2026-11-26T21:44:20Z';

const unused = (member: string) => (): never => {
  throw new Error(`The matchmaking fixture does not use ${member}`);
};

export type Block = {
  readonly blocker: string;
  readonly blocked: string;
  readonly lifted?: boolean;
};

function addBlocks(db: Database, blocks: readonly Block[]): void {
  db.run(
    'CREATE TABLE friends_blocks (blocker_id TEXT, blocked_id TEXT, deleted_at TEXT)'
  );
  for (const { blocker, blocked, lifted } of blocks)
    db.run('INSERT INTO friends_blocks VALUES (?, ?, ?)', [
      blocker,
      blocked,
      lifted ? DELETED_AT : null,
    ]);
}

const builtTables = new Map<string, Database>();

function localTables(profiles: Profiles, blocks: readonly Block[]): Database {
  const entries = Object.entries(profiles).filter(
    ([, username]) => username !== undefined
  );
  const key = JSON.stringify([entries, blocks]);
  const built = builtTables.get(key);
  if (built) return built;
  const db = new Database(':memory:');
  db.run(
    'CREATE TABLE profile (id TEXT PRIMARY KEY, username TEXT, deleted_at TEXT, account_kind TEXT, created_at TEXT, username_changed_at TEXT, avatar_config TEXT)'
  );
  for (const [id, username] of entries) {
    db.run(
      'INSERT INTO profile (id, username, deleted_at, account_kind) VALUES (?, ?, ?, ?)',
      [
        id,
        username && typeof username === 'object'
          ? username.bot
          : (username ?? ''),
        username === null ? DELETED_AT : null,
        username && typeof username === 'object' ? 'synthetic' : null,
      ]
    );
  }
  addBlocks(db, blocks);
  builtTables.set(key, db);
  return db;
}

const engine = (profiles: Profiles, blocks: readonly Block[]): SyncEngine => ({
  db: new SqlClientImplBunSqlite(new Database(':memory:')),
  watch: <T extends Record<string, unknown>>(query: Sql<T>) => ({
    getSnapshot: () =>
      localTables(profiles, blocks)
        .query<T, string[]>(query.sql)
        .all(...query.values.map(String)),
    getHydrated: () => true,
    subscribe: () => () => undefined,
  }),
  openQuery: unused('openQuery'),
  connect: unused('connect'),
  disconnect: unused('disconnect'),
  clearLocalData: unused('clearLocalData'),
  waitForFirstSync: unused('waitForFirstSync'),
  refreshQueries: unused('refreshQueries'),
  subscribeQuery: () => ({
    unsubscribe: () => undefined,
    waitForFirstSync: () => Promise.resolve(),
  }),
  subscribeQueries: unused('subscribeQueries'),
  status: {
    getSnapshot: () => INITIAL_SYNC_STATUS,
    subscribe: () => () => undefined,
  },
  mutationOutcome: unused('mutationOutcome'),
  mutationFeedback: unused('mutationFeedback'),
  openOperation: unused('openOperation'),
  listRejections: unused('listRejections'),
  unheardRefusals: unused('unheardRefusals'),
  pendingMutationCount: unused('pendingMutationCount'),
  blobs: { put: unused('blobs.put') },
  cancelUnacceptedMutation: unused('cancelUnacceptedMutation'),
  wakeUploads: unused('wakeUploads'),
  ensurePush: unused('ensurePush'),
  registerMutationDrain: unused('registerMutationDrain'),
});

export function frameFixture(
  overrides: Partial<GameFrame<JSX.Element>> = {},
  seats: Partial<GameFrame<JSX.Element>['seats']> = {}
): GameFrame<JSX.Element> {
  return {
    drawOffers: true,
    players: fixedPlayers(2),
    options: [],
    seats: {
      stat: () => null,
      facts: () => [],
      out: () => false,
      ...seats,
    },
    createBoard: boardOnly(() => null),
    turnStatus: () => null,
    result: () => ({ scoreLabel: null, standings: [] }),
    ...overrides,
  };
}

export function presentationFixture(
  frame: GameFrame<JSX.Element>
): GamePresentation<JSX.Element> {
  return {
    id: 'fixture',
    name: () => 'Fleet',
    canFlip: true,
    cues: () => [],
    Board: () => null,
    sideLabel: (side) => side,
    frame,
    endingDescription: (reason) => reason,
    endingLabel: (reason) => reason,
  };
}

const fixtureRules: GameRules = {
  id: 'fixture',
  recognizes: unused('recognizes'),
  initial: unused('initial'),
  play: unused('play'),
  replay: unused('replay'),
  legal: unused('legal'),
  moves: unused('moves'),
  canWin: (position, side) => position !== `fixture:bare-${side}`,
};

const fixtureTurnGames: TurnGames = {
  games: [],
  forPosition: () => fixtureRules,
  byId: () => fixtureRules,
  turnsForPosition: () => fixtureRules,
  simulation: () => undefined,
  forControl: unused('forControl'),
  offers: () => false,
  capability: () => undefined,
};

export function renderMatchFrame(
  frame: GameFrame<JSX.Element>,
  children: () => JSX.Element,
  profiles: Profiles = {},
  blocks: readonly Block[] = []
) {
  const presentation = presentationFixture(frame);
  return renderWithI18n(() => (
    <TaskContext scope="content">
      <ModerationProvider rules={shippedModerationRules()}>
        <SyncEngineProvider value={engine(profiles, blocks)}>
          <TurnGamesProvider
            rules={fixtureTurnGames}
            presentations={[presentation]}
          >
            {children()}
          </TurnGamesProvider>
        </SyncEngineProvider>
      </ModerationProvider>
    </TaskContext>
  ));
}
