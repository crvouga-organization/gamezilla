import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
  MultiplayerGameChanged,
} from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { playMultiplayerMoveMutation } from '@product/game-matchmaking-shared/play-multiplayer-move-mutation';
import { settleMultiplayerClockMutation } from '@product/game-matchmaking-shared/settle-multiplayer-clock-mutation';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const billingSubscriptions = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

const stubRules: GameRules = {
  id: 'stub-turn',
  recognizes: (position) => position.startsWith('stub:'),
  initial: () => 'stub:0',
  play: (position, uci) =>
    position === 'stub:0' && uci === 'e2e4'
      ? {
          position: 'stub:1',
          history: '1. e4',
          turn: 'black',
          label: 'e4',
          winner: null,
          reason: null,
        }
      : null,
  replay: () => 'stub:0',
  legal: () => ['e2e4'],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([{ rules: stubRules, capabilities: {} }]);

async function openFixture(stakes: 'casual' | 'rated' = 'casual') {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    billingSubscriptions,
    matchmakingOwners,
  ]);
  await reconcileOutbox(db);
  const env = {
    ...mutationEnvFor('account without a subscription', CASE_NOW_MS),
    turnGames: GAMES,
  };
  const nowIso = env.now().toISOString();
  await db.run(sql`
    INSERT INTO spaces (
      id, host_id, host_member_id, host_account_id,
      created_at, updated_at, deleted_at, ended_at
    ) VALUES (
      ${'space-1'}, ${env.actorId}, ${env.actorId}, ${env.accountId},
      ${nowIso}, ${nowIso}, ${null}, ${null}
    )
  `);
  await seedMultiplayerGame(db, {
    id: 'game-1',
    white_id: env.actorId,
    black_id: 'bob',
    fen: 'stub:0',
    revision: 0,
    turn: env.actorId,
    outcome: 'ongoing',
    time_control: '5+0',
    white_ms: 300_000,
    black_ms: 300_000,
    clock_at_ms: CASE_NOW_MS,
    stakes,
  });
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (
      id, game_id, owner_id, created_at, updated_at, deleted_at
    ) VALUES (
      ${'player-1'}, ${'game-1'}, ${env.actorId},
      ${nowIso}, ${nowIso}, ${null}
    )
  `);
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${env.actorId}, ${null}, ${false}), (${'bob'}, ${null}, ${false})
  `);
  return { db, env };
}

function roomGame(
  actorId: string,
  overrides: Partial<MatchRoomGame> = {}
): MatchRoomGame {
  return {
    id: 'game-1',
    white_id: actorId,
    black_id: 'bob',
    red_id: null,
    blue_id: null,
    fen: 'stub:1',
    pgn: '1. e4',
    revision: 1,
    turn: 'bob',
    outcome: 'ongoing',
    reason: null,
    time_control: '5+0',
    white_ms: 299_000,
    black_ms: 300_000,
    red_ms: null,
    blue_ms: null,
    clock_at_ms: CASE_NOW_MS,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    rematch_of: null,
    setup_ready: null,
    draw_votes: null,
    rematch_votes: null,
    stakes: 'casual',
    ...overrides,
  };
}

function createEndedRoomStub(actorId: string, isInTx: () => boolean) {
  const roomCallsInTx: string[] = [];
  const endedState = roomGame(actorId, {
    outcome: 'white',
    reason: 'checkmate',
    turn: '',
  });
  const rooms: RoomServicePort = {
    read: async (topic) => {
      if (isInTx()) roomCallsInTx.push(`read:${topic}`);
      return {};
    },
    hasAuthority: async () => false,
    send: async (topic, _id, payload) => {
      if (isInTx()) roomCallsInTx.push(`send:${topic}`);
      const stateGame = MultiplayerGameChanged.is(payload)
        ? endedState
        : endedState;
      return { ok: true, state: { [MATCH_GAME_KEY]: stateGame } };
    },
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
  return { rooms, roomCallsInTx };
}

test('prepareGameCommand runs all room RPCs outside the transaction and concurrent settle exits without writing ratings', async () => {
  const { db, env } = await openFixture('casual');
  try {
    let inTx = false;
    const { rooms, roomCallsInTx } = createEndedRoomStub(
      env.actorId,
      () => inTx
    );
    const args = {
      spaceId: 'space-1',
      gameId: 'game-1',
      requestId: 'req-settle-race',
    };
    const envWithRooms = { ...env, rooms };
    const prepared = await settleMultiplayerClockMutation.prepare?.(
      { tx: db, env: envWithRooms },
      args
    );
    expect(prepared).toBeDefined();

    await db.run(
      sql`UPDATE chess_multiplayer_games SET outcome = ${'white'}, reason = ${'checkmate'}, revision = ${1} WHERE id = ${'game-1'}`
    );

    const txWrites: string[] = [];
    const tx: SqlTx = {
      query: (q) => db.query(q),
      run: (q) => {
        txWrites.push(q.sql.trim());
        return db.run(q);
      },
    };
    inTx = true;
    try {
      await settleMultiplayerClockMutation.run(
        { tx, env: envWithRooms, prepared },
        args
      );
    } finally {
      inTx = false;
    }

    expect(roomCallsInTx).toEqual([]);
    expect(
      txWrites.filter((s) => s.includes('chess_multiplayer_ratings'))
    ).toEqual([]);
    expect(
      txWrites.filter((s) => s.includes('UPDATE chess_multiplayer_games'))
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('playMultiplayerMove reuses prepared room decision and device control with zero room calls inside tx', async () => {
  const { db, env } = await openFixture('casual');
  try {
    let inTx = false;
    const roomCalls: string[] = [];
    const moved = roomGame(env.actorId);
    const rooms: RoomServicePort = {
      read: async (topic) => {
        roomCalls.push(`${inTx ? 'tx' : 'pre'}:read:${topic}`);
        return {};
      },
      hasAuthority: async () => false,
      send: async (topic, _id, payload) => {
        roomCalls.push(`${inTx ? 'tx' : 'pre'}:send:${topic}`);
        const stateGame = MultiplayerGameChanged.is(payload)
          ? { ...moved, revision: 0, fen: 'stub:0', pgn: '' }
          : moved;
        return { ok: true, state: { [MATCH_GAME_KEY]: stateGame } };
      },
      setAvailability: async () => {},
      disconnect: async () => {},
      sendAndDisconnect: async () => ({ ok: true, state: {} }),
      eraseIdentity: async () => {},
    };
    const args = {
      spaceId: 'space-1',
      gameId: 'game-1',
      requestId: 'req-move-prep',
      revision: 0,
      uci: 'e2e4',
    };
    const envWithRooms = { ...env, rooms };
    const prepared = await playMultiplayerMoveMutation.prepare?.(
      { tx: db, env: envWithRooms },
      args
    );
    inTx = true;
    try {
      await playMultiplayerMoveMutation.run(
        { tx: db, env: envWithRooms, prepared },
        args
      );
    } finally {
      inTx = false;
    }

    expect(roomCalls.filter((call) => call.startsWith('tx:'))).toEqual([]);
    expect(roomCalls.filter((call) => call.startsWith('pre:'))).toHaveLength(3);
    expect(
      await db.query(
        sql<{ revision: number; fen: string }>`
          SELECT revision, fen FROM chess_multiplayer_games WHERE id = ${'game-1'}
        `
      )
    ).toEqual([{ revision: 1, fen: 'stub:1' }]);
  } finally {
    await db.disconnect();
  }
});

function writeTag(sqlText: string): 'rating' | 'game' | null {
  if (sqlText.includes('INSERT INTO chess_multiplayer_ratings'))
    return 'rating';
  if (sqlText.includes('UPDATE chess_multiplayer_games')) return 'game';
  return null;
}

function trackRatingGameOverlap(db: SqlTx) {
  let inFlight = 0;
  let overlapObserved = false;
  const active = new Set<'rating' | 'game'>();
  const tx: SqlTx = {
    query: (q) => db.query(q),
    run: async (q) => {
      const tag = writeTag(q.sql.trim());
      if (tag === null) return db.run(q);
      inFlight += 1;
      active.add(tag);
      await Promise.resolve();
      if (active.has('rating') && active.has('game')) overlapObserved = true;
      try {
        return await db.run(q);
      } finally {
        inFlight -= 1;
        if (inFlight === 0) active.clear();
      }
    },
  };
  return { tx, overlapped: () => overlapObserved };
}

test('finishing a casual or rated game overlaps chess_multiplayer_ratings write with UPDATE chess_multiplayer_games in the same wave', async () => {
  for (const stakes of ['casual', 'rated'] as const) {
    const { db } = await openFixture(stakes);
    try {
      const tracker = trackRatingGameOverlap(db);
      const repo = new MultiplayerGameRepository(tracker.tx);
      const before = await repo.byId('game-1');
      if (before === null) throw new Error('expected game-1');
      await repo.save(
        before,
        { ...before, revision: 1, outcome: 'white', reason: 'checkmate' },
        CASE_NOW_MS,
        { server: true, decidedInRoom: true }
      );
      expect(tracker.overlapped()).toBe(true);
    } finally {
      await db.disconnect();
    }
  }
});
