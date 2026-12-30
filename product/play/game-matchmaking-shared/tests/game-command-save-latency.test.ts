import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { defineSimulation } from '@platform/turn-game-shared/game-simulation';
import { abortMultiplayerMutation } from '@product/game-matchmaking-shared/abort-multiplayer-mutation';
import { chooseMultiplayerSetupMutation } from '@product/game-matchmaking-shared/choose-multiplayer-setup-mutation';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
  MultiplayerGameChanged,
} from '@product/game-matchmaking-shared/match-room';
import {
  acceptMultiplayerDrawMutation,
  declineMultiplayerDrawMutation,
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

async function openServerMoveFixture() {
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
    time_control: '1d',
    white_ms: 86_400_000,
    black_ms: 86_400_000,
    clock_at_ms: CASE_NOW_MS,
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

test('a server ongoing multiplayer move reads the game once, skips matchmaking_owners, and pipelines post-update writes', async () => {
  const { db, env } = await openServerMoveFixture();
  try {
    const statements: string[] = [];
    let inFlightWrites = 0;
    let maxInFlightWrites = 0;
    const tx: MutationDb = {
      query: (q) => {
        statements.push(q.sql.trim());
        return db.query(q);
      },
      run: async (q) => {
        const text = q.sql.trim();
        statements.push(text);
        const postUpdateWrite =
          text.includes('INTO outbox_events') ||
          text.includes('INTO chess_multiplayer_commands');
        if (postUpdateWrite) {
          inFlightWrites += 1;
          maxInFlightWrites = Math.max(maxInFlightWrites, inFlightWrites);
          await Promise.resolve();
        }
        try {
          return await db.run(q);
        } finally {
          if (postUpdateWrite) inFlightWrites -= 1;
        }
      },
    };

    await playMultiplayerMoveMutation.run(
      { tx, env },
      {
        spaceId: 'space-1',
        gameId: 'game-1',
        requestId: 'req-1',
        revision: 0,
        uci: 'e2e4',
      }
    );

    expect(
      statements.filter(
        (text) =>
          text.startsWith('SELECT') && text.includes('chess_multiplayer_games')
      )
    ).toHaveLength(1);
    expect(
      statements.filter((text) => text.includes('matchmaking_owners'))
    ).toEqual([]);
    expect(maxInFlightWrites).toBeGreaterThanOrEqual(2);
  } finally {
    await db.disconnect();
  }
});

test('Abort exactly at the opening deadline commits the missed move and frees both players', async () => {
  const { db, env } = await openServerMoveFixture();
  try {
    await db.run(
      sql`UPDATE chess_multiplayer_games SET time_control='5+0', clock_at_ms=${CASE_NOW_MS - 30000} WHERE id='game-1'`
    );
    const args = { spaceId: 'space-1', gameId: 'game-1', requestId: 'abort' };
    await abortMultiplayerMutation.run({ tx: db, env }, args);
    await abortMultiplayerMutation.run({ tx: db, env }, args);
    expect(
      await db.query(
        sql<{
          outcome: string;
          reason: string | null;
        }>`SELECT outcome,reason FROM chess_multiplayer_games`
      )
    ).toEqual([{ outcome: 'aborted', reason: 'first move missed' }]);
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM matchmaking_owners WHERE available=${true}`
      )
    ).toHaveLength(2);
  } finally {
    await db.disconnect();
  }
});

function stubRooms(
  read: (topic?: string) => Promise<Record<string, unknown>>,
  send?: RoomServicePort['send']
): RoomServicePort {
  return {
    read,
    hasAuthority: async () => false,
    send: send ?? (async () => ({ ok: true, state: {} })),
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
}

function movedInRoom(actorId: string): Record<string, unknown> {
  const moved: MatchRoomGame = {
    ...liveRoomGameFor(actorId),
    fen: 'stub:1',
    pgn: '1. e4',
    revision: 1,
    turn: 'bob',
  };
  return { [MATCH_GAME_KEY]: moved };
}

test('playMultiplayerMove overlaps room device-control read with space membership check and reuses readAhead cache', async () => {
  const { db, env } = await openServerMoveFixture();
  try {
    const spaceGate = Promise.withResolvers<void>();
    let roomReadStartedBeforeSpaceResolved = false;
    let spaceResolved = false;
    const queries: string[] = [];
    const scoped: MutationDb = attachRequestReadScope({
      query: async (q) => {
        const text = q.sql.replace(/\s+/g, ' ').trim();
        queries.push(text);
        if (text.includes('LEFT JOIN spaces_users')) {
          await spaceGate.promise;
          spaceResolved = true;
        }
        return db.query(q);
      },
      run: (q) => db.run(q),
    });
    const rooms = stubRooms(
      async () => {
        roomReadStartedBeforeSpaceResolved = !spaceResolved;
        spaceGate.resolve();
        return {};
      },
      async () => ({ ok: true, state: movedInRoom(env.actorId) })
    );
    const moveArgs = {
      spaceId: 'space-1',
      gameId: 'game-1',
      requestId: 'req-overlap',
      revision: 0,
      uci: 'e2e4',
    };
    const auth = {
      actorId: env.actorId,
      accountId: env.accountId,
      deviceId: env.deviceId,
      isAnon: env.isAnon,
    };
    playMultiplayerMoveMutation.readAhead?.(scoped, moveArgs, auth);
    await playMultiplayerMoveMutation.run(
      { tx: scoped, env: { ...env, rooms } },
      moveArgs
    );

    expect(roomReadStartedBeforeSpaceResolved).toBe(true);
    expect(
      queries.filter(
        (text) =>
          text.startsWith('SELECT') && text.includes('chess_multiplayer_games')
      )
    ).toHaveLength(1);
    expect(
      queries.filter((text) => text.includes('chess_multiplayer_commands'))
    ).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});

test('all multiplayer command mutations wire readAhead with and without auth and reuse the receipt cache', async () => {
  const { db, env } = await openServerMoveFixture();
  try {
    const queries: string[] = [];
    const scoped: MutationDb = attachRequestReadScope({
      query: (q) => {
        queries.push(q.sql.replace(/\s+/g, ' ').trim());
        return db.query(q);
      },
      run: (q) => db.run(q),
    });
    const baseArgs = {
      spaceId: 'space-1',
      gameId: 'game-1',
      requestId: 'req-read-ahead',
    };
    const auth = {
      actorId: env.actorId,
      accountId: env.accountId,
      deviceId: env.deviceId,
      isAnon: env.isAnon,
    };
    abortMultiplayerMutation.readAhead?.(scoped, baseArgs, undefined);
    chooseMultiplayerSetupMutation.readAhead?.(
      scoped,
      { ...baseArgs, setup: 'setup-a' },
      auth
    );
    resignMultiplayerMutation.readAhead?.(scoped, baseArgs, auth);
    settleMultiplayerClockMutation.readAhead?.(scoped, baseArgs, auth);
    offerMultiplayerDrawMutation.readAhead?.(scoped, baseArgs, auth);
    acceptMultiplayerDrawMutation.readAhead?.(scoped, baseArgs, auth);
    declineMultiplayerDrawMutation.readAhead?.(scoped, baseArgs, auth);
    await settleMultiplayerClockMutation.run({ tx: scoped, env }, baseArgs);

    expect(
      queries.filter(
        (text) =>
          text.startsWith('SELECT') && text.includes('chess_multiplayer_games')
      )
    ).toHaveLength(1);
    expect(
      queries.filter((text) => text.includes('chess_multiplayer_commands'))
    ).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});

test('playMultiplayerMove skips room device-control check when reading the receipt fails', async () => {
  const { db, env } = await openServerMoveFixture();
  try {
    let roomReadCalls = 0;
    const rooms = stubRooms(async () => {
      roomReadCalls += 1;
      return {};
    });
    const tx: MutationDb = {
      query: (q) => {
        if (q.sql.includes('chess_multiplayer_commands')) {
          return Promise.reject(new Error('receipt read failed'));
        }
        return db.query(q);
      },
      run: (q) => db.run(q),
    };
    await expect(
      playMultiplayerMoveMutation.run(
        { tx, env: { ...env, rooms } },
        {
          spaceId: 'space-1',
          gameId: 'game-1',
          requestId: 'req-fail',
          revision: 0,
          uci: 'e2e4',
        }
      )
    ).rejects.toThrow('receipt read failed');
    expect(roomReadCalls).toBe(0);
  } finally {
    await db.disconnect();
  }
});

function liveRoomGameFor(actorId: string): MatchRoomGame {
  return {
    id: 'game-1',
    white_id: actorId,
    black_id: 'bob',
    red_id: null,
    blue_id: null,
    fen: 'stub:2',
    pgn: '1. e4 e5',
    revision: 2,
    turn: actorId,
    outcome: 'ongoing',
    reason: null,
    time_control: '1d',
    white_ms: 86_400_000,
    black_ms: 86_400_000,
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
  };
}

test('resignMultiplayer routes ongoing DO-authoritative turn games through the live match room', async () => {
  const { db, env } = await openServerMoveFixture();
  try {
    const liveRoomGame = liveRoomGameFor(env.actorId);
    const sent: unknown[] = [];
    const readTopics: string[] = [];
    const rooms = stubRooms(
      async (topic) => {
        if (topic !== undefined) readTopics.push(topic);
        return {};
      },
      async (_topic, _id, payload) => {
        sent.push(payload);
        const stateGame = MultiplayerGameChanged.is(payload)
          ? liveRoomGame
          : { ...liveRoomGame, outcome: 'black', reason: 'resignation' };
        return { ok: true, state: { [MATCH_GAME_KEY]: stateGame } };
      }
    );

    await resignMultiplayerMutation.run(
      { tx: db, env: { ...env, rooms } },
      { spaceId: 'space-1', gameId: 'game-1', requestId: 'req-resign-do' }
    );

    expect(readTopics).toEqual(['space:space-1']);
    expect(sent).toHaveLength(2);
    expect(
      await db.query(
        sql<{
          revision: number;
          outcome: string;
          reason: string | null;
        }>`SELECT revision, outcome, reason FROM chess_multiplayer_games WHERE id = ${'game-1'}`
      )
    ).toEqual([{ revision: 2, outcome: 'black', reason: 'resignation' }]);
  } finally {
    await db.disconnect();
  }
});

const STUB_SIMULATION = defineSimulation<number, number>(
  {
    initialize: () => 0,
    step: (state) => state,
    parseInput: (value) => (typeof value === 'number' ? value : null),
    result: () => null,
  },
  {
    encode: (state) => String(state),
    decode: (encoded) => Number(encoded),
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

test('resignMultiplayer surfaces room initialization failures and missing room services for simulation games', async () => {
  const { db, env } = await openServerMoveFixture();
  try {
    const failingRooms = stubRooms(
      async () => ({}),
      async () => ({
        ok: false,
        error: { type: ROOM_ERROR_TYPE.internal, reason: 'room down' },
      })
    );
    await expect(
      resignMultiplayerMutation.run(
        { tx: db, env: { ...env, rooms: failingRooms } },
        { spaceId: 'space-1', gameId: 'game-1', requestId: 'req-seed-fail' }
      )
    ).rejects.toThrow('could not initialize the matched room');

    const simRules = createTurnGames([
      {
        rules: {
          id: 'stub-turn',
          recognizes: stubRules.recognizes,
          initial: stubRules.initial,
        },
        simulation: STUB_SIMULATION,
        capabilities: {},
      },
    ]);
    await expect(
      resignMultiplayerMutation.run(
        { tx: db, env: { ...env, turnGames: simRules } },
        { spaceId: 'space-1', gameId: 'game-1', requestId: 'req-no-rooms' }
      )
    ).rejects.toThrow('live matches require the injected room service');
  } finally {
    await db.disconnect();
  }
});
