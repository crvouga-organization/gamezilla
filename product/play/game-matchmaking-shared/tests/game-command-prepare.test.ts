import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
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
import {
  acceptMultiplayerDrawMutation,
  offerMultiplayerDrawMutation,
} from '@product/game-matchmaking-shared/multiplayer-draw-mutations';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { playMultiplayerMoveMutation } from '@product/game-matchmaking-shared/play-multiplayer-move-mutation';
import { resignMultiplayerMutation } from '@product/game-matchmaking-shared/resign-multiplayer-mutation';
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
    expect(roomCalls.filter((call) => call.startsWith('pre:'))).toHaveLength(2);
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

const COMMANDS = {
  move: playMultiplayerMoveMutation,
  'offer-draw': offerMultiplayerDrawMutation,
  'accept-draw': acceptMultiplayerDrawMutation,
  resign: resignMultiplayerMutation,
} as const;

type AskedEarlier = {
  readonly asks: keyof typeof COMMANDS;
  readonly roomSays: Partial<MatchRoomGame> | { readonly refuses: string };
  readonly recorded: Pick<
    MatchRoomGame,
    'outcome' | 'pgn' | 'reason' | 'revision'
  >;
};

function roomAnswering(actorId: string, roomSays: AskedEarlier['roomSays']) {
  const sent: string[] = [];
  const shown =
    'refuses' in roomSays
      ? roomGame(actorId)
      : roomGame(actorId, { ...roomSays });
  const rooms: RoomServicePort = {
    read: async () => ({ [MATCH_GAME_KEY]: shown }),
    hasAuthority: async () => false,
    send: async (_topic, id, payload) => {
      sent.push(id);
      return 'refuses' in roomSays && !MultiplayerGameChanged.is(payload)
        ? {
            ok: false,
            error: {
              type: ROOM_ERROR_TYPE.conflict,
              code: roomSays.refuses,
              reason: 'Not in this room.',
            },
          }
        : { ok: true, state: { [MATCH_GAME_KEY]: shown } };
    },
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
  return { rooms, isEmptied: () => sent.includes('match:game-1:over') };
}

async function answerOnceRecorded({ asks, roomSays, recorded }: AskedEarlier) {
  const { db, env } = await openFixture();
  try {
    const { rooms, isEmptied } = roomAnswering(env.actorId, roomSays);
    const ctx = { tx: db, env: { ...env, rooms } };
    const args = {
      spaceId: 'space-1',
      gameId: 'game-1',
      requestId: 'req-late',
      revision: 0,
      uci: 'e2e4',
    };
    const prepared = await COMMANDS[asks].prepare?.(ctx, args);
    await db.run(sql`UPDATE chess_multiplayer_games
      SET outcome = ${recorded.outcome}, reason = ${recorded.reason},
        pgn = ${recorded.pgn}, revision = ${recorded.revision}
      WHERE id = ${'game-1'}`);
    const answer = await COMMANDS[asks].run({ ...ctx, prepared }, args).then(
      () => 'accepted',
      (error: unknown) => {
        if (error instanceof MutationError) return error.code;
        throw error;
      }
    );
    const remembered = await db.query(
      sql<{ kind: string }>`SELECT kind FROM chess_multiplayer_commands`
    );
    return {
      answer,
      remembered: remembered.map(({ kind }) => kind),
      isEmptied: isEmptied(),
    };
  } finally {
    await db.disconnect();
  }
}

const RESIGNED = { outcome: 'black', reason: 'resignation' } as const;
const AGREED = { outcome: 'draw', reason: 'agreement' } as const;
const CALLED_OFF = { outcome: 'aborted', reason: 'abort' } as const;
const MATED = { outcome: 'white', reason: 'checkmate' } as const;

test.each<AskedEarlier & { readonly what: string }>([
  {
    what: 'a move that the game went on from',
    asks: 'move',
    roomSays: {},
    recorded: { ...RESIGNED, pgn: '1. e4 e5', revision: 2 },
  },
  {
    what: 'the winning move, saved first by another device',
    asks: 'move',
    roomSays: MATED,
    recorded: { ...MATED, pgn: '1. e4', revision: 1 },
  },
  {
    what: 'a resignation, saved first by another device',
    asks: 'resign',
    roomSays: RESIGNED,
    recorded: { ...RESIGNED, pgn: '1. e4', revision: 1 },
  },
])('a finished game confirms $what', async ({ what: _, ...asked }) => {
  expect(await answerOnceRecorded(asked)).toEqual({
    answer: 'accepted',
    remembered: [asked.asks],
    isEmptied: false,
  });
});

test.each<AskedEarlier & { readonly what: string }>([
  {
    what: 'a move after the game was called off',
    asks: 'move',
    roomSays: {},
    recorded: { ...CALLED_OFF, pgn: '', revision: 0 },
  },
  {
    what: 'a move in whose place another one was played',
    asks: 'move',
    roomSays: {},
    recorded: { ...RESIGNED, pgn: '1. d4 d5', revision: 2 },
  },
  {
    what: 'the offer of a draw',
    asks: 'offer-draw',
    roomSays: {},
    recorded: { ...MATED, pgn: '1. e4', revision: 1 },
  },
  {
    what: 'the answer to an offer that the room does not know',
    asks: 'accept-draw',
    roomSays: { refuses: 'CHESS_NO_DRAW_OFFER' },
    recorded: { ...RESIGNED, pgn: '1. e4', revision: 1 },
  },
  {
    what: 'a resignation that the room takes for too early',
    asks: 'resign',
    roomSays: { refuses: 'CHESS_ABORT_INSTEAD' },
    recorded: { ...MATED, pgn: '1. e4', revision: 1 },
  },
])(
  'a finished game refuses $what, and empties a room that knows nothing of the end',
  async ({ what: _, ...asked }) => {
    expect(await answerOnceRecorded(asked)).toEqual({
      answer: 'CHESS_GAME_OVER',
      remembered: [],
      isEmptied: true,
    });
  }
);

test('a drawn game takes a late yes to the draw as done, whatever a room without the end says', async () => {
  expect(
    await answerOnceRecorded({
      asks: 'accept-draw',
      roomSays: { refuses: 'CHESS_NO_DRAW_OFFER' },
      recorded: { ...AGREED, pgn: '1. e4', revision: 1 },
    })
  ).toEqual({
    answer: 'accepted',
    remembered: ['accept-draw'],
    isEmptied: true,
  });
});

test('a game that goes on passes the refusal of its room on', async () => {
  expect(
    await answerOnceRecorded({
      asks: 'accept-draw',
      roomSays: { refuses: 'CHESS_NO_DRAW_OFFER' },
      recorded: { outcome: 'ongoing', reason: null, pgn: '1. e4', revision: 1 },
    })
  ).toEqual({
    answer: 'CHESS_NO_DRAW_OFFER',
    remembered: [],
    isEmptied: false,
  });
});
