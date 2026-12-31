import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import sql from '@platform/sql-shared/sql';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { defineSimulation } from '@platform/turn-game-shared/game-simulation';
import { chooseMultiplayerSetupMutation } from '@product/game-matchmaking-shared/choose-multiplayer-setup-mutation';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
} from '@product/game-matchmaking-shared/match-room';
import { takeSeatBackMutation } from '@product/game-matchmaking-shared/multiplayer-absence-mutations';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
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

const SIMULATION = defineSimulation<number, number>(
  {
    initialize: () => 0,
    step: (state) => state,
    parseInput: (value) => (typeof value === 'number' ? value : null),
    result: (state) =>
      state >= 10 ? { winner: 'black', reason: 'simulation finished' } : null,
  },
  {
    encode: (state) => `live:${String(state)}`,
    decode: (encoded) =>
      encoded.startsWith('live:') ? Number(encoded.slice(5)) : null,
  },
  {
    tickRate: 30,
    snapshotRate: 15,
    maxCatchUpTicks: 4,
    maxQueuedInputs: 16,
    maxInputLeadTicks: 4,
  },
  {
    presentation: {
      interpolate: (_previous, current) => current,
      settle: (_state, _shown, corrected) => corrected,
    },
  }
);

const TURN_RULES: GameRules = {
  id: 'turn-stub',
  recognizes: (position) => position.startsWith('turn:'),
  initial: () => 'turn:0',
  play: () => null,
  replay: () => 'turn:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([
  {
    rules: {
      id: 'live-stub',
      recognizes: (position) => position.startsWith('live:'),
      initial: () => 'live:0',
    },
    simulation: SIMULATION,
    capabilities: {},
  },
  {
    rules: TURN_RULES,
    capabilities: {},
  },
]);

type GameOptions = {
  readonly fen?: string;
  readonly revision?: number;
  readonly nowMs?: number;
  readonly timeControl?: string | null;
  readonly whiteMs?: number | null;
  readonly blackMs?: number | null;
  readonly clockAtMs?: number | null;
  readonly turn?: string;
};

async function openGame(options: GameOptions = {}) {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    billingSubscriptions,
    matchmakingOwners,
  ]);
  await reconcileOutbox(db);
  const env = {
    ...mutationEnvFor(
      'account without a subscription',
      options.nowMs ?? CASE_NOW_MS
    ),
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
    fen: options.fen ?? 'live:0',
    revision: options.revision ?? 0,
    turn: options.turn ?? '',
    outcome: 'ongoing',
    time_control: options.timeControl ?? null,
    white_ms: options.whiteMs ?? null,
    black_ms: options.blackMs ?? null,
    clock_at_ms: options.clockAtMs ?? null,
  });
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (
      id, game_id, owner_id, created_at, updated_at, deleted_at
    ) VALUES (
      ${'player-1'}, ${'game-1'}, ${env.actorId}, ${nowIso}, ${nowIso}, ${null}
    )
  `);
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${env.actorId}, ${null}, ${false}), (${'bob'}, ${null}, ${false})
  `);
  return { db, env };
}

function roomThatKnows(
  game: Partial<MatchRoomGame> | null,
  fen = 'live:0'
): RoomServicePort {
  const state =
    game === null
      ? {}
      : {
          [MATCH_GAME_KEY]: {
            id: 'game-1',
            white_id: mutationEnvFor(
              'account without a subscription',
              CASE_NOW_MS
            ).actorId,
            black_id: 'bob',
            red_id: null,
            blue_id: null,
            fen,
            pgn: '',
            revision: 0,
            turn: '',
            outcome: 'ongoing',
            reason: null,
            time_control: null,
            white_ms: null,
            black_ms: null,
            red_ms: null,
            blue_ms: null,
            clock_at_ms: null,
            paused_at_ms: null,
            draw_offer_by: '',
            rematch_offer_by: '',
            rematch_of: null,
            setup_ready: null,
            draw_votes: null,
            rematch_votes: null,
            ...game,
          } satisfies MatchRoomGame,
        };
  return {
    read: async () => state,
    hasAuthority: async () => false,
    send: async () => ({ ok: true, state }),
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
}

async function takeSeatBack(
  room: Partial<MatchRoomGame> | null,
  options: Parameters<typeof openGame>[0] = {}
) {
  const { db, env } = await openGame(options);
  try {
    return await takeSeatBackMutation
      .run(
        {
          tx: db,
          env: {
            ...env,
            rooms: roomThatKnows(room, options.fen ?? 'live:0'),
          },
        },
        { spaceId: 'space-1', gameId: 'game-1', requestId: 'req-back' }
      )
      .then(
        () => 'accepted',
        (error: { readonly code?: string }) => error.code
      );
  } finally {
    await db.disconnect();
  }
}

test('a seat asked back in a live game the room has ended is refused as over, even though the record has not heard of it', async () => {
  expect(
    await takeSeatBack({ outcome: 'black', reason: 'everyone stayed away' })
  ).toBe('CHESS_GAME_OVER');
});

test('a seat asked back in a live game that is still under way was never left', async () => {
  expect(await takeSeatBack({})).toBe('CHESS_SEAT_NOT_TAKEN');
});

test('a seat asked back in a live game whose projected simulation already finished is refused as over', async () => {
  expect(await takeSeatBack({ fen: 'live:10' })).toBe('CHESS_GAME_OVER');
});

test('a seat asked back in a DO-authoritative turn game when the room is empty falls back to the stored record', async () => {
  expect(
    await takeSeatBack(null, {
      fen: 'turn:0',
      timeControl: '5+0',
      turn: 'white',
    })
  ).toBe('CHESS_SEAT_NOT_TAKEN');
});

test('a seat asked back in a DO-authoritative turn game ignores an expired clock on a stale room revision', async () => {
  const actorId = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  ).actorId;
  expect(
    await takeSeatBack(
      {
        revision: 1,
        turn: actorId,
        time_control: '5+0',
        white_ms: 1_000,
        black_ms: 300_000,
        clock_at_ms: CASE_NOW_MS,
      },
      {
        fen: 'turn:0',
        revision: 2,
        nowMs: CASE_NOW_MS + 5_000,
        timeControl: '5+0',
        whiteMs: 300_000,
        blackMs: 300_000,
        clockAtMs: CASE_NOW_MS,
        turn: actorId,
      }
    )
  ).toBe('CHESS_SEAT_NOT_TAKEN');
});

test('a seat asked back in a DO-authoritative turn game the room has ended is refused as over, even when the DB save conflicted', async () => {
  expect(
    await takeSeatBack(
      { outcome: 'draw', reason: 'participant withdrew' },
      { fen: 'turn:0', timeControl: '5+0', turn: 'white' }
    )
  ).toBe('CHESS_GAME_OVER');
});

test('a seat asked back in a DO-authoritative turn game whose room clock has expired is refused as over', async () => {
  const actorId = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  ).actorId;
  expect(
    await takeSeatBack(
      {
        revision: 2,
        turn: actorId,
        time_control: '5+0',
        white_ms: 1_000,
        black_ms: 300_000,
        clock_at_ms: CASE_NOW_MS,
      },
      {
        fen: 'turn:0',
        nowMs: CASE_NOW_MS + 5_000,
        timeControl: '5+0',
        whiteMs: 300_000,
        blackMs: 300_000,
        clockAtMs: null,
        turn: actorId,
      }
    )
  ).toBe('CHESS_GAME_OVER');
});

test('a seat asked back in a DO-authoritative turn game that is still under way was never left', async () => {
  expect(
    await takeSeatBack({}, { fen: 'turn:0', timeControl: '5+0', turn: 'white' })
  ).toBe('CHESS_SEAT_NOT_TAKEN');
});

test('a seat asked back in a DO-authoritative turn game whose room moved ahead ignores an expired first-move clock on the stale stored record', async () => {
  const actorId = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  ).actorId;
  expect(
    await takeSeatBack(
      {
        revision: 1,
        turn: 'bob',
        time_control: '1+0',
        white_ms: 60_000,
        black_ms: 60_000,
        clock_at_ms: CASE_NOW_MS + 1,
      },
      {
        fen: 'turn:0',
        revision: 0,
        nowMs: CASE_NOW_MS + 30_000,
        timeControl: '1+0',
        whiteMs: 60_000,
        blackMs: 60_000,
        clockAtMs: CASE_NOW_MS,
        turn: actorId,
      }
    )
  ).toBe('CHESS_SEAT_NOT_TAKEN');
});

test('a seat asked back in a DO-authoritative turn game whose room moved ahead ignores an expired running clock on the stale stored record', async () => {
  const actorId = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  ).actorId;
  expect(
    await takeSeatBack(
      {
        revision: 3,
        turn: 'bob',
        time_control: '1+0',
        white_ms: 500,
        black_ms: 60_000,
        clock_at_ms: CASE_NOW_MS + 500,
      },
      {
        fen: 'turn:0',
        revision: 2,
        nowMs: CASE_NOW_MS + 5_000,
        timeControl: '1+0',
        whiteMs: 1_000,
        blackMs: 60_000,
        clockAtMs: CASE_NOW_MS,
        turn: actorId,
      }
    )
  ).toBe('CHESS_SEAT_NOT_TAKEN');
});

test('a seat asked back in a DO-authoritative turn game at the same revision ignores an expired pre-resume clock in the room', async () => {
  const actorId = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  ).actorId;
  expect(
    await takeSeatBack(
      {
        revision: 2,
        turn: actorId,
        time_control: '5+0',
        white_ms: 1_000,
        black_ms: 300_000,
        clock_at_ms: CASE_NOW_MS,
      },
      {
        fen: 'turn:0',
        revision: 2,
        nowMs: CASE_NOW_MS + 5_000,
        timeControl: '5+0',
        whiteMs: 1_000,
        blackMs: 300_000,
        clockAtMs: CASE_NOW_MS + 4_500,
        turn: actorId,
      }
    )
  ).toBe('CHESS_SEAT_NOT_TAKEN');
});

test('choosing a setup in a DO-authoritative turn game whose room moved ahead ignores an expired clock on the stale stored record', async () => {
  const actorId = mutationEnvFor(
    'account without a subscription',
    CASE_NOW_MS
  ).actorId;
  const { db, env } = await openGame({
    fen: 'turn:0',
    revision: 0,
    nowMs: CASE_NOW_MS + 30_000,
    timeControl: '1+0',
    whiteMs: 60_000,
    blackMs: 60_000,
    clockAtMs: CASE_NOW_MS,
    turn: actorId,
  });
  try {
    const code = await chooseMultiplayerSetupMutation
      .run(
        {
          tx: db,
          env: {
            ...env,
            rooms: roomThatKnows(
              {
                revision: 1,
                turn: 'bob',
                time_control: '1+0',
                white_ms: 60_000,
                black_ms: 60_000,
                clock_at_ms: CASE_NOW_MS + 1,
              },
              'turn:0'
            ),
          },
        },
        {
          spaceId: 'space-1',
          gameId: 'game-1',
          requestId: 'req-setup-fresh',
          setup: 'any',
        }
      )
      .then(
        () => 'accepted',
        (error: { readonly code?: string }) => error.code
      );
    expect(code).toBe('CHESS_NO_SETUP');
  } finally {
    await db.disconnect();
  }
});

test('choosing a setup in a DO-authoritative turn game the room has ended is refused as over', async () => {
  const { db, env } = await openGame({
    fen: 'turn:0',
    timeControl: '5+0',
    turn: 'white',
  });
  try {
    const code = await chooseMultiplayerSetupMutation
      .run(
        {
          tx: db,
          env: {
            ...env,
            rooms: roomThatKnows(
              { outcome: 'black', reason: 'resignation' },
              'turn:0'
            ),
          },
        },
        {
          spaceId: 'space-1',
          gameId: 'game-1',
          requestId: 'req-setup',
          setup: 'any',
        }
      )
      .then(
        () => 'accepted',
        (error: { readonly code?: string }) => error.code
      );
    expect(code).toBe('CHESS_GAME_OVER');
  } finally {
    await db.disconnect();
  }
});

async function settleClock(room: Partial<MatchRoomGame>) {
  const { db, env } = await openGame();
  try {
    await settleMultiplayerClockMutation.run(
      { tx: db, env: { ...env, rooms: roomThatKnows(room) } },
      { spaceId: 'space-1', gameId: 'game-1', requestId: 'req-settle' }
    );
    const games = await db.query(
      sql<{
        outcome: string;
      }>`SELECT outcome FROM chess_multiplayer_games WHERE id = ${'game-1'}`
    );
    const receipts = await db.query(
      sql<{
        kind: string;
      }>`SELECT kind FROM chess_multiplayer_commands WHERE request_id = ${'req-settle'}`
    );
    return { outcome: games[0]?.outcome, receipts: receipts.length };
  } finally {
    await db.disconnect();
  }
}

test('a clock settle that only finds the room ended by another command stores the end but leaves no receipt of its own', async () => {
  expect(
    await settleClock({ outcome: 'black', reason: 'resignation' })
  ).toEqual({ outcome: 'black', receipts: 0 });
});

test('a clock settle in a game still under way leaves its receipt', async () => {
  expect(await settleClock({})).toEqual({ outcome: 'ongoing', receipts: 1 });
});
