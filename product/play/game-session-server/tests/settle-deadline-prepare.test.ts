import { expect, test } from 'bun:test';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
  MultiplayerGameChanged,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { MultiplayerDeadline } from '@libs/game-matchmaking-shared-ts/multiplayer-deadline';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import {
  prepareSettleDueGame,
  settleDueGame,
} from '@libs/game-matchmaking-upkeep-shared-ts/settle-due-game';
import { createGameSessionServer } from '@libs/game-session-server-ts/sub-server';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { matchmakingOwners } from '@pkgs/matchmaking-sql-shared-ts/tables';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';

const stubRules: GameRules = {
  id: 'stub-turn',
  recognizes: (position) => position.startsWith('stub:'),
  initial: () => 'stub:0',
  play: () => null,
  replay: () => 'stub:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([{ rules: stubRules, capabilities: {} }]);
const GAME_ID = 'live-deadline-prep';
const START_MS = Date.parse('2026-12-24T05:00:00.000Z');

const ROOM_STATE: MatchRoomGame = {
  id: GAME_ID,
  white_id: 'alice',
  black_id: 'bob',
  fen: 'stub:0',
  pgn: '',
  revision: 0,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: '5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  clock_at_ms: START_MS,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: '',
};

async function openDeadlineDb() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingOwners,
  ]);
  await reconcileOutbox(db);
  const iso = new Date(START_MS).toISOString();
  await db.run(sql`
    INSERT INTO chess_multiplayer_games (
      id, white_id, black_id, fen, pgn, revision, turn, outcome, reason,
      time_control, white_ms, black_ms, clock_at_ms, paused_at_ms,
      draw_offer_by, rematch_offer_by, created_at, updated_at, deleted_at
    ) VALUES (
      ${GAME_ID}, ${'alice'}, ${'bob'}, ${'stub:0'}, ${''}, ${0}, ${'alice'},
      ${'ongoing'}, ${null}, ${'5+0'}, ${300_000}, ${300_000}, ${START_MS},
      ${null}, ${''}, ${''}, ${iso}, ${iso}, ${null}
    )
  `);
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${'alice'}, ${null}, ${false}), (${'bob'}, ${null}, ${false})
  `);
  return db;
}

function createTrackedRooms(isInTx: () => boolean) {
  const calls: string[] = [];
  const rooms: RoomServicePort = {
    read: async (topic) => {
      calls.push(`${isInTx() ? 'tx' : 'pre'}:read:${topic}`);
      return { [MATCH_GAME_KEY]: ROOM_STATE };
    },
    send: async (topic, _id, payload) => {
      calls.push(`${isInTx() ? 'tx' : 'pre'}:send:${topic}`);
      const next = MultiplayerGameChanged.is(payload)
        ? ROOM_STATE
        : {
            ...ROOM_STATE,
            outcome: 'aborted' as const,
            reason: 'first move missed',
          };
      return { ok: true, state: { [MATCH_GAME_KEY]: next } };
    },
    hasAuthority: async () => false,
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
  return { rooms, calls };
}

test('chess.settle-multiplayer-deadline prepares room RPCs outside the transaction and skips DB queries in handler for finished games', async () => {
  const db = await openDeadlineDb();
  try {
    let inTx = false;
    const { rooms, calls } = createTrackedRooms(() => inTx);
    const registry = new OutboxConsumerRegistry();
    createGameSessionServer(rooms, GAMES).registerOutbox?.(registry);
    const consumer = registry.get('chess.settle-multiplayer-deadline');
    expect(consumer?.prepareAndBind).toBeDefined();

    const nowMs = START_MS + 60_000;
    const clock = { now: () => nowMs };
    let seq = 0;
    const createId = () => `id-${String(++seq)}`;
    const bound = await consumer?.prepareAndBind?.(
      { db, clock, createId },
      MultiplayerDeadline({ gameId: GAME_ID }).payload
    );
    expect(bound).toBeDefined();

    await db.transaction(async (tx) => {
      inTx = true;
      try {
        await bound?.({ tx, clock, createId });
      } finally {
        inTx = false;
      }
    });

    expect(calls.filter((call) => call.startsWith('tx:'))).toEqual([]);
    expect(calls.some((call) => call.startsWith('pre:send:'))).toBe(true);
    const saved = await new MultiplayerGameRepository(db).byId(GAME_ID);
    expect(saved?.outcome).toBe('aborted');

    const prepared = await prepareSettleDueGame(
      db,
      { gameId: GAME_ID, nowMs },
      GAMES,
      rooms
    );
    expect(prepared).toEqual({ kind: 'noop' });
    let txStatements = 0;
    const countingTx: SqlTx = {
      query: (q) => {
        txStatements += 1;
        return db.query(q);
      },
      run: (q) => {
        txStatements += 1;
        return db.run(q);
      },
    };
    const notified = await settleDueGame(
      countingTx,
      { gameId: GAME_ID, nowMs, createId, prepared },
      GAMES,
      rooms
    );
    expect(notified).toEqual([]);
    expect(txStatements).toBe(0);
  } finally {
    await db.disconnect();
  }
});

function createWaveTracker() {
  const queries: { readonly sql: string; readonly wave: number }[] = [];
  let inFlight = 0;
  let wave = 0;
  const track = async <T>(
    statement: string,
    work: () => Promise<T>
  ): Promise<T> => {
    if (inFlight === 0) wave += 1;
    const myWave = wave;
    inFlight += 1;
    queries.push({
      sql: statement.replace(/\s+/g, ' ').trim(),
      wave: myWave,
    });
    await Promise.resolve();
    await Promise.resolve();
    try {
      return await work();
    } finally {
      inFlight -= 1;
    }
  };
  return {
    queries,
    wrap: (tx: SqlTx): SqlTx => ({
      query: (q) => track(q.sql, () => tx.query(q)),
      run: (q) => track(q.sql, () => tx.run(q)),
    }),
  };
}

test('settleDueGame reads chess_multiplayer_games once per transaction and overlaps owner locking with the game load', async () => {
  const db = await openDeadlineDb();
  try {
    const { rooms } = createTrackedRooms(() => false);
    const nowMs = START_MS + 60_000;
    let seq = 0;
    const createId = () => `id-${String(++seq)}`;
    const prepared = await prepareSettleDueGame(
      db,
      { gameId: GAME_ID, nowMs },
      GAMES,
      rooms
    );
    expect(prepared.kind).toBe('room-synced');

    const tracker = createWaveTracker();
    await db.transaction((tx) =>
      settleDueGame(
        tracker.wrap(tx),
        { gameId: GAME_ID, nowMs, createId, prepared },
        GAMES,
        rooms
      )
    );

    const gameSelects = tracker.queries.filter(
      (entry) =>
        entry.sql.startsWith('SELECT') &&
        entry.sql.includes('FROM chess_multiplayer_games')
    );
    const ownerSelects = tracker.queries.filter(
      (entry) =>
        entry.sql.startsWith('SELECT') &&
        entry.sql.includes('FROM matchmaking_owners')
    );
    expect(gameSelects).toHaveLength(1);
    expect(ownerSelects).toHaveLength(1);
    expect(gameSelects[0]?.wave).toBe(1);
    expect(ownerSelects[0]?.wave).toBe(1);
  } finally {
    await db.disconnect();
  }
});
