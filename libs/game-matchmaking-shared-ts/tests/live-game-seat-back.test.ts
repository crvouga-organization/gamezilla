import { expect, test } from 'bun:test';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { takeSeatBackMutation } from '@libs/game-matchmaking-shared-ts/multiplayer-absence-mutations';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { CASE_NOW_MS } from '@libs/permissions-shared-ts/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@libs/permissions-shared-ts/world';
import { SPACES_TABLES } from '@libs/spaces-shared-ts/tables';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { matchmakingOwners } from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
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

const SIMULATION = defineSimulation<number, number>(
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
      interpolate: (_previous, current) => current,
      settle: (_state, _shown, corrected) => corrected,
    },
  }
);

const LIVE_GAMES = createTurnGames([
  {
    rules: {
      id: 'live-stub',
      recognizes: (position) => position.startsWith('live:'),
      initial: () => 'live:0',
    },
    simulation: SIMULATION,
    capabilities: {},
  },
]);

async function openLiveGame() {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    billingSubscriptions,
    matchmakingOwners,
  ]);
  await reconcileOutbox(db);
  const env = {
    ...mutationEnvFor('free account', CASE_NOW_MS),
    turnGames: LIVE_GAMES,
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
    fen: 'live:0',
    revision: 0,
    turn: '',
    outcome: 'ongoing',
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

function roomThatKnows(game: Partial<MatchRoomGame>): RoomServicePort {
  const state = {
    [MATCH_GAME_KEY]: {
      id: 'game-1',
      white_id: mutationEnvFor('free account', CASE_NOW_MS).actorId,
      black_id: 'bob',
      red_id: null,
      blue_id: null,
      fen: 'live:0',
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

async function takeSeatBack(room: Partial<MatchRoomGame>) {
  const { db, env } = await openLiveGame();
  try {
    return await takeSeatBackMutation
      .run(
        { tx: db, env: { ...env, rooms: roomThatKnows(room) } },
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
