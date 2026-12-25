import { expect, test } from 'bun:test';
import { abortMultiplayerMutation } from '@libs/game-matchmaking-shared-ts/abort-multiplayer-mutation';
import { chooseMultiplayerSetupMutation } from '@libs/game-matchmaking-shared-ts/choose-multiplayer-setup-mutation';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
  MultiplayerGameChanged,
} from '@libs/game-matchmaking-shared-ts/match-room';
import {
  claimWinMutation,
  takeSeatBackMutation,
} from '@libs/game-matchmaking-shared-ts/multiplayer-absence-mutations';
import {
  acceptMultiplayerDrawMutation,
  declineMultiplayerDrawMutation,
  offerMultiplayerDrawMutation,
} from '@libs/game-matchmaking-shared-ts/multiplayer-draw-mutations';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { resignMultiplayerMutation } from '@libs/game-matchmaking-shared-ts/resign-multiplayer-mutation';
import { settleMultiplayerClockMutation } from '@libs/game-matchmaking-shared-ts/settle-multiplayer-clock-mutation';
import { CASE_NOW_MS } from '@libs/permissions-shared-ts/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@libs/permissions-shared-ts/world';
import { SPACES_TABLES } from '@libs/spaces-shared-ts/tables';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import {
  matchmakingMatched,
  matchmakingOwners,
  matchmakingWaiting,
} from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import { ROOM_ERROR_TYPE } from '@pkgs/room-root-shared-ts/types';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { defineSimulation } from '@pkgs/turn-game-shared-ts/game-simulation';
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
  play: () => null,
  replay: () => 'stub:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const STUB_SIM = defineSimulation<number, number>(
  {
    initialize: () => 0,
    step: (state) => state,
    parseInput: (value) => (typeof value === 'number' ? value : null),
    result: () => null,
  },
  { encode: (state) => String(state), decode: (encoded) => Number(encoded) },
  {
    tickRate: 30,
    snapshotRate: 15,
    maxCatchUpTicks: 4,
    maxQueuedInputs: 16,
    maxInputLeadTicks: 4,
  },
  {
    presentation: {
      interpolate: (_prev, current) => current,
      settle: (_state, _shown, corrected) => corrected,
    },
  }
);

const GAMES = createTurnGames([{ rules: stubRules, capabilities: {} }]);
const SIM_GAMES = createTurnGames([
  {
    rules: {
      id: 'stub-turn',
      recognizes: stubRules.recognizes,
      initial: stubRules.initial,
    },
    simulation: STUB_SIM,
    capabilities: {},
  },
]);

function roomGame(
  actorId: string,
  overrides: Partial<MatchRoomGame> = {}
): MatchRoomGame {
  return {
    id: 'game-1',
    white_id: actorId,
    black_id: 'bob',
    fen: 'stub:1',
    pgn: '1. e4',
    revision: 1,
    turn: 'bob',
    outcome: 'ongoing',
    reason: null,
    time_control: '5+0',
    white_ms: 299_000,
    black_ms: 300_000,
    clock_at_ms: CASE_NOW_MS,
    paused_at_ms: null,
    draw_offer_by: '',
    rematch_offer_by: '',
    stakes: 'casual',
    ...overrides,
  };
}

function makeRooms(
  overrides: Partial<Pick<RoomServicePort, 'read' | 'send'>> = {}
): RoomServicePort {
  return {
    read: overrides.read ?? (async () => ({})),
    hasAuthority: async () => false,
    send: overrides.send ?? (async () => ({ ok: true, state: {} })),
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
}

async function openEdgeFixture() {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    billingSubscriptions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingWaiting,
  ]);
  await reconcileOutbox(db);
  const env = {
    ...mutationEnvFor('free account', CASE_NOW_MS),
    turnGames: GAMES,
  };
  const iso = env.now().toISOString();
  await db.run(sql`
    INSERT INTO spaces (id, host_id, host_member_id, host_account_id, created_at, updated_at, deleted_at, ended_at)
    VALUES (${'space-1'}, ${env.actorId}, ${env.actorId}, ${env.accountId}, ${iso}, ${iso}, ${null}, ${null})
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
    stakes: 'casual',
  });
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (id, game_id, owner_id, created_at, updated_at, deleted_at)
    VALUES (${'player-1'}, ${'game-1'}, ${env.actorId}, ${iso}, ${iso}, ${null})
  `);
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${env.actorId}, ${null}, ${false}), (${'bob'}, ${null}, ${false})
  `);
  return { db, env };
}

test('every game-command mutation wires prepare and handles missing rooms and missing games', async () => {
  const { db, env } = await openEdgeFixture();
  try {
    const base = { spaceId: 'space-1', gameId: 'game-1', requestId: 'r-all' };
    expect(
      await abortMultiplayerMutation.prepare?.({ tx: db, env }, base)
    ).toBeUndefined();
    const rooms = makeRooms({
      read: async () => ({ [MATCH_GAME_KEY]: roomGame(env.actorId) }),
      send: async (_t, _id, payload) => ({
        ok: true,
        state: {
          [MATCH_GAME_KEY]: MultiplayerGameChanged.is(payload)
            ? roomGame(env.actorId, { revision: 0, fen: 'stub:0' })
            : roomGame(env.actorId, {
                outcome: 'black',
                reason: 'resignation',
              }),
        },
      }),
    });
    const envWithRooms = { ...env, rooms };
    const results = await Promise.all([
      abortMultiplayerMutation.prepare?.({ tx: db, env: envWithRooms }, base),
      chooseMultiplayerSetupMutation.prepare?.(
        { tx: db, env: envWithRooms },
        { ...base, setup: 's1' }
      ),
      resignMultiplayerMutation.prepare?.({ tx: db, env: envWithRooms }, base),
      offerMultiplayerDrawMutation.prepare?.(
        { tx: db, env: envWithRooms },
        base
      ),
      acceptMultiplayerDrawMutation.prepare?.(
        { tx: db, env: envWithRooms },
        base
      ),
      declineMultiplayerDrawMutation.prepare?.(
        { tx: db, env: envWithRooms },
        base
      ),
      claimWinMutation.prepare?.({ tx: db, env: envWithRooms }, base),
      takeSeatBackMutation.prepare?.({ tx: db, env: envWithRooms }, base),
    ]);
    expect(results.every((r) => r !== undefined)).toBe(true);
    expect(
      await abortMultiplayerMutation.prepare?.(
        { tx: db, env: envWithRooms },
        { ...base, gameId: 'missing-game' }
      )
    ).toBeUndefined();
  } finally {
    await db.disconnect();
  }
});

test('prepareGameCommand handles device-control refusal, paused games, and duplicate receipts', async () => {
  const { db, env } = await openEdgeFixture();
  try {
    const base = { spaceId: 'space-1', gameId: 'game-1', requestId: 'r-dc' };
    const rooms = makeRooms();
    const deniedArgs = {
      ...base,
      spaceControl: { clientId: 'c1', token: 'wrong-token' },
    };
    const denied = await resignMultiplayerMutation.prepare?.(
      { tx: db, env: { ...env, rooms } },
      deniedArgs
    );
    await expect(
      resignMultiplayerMutation.run(
        { tx: db, env: { ...env, rooms }, prepared: denied },
        deniedArgs
      )
    ).rejects.toBeInstanceOf(MutationError);

    await db.run(
      sql`UPDATE chess_multiplayer_games SET paused_at_ms = ${CASE_NOW_MS} WHERE id = ${'game-1'}`
    );
    const paused = await resignMultiplayerMutation.prepare?.(
      { tx: db, env: { ...env, rooms } },
      { ...base, requestId: 'r-paused' }
    );
    await expect(
      resignMultiplayerMutation.run(
        { tx: db, env: { ...env, rooms }, prepared: paused },
        { ...base, requestId: 'r-paused' }
      )
    ).rejects.toBeInstanceOf(MutationError);

    await new MultiplayerGameRepository(db).remember(
      env.actorId,
      'r-dup',
      'game-1',
      'resign'
    );
    expect(
      await resignMultiplayerMutation.prepare?.(
        { tx: db, env: { ...env, rooms } },
        { ...base, requestId: 'r-dup' }
      )
    ).toBeDefined();
  } finally {
    await db.disconnect();
  }
});

test('prepareGameCommand handles simulation decisions and DO errors', async () => {
  const { db, env } = await openEdgeFixture();
  try {
    const base = { spaceId: 'space-1', gameId: 'game-1', requestId: 'r-sim' };
    const ended = roomGame(env.actorId, {
      outcome: 'black',
      reason: 'resignation',
    });
    const simRooms = makeRooms({
      send: async () => ({ ok: true, state: { [MATCH_GAME_KEY]: ended } }),
    });
    const simEnv = { ...env, turnGames: SIM_GAMES, rooms: simRooms };
    const simPrepared = await resignMultiplayerMutation.prepare?.(
      { tx: db, env: simEnv },
      base
    );
    await db.run(
      sql`UPDATE chess_multiplayer_games SET outcome = ${'white'}, reason = ${'checkmate'} WHERE id = ${'game-1'}`
    );
    await resignMultiplayerMutation.run(
      { tx: db, env: simEnv, prepared: simPrepared },
      base
    );

    const refusedRooms = makeRooms({
      read: async () => ({ [MATCH_GAME_KEY]: ended }),
      send: async (_t, _id, payload) =>
        MultiplayerGameChanged.is(payload)
          ? { ok: true, state: { [MATCH_GAME_KEY]: ended } }
          : {
              ok: false,
              error: {
                type: ROOM_ERROR_TYPE.conflict,
                code: 'CHESS_GAME_OVER',
                reason: 'Game over.',
              },
            },
    });
    for (const [reqId, turnGames] of [
      ['r-err', GAMES],
      ['r-sim-err', SIM_GAMES],
    ] as const) {
      const errEnv = { ...env, turnGames, rooms: refusedRooms };
      const errPrepared = await resignMultiplayerMutation.prepare?.(
        { tx: db, env: errEnv },
        { ...base, requestId: reqId }
      );
      await expect(
        resignMultiplayerMutation.run(
          { tx: db, env: errEnv, prepared: errPrepared },
          { ...base, requestId: reqId }
        )
      ).rejects.toBeInstanceOf(MutationError);
    }
  } finally {
    await db.disconnect();
  }
});

test('prepareGameCommand reuses authoritative room snapshots and handles ended or failing paths', async () => {
  const { db, env } = await openEdgeFixture();
  try {
    const base = { spaceId: 'space-1', gameId: 'game-1', requestId: 'r-seat' };
    await db.run(
      sql`UPDATE chess_multiplayer_games SET stand_ins = ${'white'} WHERE id = ${'game-1'}`
    );
    expect(
      await takeSeatBackMutation.prepare?.(
        { tx: db, env: { ...env, rooms: makeRooms() } },
        { ...base, requestId: 'r-empty-room' }
      )
    ).toBeDefined();

    const authRooms = makeRooms({
      read: async (topic) =>
        topic.startsWith('chess-match:')
          ? {
              [MATCH_GAME_KEY]: roomGame(env.actorId, {
                revision: 2,
                stand_ins: 'white',
              }),
            }
          : {},
    });
    const seatEnv = { ...env, rooms: authRooms };
    const seatPrepared = await takeSeatBackMutation.prepare?.(
      { tx: db, env: seatEnv },
      base
    );
    await takeSeatBackMutation.run(
      { tx: db, env: seatEnv, prepared: seatPrepared },
      base
    );

    const stalePrepared = await takeSeatBackMutation.prepare?.(
      { tx: db, env: seatEnv },
      { ...base, requestId: 'r-stale' }
    );
    await db.run(
      sql`UPDATE chess_multiplayer_games SET outcome = ${'white'}, reason = ${'checkmate'} WHERE id = ${'game-1'}`
    );
    await expect(
      takeSeatBackMutation.run(
        { tx: db, env: seatEnv, prepared: stalePrepared },
        { ...base, requestId: 'r-stale' }
      )
    ).rejects.toBeInstanceOf(MutationError);

    expect(
      await settleMultiplayerClockMutation.prepare?.(
        { tx: db, env: { ...env, rooms: makeRooms() } },
        { ...base, requestId: 'r-ended-settle' }
      )
    ).toBeDefined();
  } finally {
    await db.disconnect();
  }
});

test('prepareGameCommand propagates unexpected room and database failures', async () => {
  const { db, env } = await openEdgeFixture();
  try {
    const base = { spaceId: 'space-1', gameId: 'game-1', requestId: 'r-boom' };
    const failingRooms = makeRooms({
      send: async () => {
        throw new Error('room transport crashed');
      },
    });
    await expect(
      resignMultiplayerMutation.prepare?.(
        { tx: db, env: { ...env, turnGames: SIM_GAMES, rooms: failingRooms } },
        base
      )
    ).rejects.toThrow('room transport crashed');

    const brokenTx = {
      query: async () => {
        throw new Error('db connection lost');
      },
      run: async () => {
        throw new Error('db connection lost');
      },
    };
    await expect(
      resignMultiplayerMutation.prepare?.(
        { tx: brokenTx, env: { ...env, rooms: makeRooms() } },
        base
      )
    ).rejects.toThrow('db connection lost');
  } finally {
    await db.disconnect();
  }
});

test('a prepared decision never takes the record back behind a later offer in the same room revision', async () => {
  const { db, env } = await openEdgeFixture();
  try {
    const base = { spaceId: 'space-1', gameId: 'game-1', requestId: 'r-late' };
    const moved = roomGame(env.actorId, { revision: 1 });
    const offered = { ...moved, draw_offer_by: env.actorId };
    const rooms = makeRooms({
      send: async () => ({ ok: true, state: { [MATCH_GAME_KEY]: moved } }),
      read: async () => ({ [MATCH_GAME_KEY]: offered }),
    });
    const simEnv = { ...env, turnGames: SIM_GAMES, rooms };
    const prepared = await resignMultiplayerMutation.prepare?.(
      { tx: db, env: simEnv },
      base
    );
    await db.run(
      sql`UPDATE chess_multiplayer_games SET revision = ${1}, draw_offer_by = ${env.actorId} WHERE id = ${'game-1'}`
    );
    await resignMultiplayerMutation.run(
      { tx: db, env: simEnv, prepared },
      base
    );
    const [row] = await db.query(
      sql<{
        draw_offer_by: string;
        revision: number;
      }>`SELECT draw_offer_by, revision FROM chess_multiplayer_games WHERE id = ${'game-1'}`
    );
    expect(row).toEqual({ draw_offer_by: env.actorId, revision: 1 });
  } finally {
    await db.disconnect();
  }
});

test('a prepared decision keeps its own state when the room has moved past its revision', async () => {
  const { db, env } = await openEdgeFixture();
  try {
    const base = { spaceId: 'space-1', gameId: 'game-1', requestId: 'r-ahead' };
    const moved = roomGame(env.actorId, { revision: 1 });
    const offered = { ...moved, revision: 2, draw_offer_by: env.actorId };
    const rooms = makeRooms({
      send: async () => ({ ok: true, state: { [MATCH_GAME_KEY]: moved } }),
      read: async () => ({ [MATCH_GAME_KEY]: offered }),
    });
    const simEnv = { ...env, turnGames: SIM_GAMES, rooms };
    const prepared = await resignMultiplayerMutation.prepare?.(
      { tx: db, env: simEnv },
      base
    );
    await db.run(
      sql`UPDATE chess_multiplayer_games SET revision = ${1}, draw_offer_by = ${env.actorId} WHERE id = ${'game-1'}`
    );
    await resignMultiplayerMutation.run(
      { tx: db, env: simEnv, prepared },
      base
    );
    const [row] = await db.query(
      sql<{
        draw_offer_by: string;
        revision: number;
      }>`SELECT draw_offer_by, revision FROM chess_multiplayer_games WHERE id = ${'game-1'}`
    );
    expect(row?.revision).toBe(1);
  } finally {
    await db.disconnect();
  }
});
