import { expect, test } from 'bun:test';
import {
  MATCH_GAME_KEY,
  type MatchRoomGame,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { acceptMultiplayerDrawMutation } from '@libs/game-matchmaking-shared-ts/multiplayer-draw-mutations';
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
import { ROOM_ERROR_TYPE } from '@pkgs/room-root-shared-ts/types';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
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

const GAMES = createTurnGames([{ rules: TURN_RULES, capabilities: {} }]);

async function openEndedTurnGame() {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    billingSubscriptions,
    matchmakingOwners,
  ]);
  await reconcileOutbox(db);
  const env = {
    ...mutationEnvFor('free account', CASE_NOW_MS),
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
    fen: 'turn:0',
    revision: 2,
    turn: '',
    outcome: 'draw',
    reason: 'agreement',
    time_control: '5+0',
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

function roomStateFor(
  actorId: string,
  room: Partial<MatchRoomGame> | null
): Record<string, unknown> {
  if (room === null) return {};
  return {
    [MATCH_GAME_KEY]: {
      id: 'game-1',
      white_id: actorId,
      black_id: 'bob',
      red_id: null,
      blue_id: null,
      fen: 'turn:0',
      pgn: '',
      revision: 2,
      turn: '',
      outcome: 'draw',
      reason: 'agreement',
      time_control: '5+0',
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
      ...room,
    } satisfies MatchRoomGame,
  };
}

function makeRoomService(args: {
  readonly actorId: string;
  readonly room: Partial<MatchRoomGame> | null;
  readonly committedRequestIds: readonly string[];
  readonly sentCommandIds: string[];
}): RoomServicePort {
  const state = roomStateFor(args.actorId, args.room);
  const committed = new Set(
    args.committedRequestIds.map(
      (id) => `match-command:${JSON.stringify([args.actorId, id])}`
    )
  );
  return {
    read: async () => state,
    hasAuthority: async () => false,
    send: async (_topic, commandId) => {
      args.sentCommandIds.push(commandId);
      if (committed.has(commandId)) return { ok: true, state };
      return {
        ok: false,
        error: {
          type: ROOM_ERROR_TYPE.conflict,
          code: 'CHESS_GAME_OVER',
          reason: 'The multiplayer game is over.',
        },
      };
    },
    setAvailability: async () => {},
    disconnect: async () => {},
    sendAndDisconnect: async () => ({ ok: true, state: {} }),
    eraseIdentity: async () => {},
  };
}

async function acceptDrawOnEndedTurnGame(args: {
  readonly room: Partial<MatchRoomGame> | null;
  readonly committedRequestIds: readonly string[];
  readonly requestId: string;
}) {
  const { db, env } = await openEndedTurnGame();
  try {
    const sentCommandIds: string[] = [];
    const rooms = makeRoomService({
      actorId: env.actorId,
      room: args.room,
      committedRequestIds: args.committedRequestIds,
      sentCommandIds,
    });
    const result = await acceptMultiplayerDrawMutation
      .run(
        { tx: db, env: { ...env, rooms } },
        { spaceId: 'space-1', gameId: 'game-1', requestId: args.requestId }
      )
      .then(
        () => 'accepted',
        (error: { readonly code?: string }) => error.code
      );
    const receipts = await db.query(
      sql<{
        kind: string;
      }>`SELECT kind FROM chess_multiplayer_commands WHERE request_id = ${args.requestId}`
    );
    return {
      result,
      receipts: receipts.map((row) => row.kind),
      sentCommandIds,
    };
  } finally {
    await db.disconnect();
  }
}

test('retrying a draw acceptance whose room end was already stored remembers the receipt without rejecting as game over', async () => {
  const actorId = mutationEnvFor('free account', CASE_NOW_MS).actorId;
  expect(
    await acceptDrawOnEndedTurnGame({
      room: { outcome: 'draw', reason: 'agreement', revision: 2 },
      committedRequestIds: ['req-draw'],
      requestId: 'req-draw',
    })
  ).toEqual({
    result: 'accepted',
    receipts: ['accept-draw'],
    sentCommandIds: [`match-command:${JSON.stringify([actorId, 'req-draw'])}`],
  });
});

test('a fresh draw acceptance after a DO-authoritative turn game ended in the room is still refused as game over', async () => {
  const actorId = mutationEnvFor('free account', CASE_NOW_MS).actorId;
  expect(
    await acceptDrawOnEndedTurnGame({
      room: { outcome: 'draw', reason: 'agreement', revision: 2 },
      committedRequestIds: ['req-draw'],
      requestId: 'req-draw-late',
    })
  ).toEqual({
    result: 'CHESS_GAME_OVER',
    receipts: [],
    sentCommandIds: [
      `match-command:${JSON.stringify([actorId, 'req-draw-late'])}`,
    ],
  });
});

test('a draw acceptance after a DO-authoritative turn game ended without a room falls back without seeding a room', async () => {
  expect(
    await acceptDrawOnEndedTurnGame({
      room: null,
      committedRequestIds: [],
      requestId: 'req-draw-no-room',
    })
  ).toEqual({
    result: 'CHESS_GAME_OVER',
    receipts: [],
    sentCommandIds: [],
  });
});
